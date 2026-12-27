"""WebSocket-команды голосового вызова между веб-устройствами.

Права администратора не нужны: интерком — для обычных пользователей дома.
Протокол (для клиентов):

bms_tablet/intercom/subscribe {device_id, name, can_call?}
    Подписка. Регистрирует устройство «в сети» и присылает события.
    can_call=false — страница открыта без https: устройство видно в списке и
    видит остальных, но позвонить ему нельзя (нет микрофона).
      {"type":"peers","peers":[{"device_id","name","user","can_call"}]} — при любом изменении
      {"type":"signal","from","from_name","call_id","kind","data"} — входящий сигнал
bms_tablet/intercom/signal {from, to, call_id, kind, data?}
    kind: offer | answer | ice | hangup | busy | ringing. Ошибка `offline`,
    если адресат не в сети.
bms_tablet/intercom/ice_servers
    {"ice_servers":[...]} — из файла bms_tablet_ice.json в папке настроек HA
    (формат RTCIceServer). Нет файла — пустой список: в локальной сети и по
    Tailscale хватает прямых адресов.
"""
from __future__ import annotations

import json
import logging
import time
from typing import Any

import aiohttp
import voluptuous as vol
from homeassistant.components import websocket_api
from homeassistant.core import HomeAssistant, callback
from homeassistant.helpers.aiohttp_client import async_get_clientsession

from .const import DOMAIN
from .intercom_hub import MAX_SIGNAL_BYTES, PENDING_TTL, SIGNAL_KINDS, HubError, IntercomHub, parse_turn_config
from .intercom_push import PushService

ICE_FILE = "bms_tablet_ice.json"
TURN_FILE = "bms_tablet_turn.json"  # {"key_id": "...", "secret": "..."} — ключ Cloudflare Realtime TURN
TURN_URL = "https://rtc.live.cloudflare.com/v1/turn/keys/{key_id}/credentials/generate-ice-servers"
TURN_TTL = 86400  # сколько живут выданные звонку доступы, секунд
_LOGGER = logging.getLogger(__name__)


def get_hub(hass: HomeAssistant) -> IntercomHub:
    return hass.data.setdefault(DOMAIN, {}).setdefault("intercom_hub", IntercomHub())


def get_push(hass: HomeAssistant) -> PushService | None:
    return hass.data.setdefault(DOMAIN, {}).get("intercom_push")


async def _async_start_push(hass: HomeAssistant) -> None:
    data = hass.data.setdefault(DOMAIN, {})
    if "intercom_push" in data:
        return
    service = PushService(hass, get_hub(hass))
    try:
        await service.async_load()
    except Exception:  # noqa: BLE001 — без push звонки по сети всё равно работают
        _LOGGER.exception("Push-уведомления интеркома не запущены")
        return
    data["intercom_push"] = service


@callback
def async_register(hass: HomeAssistant) -> None:
    websocket_api.async_register_command(hass, ws_subscribe)
    websocket_api.async_register_command(hass, ws_signal)
    websocket_api.async_register_command(hass, ws_ice_servers)
    websocket_api.async_register_command(hass, ws_push_key)
    websocket_api.async_register_command(hass, ws_push_subscribe)
    websocket_api.async_register_command(hass, ws_push_unsubscribe)
    websocket_api.async_register_command(hass, ws_visibility)
    hass.async_create_task(_async_start_push(hass))


@websocket_api.websocket_command({
    vol.Required("type"): f"{DOMAIN}/intercom/subscribe",
    vol.Required("device_id"): str,
    vol.Required("name"): str,
    vol.Optional("can_call", default=True): bool,
})
@callback
def ws_subscribe(hass: HomeAssistant, connection, msg: dict[str, Any]) -> None:
    user = connection.user
    if user.system_generated:
        connection.send_error(msg["id"], "unauthorized", "Недоступно для системных пользователей")
        return
    hub = get_hub(hass)

    @callback
    def send(payload: dict) -> None:
        connection.send_message(websocket_api.event_message(msg["id"], payload))

    try:
        device = hub.register(
            device_id=msg["device_id"], name=msg["name"], user_id=user.id,
            user_name=user.name or "", is_admin=user.is_admin, owner=connection, send=send,
            can_call=msg["can_call"],
        )
    except HubError as err:
        connection.send_error(msg["id"], err.code, str(err))
        return

    @callback
    def unsubscribe() -> None:
        hub.unregister(device)

    # Снимается и по unsubscribe_events, и при закрытии соединения.
    connection.subscriptions[msg["id"]] = unsubscribe
    connection.send_result(msg["id"])
    hub.send_peers(device)
    if (push := get_push(hass)) is not None:
        push.touch(device.device_id, user.id, device.name)


@websocket_api.websocket_command({
    vol.Required("type"): f"{DOMAIN}/intercom/signal",
    vol.Required("from"): str,
    vol.Required("to"): str,
    vol.Required("call_id"): vol.All(str, vol.Length(min=1, max=64)),
    vol.Required("kind"): vol.In(SIGNAL_KINDS),
    vol.Optional("data"): dict,
})
@callback
def ws_signal(hass: HomeAssistant, connection, msg: dict[str, Any]) -> None:
    data = msg.get("data")
    if data is not None and len(json.dumps(data)) > MAX_SIGNAL_BYTES:
        connection.send_error(msg["id"], "request_too_large", "Сигнал слишком большой")
        return
    try:
        actions = get_hub(hass).signal(
            sender_id=msg["from"], owner=connection, to=msg["to"],
            call_id=msg["call_id"], kind=msg["kind"], data=data,
        )
    except HubError as err:
        connection.send_error(msg["id"], err.code, str(err))
        return
    connection.send_result(msg["id"])
    _run_push_actions(hass, actions)


def _run_push_actions(hass: HomeAssistant, actions: list[dict[str, Any]]) -> None:
    """Отправить push, которые просит хаб, и через время проверить, не остался ли вызов без ответа."""
    push = get_push(hass)
    if push is None or not actions:
        return
    for action in actions:
        hass.async_create_task(push.send(action["push"], action["message"], action.get("ttl", 45)))
        if action["message"].get("type") == "call":
            hass.loop.call_later(PENDING_TTL + 2, _push_missed, hass)


@callback
def _push_missed(hass: HomeAssistant) -> None:
    push = get_push(hass)
    if push is None:
        return
    for missed in get_hub(hass).take_expired():
        hass.async_create_task(push.send(
            missed["to"], {"type": "missed", "call_id": missed["call_id"], "from_name": missed["from_name"]}, 3600))


@websocket_api.websocket_command({vol.Required("type"): f"{DOMAIN}/intercom/push_key"})
@callback
def ws_push_key(hass: HomeAssistant, connection, msg: dict[str, Any]) -> None:
    push = get_push(hass)
    if push is None or connection.user.system_generated:
        connection.send_error(msg["id"], "unavailable", "Push-уведомления недоступны")
        return
    connection.send_result(msg["id"], {"public_key": push.public_key})


@websocket_api.websocket_command({
    vol.Required("type"): f"{DOMAIN}/intercom/push_subscribe",
    vol.Required("device_id"): str,
    vol.Required("subscription"): dict,
})
@callback
def ws_push_subscribe(hass: HomeAssistant, connection, msg: dict[str, Any]) -> None:
    push, hub, user = get_push(hass), get_hub(hass), connection.user
    if push is None or user.system_generated:
        connection.send_error(msg["id"], "unavailable", "Push-уведомления недоступны")
        return
    # Привязать подписку можно только к устройству, которое сейчас открыто в этом же соединении.
    if not hub.owns(msg["device_id"], connection):
        connection.send_error(msg["id"], "not_registered", "Устройство не подписано на интерком")
        return
    device = hub._devices[msg["device_id"]]  # noqa: SLF001
    if not push.subscribe(device_id=msg["device_id"], user_id=user.id, user_name=user.name or "",
                          name=device.name, subscription=msg["subscription"]):
        connection.send_error(msg["id"], "invalid_format", "Подписка не принята")
        return
    connection.send_result(msg["id"])


@websocket_api.websocket_command({
    vol.Required("type"): f"{DOMAIN}/intercom/push_unsubscribe",
    vol.Required("device_id"): str,
})
@callback
def ws_push_unsubscribe(hass: HomeAssistant, connection, msg: dict[str, Any]) -> None:
    if (push := get_push(hass)) is not None:
        push.unsubscribe(msg["device_id"], connection.user.id, connection.user.is_admin)
    connection.send_result(msg["id"])


@websocket_api.websocket_command({
    vol.Required("type"): f"{DOMAIN}/intercom/visibility",
    vol.Required("device_id"): str,
    vol.Required("visible"): bool,
})
@callback
def ws_visibility(hass: HomeAssistant, connection, msg: dict[str, Any]) -> None:
    get_hub(hass).set_visible(msg["device_id"], connection, msg["visible"])
    connection.send_result(msg["id"])


@websocket_api.websocket_command({vol.Required("type"): f"{DOMAIN}/intercom/ice_servers"})
@websocket_api.async_response
async def ws_ice_servers(hass: HomeAssistant, connection, msg: dict[str, Any]) -> None:
    def read() -> list:
        try:
            with open(hass.config.path(ICE_FILE), encoding="utf-8") as handle:
                servers = json.load(handle)
        except (OSError, ValueError):
            return []
        return servers if isinstance(servers, list) else []

    servers = await hass.async_add_executor_job(read)
    relay = await _cloudflare_turn(hass)
    connection.send_result(msg["id"], {"ice_servers": servers + relay, "relay": bool(relay)})


async def _cloudflare_turn(hass: HomeAssistant) -> list:
    """Короткоживущие доступы к TURN Cloudflare. Ключ остаётся на сервере, клиенты получают только доступы."""
    cache = hass.data.setdefault(DOMAIN, {}).setdefault("turn_cache", {"until": 0.0, "servers": []})
    if time.monotonic() < cache["until"]:
        return cache["servers"]

    def read() -> tuple[str, str] | None:
        try:
            with open(hass.config.path(TURN_FILE), encoding="utf-8") as handle:
                return parse_turn_config(json.load(handle))
        except (OSError, ValueError):
            return None

    config = await hass.async_add_executor_job(read)
    if config is None:
        cache.update(until=time.monotonic() + 30, servers=[])  # файла нет — не читаем диск на каждый звонок
        return []
    key_id, secret = config
    try:
        async with async_get_clientsession(hass).post(
            TURN_URL.format(key_id=key_id), json={"ttl": TURN_TTL},
            headers={"Authorization": f"Bearer {secret}"}, timeout=aiohttp.ClientTimeout(total=8),
        ) as response:
            if response.status not in (200, 201):
                raise ValueError(f"HTTP {response.status}")
            servers = (await response.json()).get("iceServers")
        if not isinstance(servers, list) or not servers:
            raise ValueError("пустой ответ")
    except (aiohttp.ClientError, TimeoutError, ValueError) as err:
        _LOGGER.warning("TURN Cloudflare недоступен (%s); звонки между разными сетями могут не соединяться", err)
        cache.update(until=time.monotonic() + 60, servers=[])
        return []
    cache.update(until=time.monotonic() + TURN_TTL / 2, servers=servers)  # обновляем задолго до конца срока
    return servers
