"""Копии чертежа на диске и команда редактора. Лежат отдельным файлом, чтобы не раздувать настройки дома."""

from __future__ import annotations

import asyncio
import logging
from typing import Any
from uuid import uuid4

import voluptuous as vol
from homeassistant.components import websocket_api
from homeassistant.core import HomeAssistant, callback
from homeassistant.util import dt as dt_util

from .const import DOMAIN
from .copies_data import brief, change_copies, clean_copies, found
from .persist import StrictStore
from .validation import validate_plan

_LOGGER = logging.getLogger(__name__)
KEY = f"{DOMAIN}.copies"


class PlanCopies:
    def __init__(self, hass: HomeAssistant) -> None:
        self._store = StrictStore(hass, 1, KEY)
        self._lock = asyncio.Lock()
        self._list: list[dict[str, Any]] | None = None

    async def _load(self) -> list[dict[str, Any]]:
        if self._list is None:
            self._list = clean_copies(await self._store.async_load())
        return self._list

    async def listing(self) -> list[dict[str, Any]]:
        async with self._lock:
            return brief(await self._load())

    async def plan(self, copy_id: str) -> dict[str, Any]:
        async with self._lock:
            return found(await self._load(), copy_id)["plan"]

    async def change(self, **msg: Any) -> None:
        async with self._lock:
            before = await self._load()
            after = change_copies(before, {"id": uuid4().hex, "now": dt_util.utcnow().isoformat(), **msg})
            if after is not before:
                await self._store.async_save({"copies": after})
                self._list = after

    async def keep(self, plan: Any, why: str) -> None:
        """Копия перед заменой чертежа. Её неудача сохранить чертёж не мешает."""
        try:
            await self.change(action="add", plan=plan, why=why, auto=True)
        except Exception as err:  # noqa: BLE001 — например, на диске нет места
            _LOGGER.warning("Не удалось сделать копию чертежа: %s", err)


def get_copies(hass: HomeAssistant) -> PlanCopies:
    data = hass.data.setdefault(DOMAIN, {})
    return data.get("copies") or data.setdefault("copies", PlanCopies(hass))


@websocket_api.require_admin
@websocket_api.websocket_command({
    vol.Required("type"): f"{DOMAIN}/copies",
    vol.Optional("action", default="list"): vol.In(["list", "get", "add", "delete"]),
    vol.Optional("copy"): str,
    vol.Optional("plan"): dict,
    vol.Optional("name"): str,
    vol.Optional("why"): str,
    vol.Optional("auto"): bool,
})
@websocket_api.async_response
async def ws_copies(hass: HomeAssistant, connection, msg) -> None:
    """Список копий, чертёж одной из них, новая копия и удаление."""
    copies, action = get_copies(hass), msg["action"]
    try:
        if action == "get":
            return connection.send_result(msg["id"], {"plan": await copies.plan(msg.get("copy", ""))})
        if action == "add":
            validate_plan(msg.get("plan"))
            await copies.change(action="add", **{k: msg[k] for k in ("plan", "name", "why", "auto") if k in msg})
        elif action == "delete":
            await copies.change(action="delete", id=msg.get("copy", ""))
        connection.send_result(msg["id"], {"copies": await copies.listing()})
    except (ValueError, KeyError, TypeError) as err:
        connection.send_error(msg["id"], "invalid_format", str(err) or "Некорректная копия")
    except OSError as err:
        connection.send_error(msg["id"], "write_failed", f"Не удалось сохранить на диск: {err}")


@callback
def async_register(hass: HomeAssistant) -> None:
    websocket_api.async_register_command(hass, ws_copies)
