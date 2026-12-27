"""То, что дом делает сам, без планшета: выключает всё по таймеру, помнит цвет
ламп, которые переключаются щелчком, и держит свежие цены на электричество.

Живёт в Home Assistant намеренно: планшет может уснуть или разрядиться, а дом
всё равно должен погаснуть вовремя.
"""

from __future__ import annotations

import asyncio
from datetime import datetime, timedelta
import logging
import time
from typing import Any

from aiohttp import ClientError, ClientTimeout
from homeassistant.const import EVENT_STATE_CHANGED
from homeassistant.core import Context, HomeAssistant, callback
from homeassistant.exceptions import HomeAssistantError
from homeassistant.helpers.aiohttp_client import async_get_clientsession
from homeassistant.helpers.dispatcher import async_dispatcher_connect, async_dispatcher_send
from homeassistant.helpers.event import async_track_point_in_utc_time
from homeassistant.util import dt as dt_util

from . import tariff, tones
from .const import DOMAIN, SIGNAL_CONFIG_CHANGED
from .discovery import async_room_payload
from .store import BmsTabletStore, NotLoaded

_LOGGER = logging.getLogger(__name__)

# Что гаснет по «Я ухожу» и по таймеру. Холодильник, бойлер, роутер и прочие
# реле (роль other), отопление и полив сюда не входят намеренно.
OFF_ROLES = ("light", "ac", "tv", "media", "fan")
IDLE = ("off", "unavailable", "unknown", "standby")
MAX_MINUTES = 12 * 60
# Home Assistant был выключен дольше, чем столько: гасить дом уже поздно.
MISSED = timedelta(minutes=10)
TARIFF_FRESH = timedelta(hours=24)
TARIFF_RETRY = timedelta(hours=1)


def off_targets(rooms: list[dict[str, Any]], state_of) -> list[str]:
    """Работающие лампы, кондиционеры, телевизоры и вытяжки из комнат планшета."""
    found: list[str] = []
    for room in rooms:
        for entity in room["entities"]:
            state = state_of(entity["entity_id"])
            if entity["role"] in OFF_ROLES and state not in (None, *IDLE) and entity["entity_id"] not in found:
                found.append(entity["entity_id"])
    return found


class House:
    def __init__(self, hass: HomeAssistant, store: BmsTabletStore) -> None:
        self._hass = hass
        self._store = store
        self._cancel_off = None
        self._listeners: list = []
        self._busy: set[str] = set()
        self._tariff_lock = asyncio.Lock()
        self._tariff_tried: datetime | None = None
        self.off_at: datetime | None = None
        self.tones = tones.Tones(store.runtime().get("tones"))

    async def async_start(self) -> None:
        self._read_orders()
        self._listeners = [
            async_dispatcher_connect(self._hass, SIGNAL_CONFIG_CHANGED, self._read_orders),
            self._hass.bus.async_listen(EVENT_STATE_CHANGED, self._state_changed, event_filter=self._is_tone_lamp),
        ]
        off_at = dt_util.parse_datetime(self._store.runtime().get("off_at") or "")
        if off_at is None:
            return
        if off_at < dt_util.utcnow() - MISSED:
            await self._store.async_set_runtime(off_at=None)
            return
        self._arm(off_at)

    @callback
    def async_stop(self) -> None:
        for cancel in self._listeners:
            cancel()
        self._listeners = []
        self._disarm()

    # ------------------------------------------------------ выключить всё

    @callback
    def _disarm(self) -> None:
        if self._cancel_off:
            self._cancel_off()
        self._cancel_off = None
        self.off_at = None

    @callback
    def _arm(self, off_at: datetime) -> None:
        self._disarm()
        self.off_at = off_at
        self._cancel_off = async_track_point_in_utc_time(self._hass, self._time_is_up, off_at)

    async def _time_is_up(self, _now: datetime) -> None:
        self._cancel_off = None
        self.off_at = None
        try:
            await self._store.async_set_runtime(off_at=None)
        except (HomeAssistantError, OSError) as err:
            _LOGGER.warning("Таймер выключения не стёрт с диска: %s", err)
        self._changed()
        await self.async_all_off()

    async def async_off_after(self, minutes: int) -> None:
        """Погасить дом через minutes; 0 отменяет."""
        off_at = dt_util.utcnow() + timedelta(minutes=minutes) if minutes else None
        await self._store.async_set_runtime(off_at=off_at.isoformat() if off_at else None)
        if off_at:
            self._arm(off_at)
        else:
            self._disarm()
        self._changed()

    async def async_all_off(self, context: Context | None = None) -> list[str]:
        rooms = async_room_payload(self._hass, self._store.home(), self._store.backgrounds())

        def state_of(entity_id: str) -> str | None:
            state = self._hass.states.get(entity_id)
            return state.state if state else None

        targets = off_targets(rooms, state_of)
        calls = {
            ("climate", "set_hvac_mode"): [t for t in targets if t.startswith("climate.")],
            ("homeassistant", "turn_off"): [t for t in targets if not t.startswith("climate.")],
        }
        for (domain, service), ids in calls.items():
            if not ids:
                continue
            data = {"entity_id": ids, **({"hvac_mode": "off"} if domain == "climate" else {})}
            try:
                await self._hass.services.async_call(domain, service, data, blocking=True, context=context)
            except (HomeAssistantError, ValueError) as err:
                # одна капризная лампа не должна оставить гореть остальной дом
                _LOGGER.warning("Не всё выключилось (%s.%s): %s", domain, service, err)
        return targets

    # -------------------------------------------- лампы с цветом по щелчку

    @callback
    def _read_orders(self) -> None:
        self.tones.orders = {
            entity: order
            for room in (self._store.home().get("rooms") or {}).values()
            for entity, order in ((room or {}).get("entity_tones") or {}).items()
            if tones.valid(order)
        }

    @callback
    def _is_tone_lamp(self, event_data) -> bool:
        return event_data["entity_id"] in self.tones.orders and event_data["entity_id"] not in self._busy

    async def _state_changed(self, event) -> None:
        old, new = event.data.get("old_state"), event.data.get("new_state")
        if self.tones.switched(event.data["entity_id"], old and old.state, new and new.state, time.monotonic()):
            await self._save_tones()

    async def _save_tones(self) -> None:
        self._changed()
        try:
            await self._store.async_set_runtime(tones=dict(self.tones.known))
        except (HomeAssistantError, OSError) as err:
            _LOGGER.warning("Цвет лампы не записан: %s", err)

    async def async_set_tone(self, entity_id: str, tone: str, fix: bool, context: Context | None = None) -> None:
        """Прощёлкать лампу до нужного цвета. fix - ничего не щёлкать, а поправить наш счёт."""
        order = self.tones.orders.get(entity_id)
        if not order:
            raise ValueError("Лампа не отмечена как меняющая цвет щелчком")
        if tone not in order:
            raise ValueError("У этой лампы нет такого цвета")
        if entity_id in self._busy:
            raise ValueError("Лампа ещё переключается")
        if not fix:
            self._busy.add(entity_id)
            try:
                state = self._hass.states.get(entity_id)
                if state is None or state.state == "unavailable":
                    raise ValueError("Нет связи с лампой")
                if state.state != "on":
                    await self._switch(entity_id, True, context)
                    await asyncio.sleep(tones.CLICK)
                for _ in range(tones.clicks(order, self.tones.now(entity_id), tone)):
                    await self._switch(entity_id, False, context)
                    await asyncio.sleep(tones.CLICK)
                    await self._switch(entity_id, True, context)
                    self.tones.known[entity_id] = order[(order.index(self.tones.now(entity_id)) + 1) % len(order)]
                    await asyncio.sleep(tones.CLICK)
            finally:
                self._busy.discard(entity_id)
        self.tones.known[entity_id] = tone
        await self._save_tones()

    async def _switch(self, entity_id: str, on: bool, context: Context | None) -> None:
        await self._hass.services.async_call(
            "homeassistant", "turn_on" if on else "turn_off", {"entity_id": entity_id}, blocking=True, context=context
        )

    # ------------------------------------------------------- цены het.uz

    async def async_tariff(self) -> dict[str, Any]:
        """{kind, tiers, updated}; без tiers - цены не нужны или их ещё ни разу не получили."""
        kind = self._store.home().get("tariff") or "home"
        if kind not in tariff.KINDS:
            return {"kind": "off"}
        async with self._tariff_lock:
            saved = (self._store.runtime().get("tariff") or {}).get(kind)
            now = dt_util.utcnow()
            read_at = dt_util.parse_datetime(saved["updated"]) if saved else None
            if read_at and now - read_at < TARIFF_FRESH:
                return {"kind": kind, **saved}
            if self._tariff_tried and now - self._tariff_tried < TARIFF_RETRY and saved:
                return {"kind": kind, **saved}
            self._tariff_tried = now
            session = async_get_clientsession(self._hass)

            async def total(kwh: int) -> float:
                async with session.get(
                    tariff.URL,
                    params=tariff.query(tariff.KINDS[kind], kwh),
                    headers={"X-Requested-With": "XMLHttpRequest", "User-Agent": "tariff-reader/1.0"},
                    timeout=ClientTimeout(total=15),
                ) as response:
                    response.raise_for_status()
                    return tariff.parse(await response.text())

            try:
                saved = {"tiers": await tariff.tiers(total), "updated": now.isoformat()}
            except (ClientError, TimeoutError, ValueError) as err:
                _LOGGER.warning("Цены het.uz не получены, берём прежние: %s", err)
                return {"kind": kind, **(saved or {})}
            await self._store.async_set_runtime(tariff={**(self._store.runtime().get("tariff") or {}), kind: saved})
            return {"kind": kind, **saved}

    @callback
    def _changed(self) -> None:
        """Сенсор перепишет атрибуты, и новое увидят все планшеты сразу."""
        async_dispatcher_send(self._hass, SIGNAL_CONFIG_CHANGED)


@callback
def get_house(hass: HomeAssistant) -> House:
    house = (hass.data.get(DOMAIN) or {}).get("house")
    if house is None:
        raise NotLoaded("Интеграция не загружена")
    return house


@callback
def scene_payload(hass: HomeAssistant, home: dict[str, Any]) -> list[dict[str, str]]:
    """Сценарии для планшета: выбранные монтажником, а без выбора - все scene.* дома."""
    chosen = (home.get("scenes") or {}).get("list")
    if chosen is None:
        ids = sorted(state.entity_id for state in hass.states.async_all("scene"))[:24]
    else:
        ids = [entity_id for entity_id in chosen if hass.states.get(entity_id)]
    return [{"entity_id": entity_id, "name": hass.states.get(entity_id).attributes.get("friendly_name") or entity_id} for entity_id in ids]
