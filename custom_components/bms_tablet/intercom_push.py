"""Push-уведомления о звонке: звонят, даже когда приложение «BMS Дом» закрыто.

Подписки браузеров хранятся в .storage/bms_tablet_push вместе с ключом VAPID. Сообщение шифруется
и отправляется напрямую службе push браузера (Google, Apple, Mozilla), внешних библиотек нет —
см. webpush.py.
"""
from __future__ import annotations

import asyncio
import logging
import time
from typing import Any

import aiohttp
from homeassistant.core import HomeAssistant
from homeassistant.helpers.aiohttp_client import async_get_clientsession
from homeassistant.helpers.storage import Store

from . import webpush
from .intercom_hub import IntercomHub

_LOGGER = logging.getLogger(__name__)
STORE_KEY = "bms_tablet_push"
SUBJECT = "mailto:noreply@example.com"   # обязательное поле VAPID; адрес не используется
KEEP_SECONDS = 30 * 24 * 3600            # устройство, которого не видели месяц, из списка убираем
MAX_SUBSCRIPTIONS = 64


class PushService:
    def __init__(self, hass: HomeAssistant, hub: IntercomHub) -> None:
        self._hass = hass
        self._hub = hub
        self._store: Store = Store(hass, 1, STORE_KEY)
        self._data: dict[str, Any] = {"vapid": "", "subs": {}}
        self._loaded = asyncio.Event()

    async def async_load(self) -> None:
        data = await self._store.async_load()
        if not isinstance(data, dict) or not data.get("vapid"):
            data = {"vapid": await self._hass.async_add_executor_job(webpush.generate_vapid_private), "subs": {}}
            await self._store.async_save(data)
        subs = data.setdefault("subs", {})
        cutoff = time.time() - KEEP_SECONDS
        for device_id in [d for d, s in subs.items() if s.get("seen", 0) < cutoff]:
            del subs[device_id]
        self._data = data
        for device_id, sub in subs.items():
            self._hub.set_pushable(device_id, {"name": sub["name"], "user": sub["user_name"]})
        self._loaded.set()

    def _save(self) -> None:
        self._store.async_delay_save(lambda: self._data, 20)

    @property
    def public_key(self) -> str:
        return webpush.vapid_public(self._data["vapid"])

    def subscribe(self, *, device_id: str, user_id: str, user_name: str, name: str, subscription: dict) -> bool:
        sub = webpush.valid_subscription(subscription)
        subs = self._data["subs"]
        if sub is None:
            return False
        current = subs.get(device_id)
        if current is None and len(subs) >= MAX_SUBSCRIPTIONS:
            return False
        subs[device_id] = {"user_id": user_id, "user_name": user_name, "name": name, "sub": sub, "seen": time.time()}
        self._hub.set_pushable(device_id, {"name": name, "user": user_name})
        self._save()
        return True

    def unsubscribe(self, device_id: str, user_id: str, is_admin: bool) -> None:
        sub = self._data["subs"].get(device_id)
        if sub is not None and (sub["user_id"] == user_id or is_admin):
            del self._data["subs"][device_id]
            self._hub.set_pushable(device_id, None)
            self._save()

    def touch(self, device_id: str, user_id: str, name: str) -> None:
        """Устройство открыли: обновить имя и отметку «видели»."""
        sub = self._data["subs"].get(device_id)
        if sub is None or sub["user_id"] != user_id:
            return
        sub["seen"] = time.time()
        if sub["name"] != name:
            sub["name"] = name
            self._hub.set_pushable(device_id, {"name": name, "user": sub["user_name"]})
        self._save()

    async def send(self, device_id: str, message: dict, ttl: int = 45) -> None:
        await self._loaded.wait()
        entry = self._data["subs"].get(device_id)
        if entry is None:
            return
        try:
            url, headers, body = await self._hass.async_add_executor_job(
                lambda: webpush.build_request(entry["sub"], message, self._data["vapid"], SUBJECT, ttl=ttl))
            async with async_get_clientsession(self._hass).post(
                url, data=body, headers=headers, timeout=aiohttp.ClientTimeout(total=10),
            ) as response:
                if response.status in (404, 410):
                    _LOGGER.debug("Подписка на push устарела, убираю: %s", device_id)
                    self._data["subs"].pop(device_id, None)
                    self._hub.set_pushable(device_id, None)
                    self._save()
                elif response.status >= 400:
                    _LOGGER.warning("Служба push ответила %s для устройства %s", response.status, device_id)
        except (aiohttp.ClientError, TimeoutError, ValueError) as err:
            _LOGGER.warning("Push не отправлен (%s)", err)
