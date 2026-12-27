"""Голосовой вызов между веб-устройствами: кто в сети и пересылка сигналов WebRTC.

Чистая логика без Home Assistant — проверяется отдельным тестом.
Звук между устройствами идёт напрямую (WebRTC), через интеграцию ходят
только короткие сообщения: предложение звонка (offer), ответ, ICE, отбой.
"""
from __future__ import annotations

import re
import time
from collections.abc import Callable
from dataclasses import dataclass, field
from typing import Any

TURN_KEY_ID = re.compile(r"^[A-Za-z0-9_-]{8,128}$")
DEVICE_ID = re.compile(r"^[A-Za-z0-9_-]{1,64}$")
MAX_DEVICES = 64
MAX_NAME = 80
SIGNAL_KINDS = ("offer", "answer", "ice", "hangup", "busy", "ringing")
MAX_SIGNAL_BYTES = 32768
PENDING_TTL = 45.0      # столько секунд ждём, пока закрытое приложение откроют по уведомлению
MAX_PENDING_MSGS = 40   # предложение звонка и ICE, накопленные до открытия приложения


def parse_turn_config(data: object) -> tuple[str, str] | None:
    """Файл bms_tablet_turn.json: {"key_id": "...", "secret": "..."} -> (key_id, secret) или None."""
    if not isinstance(data, dict):
        return None
    key_id, secret = data.get("key_id"), data.get("secret")
    if not isinstance(key_id, str) or not isinstance(secret, str):
        return None
    key_id, secret = key_id.strip(), secret.strip()
    if not TURN_KEY_ID.fullmatch(key_id) or not 8 <= len(secret) <= 512:
        return None
    return key_id, secret


class HubError(Exception):
    def __init__(self, code: str, message: str) -> None:
        super().__init__(message)
        self.code = code


@dataclass(eq=False)
class Device:
    device_id: str
    name: str
    user_id: str
    user_name: str
    is_admin: bool
    owner: object  # соединение, которое держит подписку
    send: Callable[[dict[str, Any]], None] = field(repr=False)
    # False — устройство открыто без https: видит список, но микрофона у него нет
    can_call: bool = True
    # False — приложение свёрнуто или экран погас: сообщение по сети может не дойти, нужен push
    visible: bool = True


class IntercomHub:
    def __init__(self) -> None:
        self._devices: dict[str, Device] = {}
        # устройства, которым можно отправить push, пока приложение закрыто: device_id -> {name, user}
        self._pushable: dict[str, dict[str, str]] = {}
        # вызовы, которые ждут, пока устройство откроют: device_id -> {call_id, from, from_name, until, msgs}
        self._pending: dict[str, dict[str, Any]] = {}

    def peers(self) -> list[dict[str, Any]]:
        rows = [
            {"device_id": d.device_id, "name": d.name, "user": d.user_name, "can_call": d.can_call, "online": True}
            for d in self._devices.values()
        ]
        # Приложение закрыто, но на устройство можно отправить push: звонок придёт уведомлением.
        rows += [
            {"device_id": device_id, "name": info["name"], "user": info["user"], "can_call": True, "online": False}
            for device_id, info in self._pushable.items() if device_id not in self._devices
        ]
        return sorted(rows, key=lambda r: r["name"].lower())

    def set_pushable(self, device_id: str, info: dict[str, str] | None) -> None:
        """Запомнить (info) или забыть (None) устройство, на которое можно отправлять push."""
        if info is None:
            if self._pushable.pop(device_id, None) is not None:
                self._pending.pop(device_id, None)
                self.broadcast()
            return
        if self._pushable.get(device_id) != info:
            self._pushable[device_id] = info
            self.broadcast()

    def is_pushable(self, device_id: str) -> bool:
        return device_id in self._pushable

    def owns(self, device_id: str, owner: object) -> bool:
        device = self._devices.get(device_id)
        return device is not None and device.owner is owner

    def set_visible(self, device_id: str, owner: object, visible: bool) -> None:
        device = self._devices.get(device_id)
        if device is not None and device.owner is owner:
            device.visible = bool(visible)

    def take_expired(self, now: float | None = None) -> list[dict[str, Any]]:
        """Вызовы, которые так и не дождались ответа: по ним отправляют «пропущенный»."""
        now = time.monotonic() if now is None else now
        gone = [(to, p) for to, p in self._pending.items() if p["until"] <= now]
        for to, _ in gone:
            del self._pending[to]
        return [{"to": to, "call_id": p["call_id"], "from_name": p["from_name"]} for to, p in gone]

    def register(self, *, device_id: str, name: str, user_id: str, user_name: str,
                 is_admin: bool, owner: object, send: Callable[[dict], None],
                 can_call: bool = True, now: float | None = None) -> Device:
        if not isinstance(device_id, str) or not DEVICE_ID.fullmatch(device_id):
            raise HubError("invalid_format", "Некорректный device_id")
        name = (name or "").strip()
        if not 1 <= len(name) <= MAX_NAME:
            raise HubError("invalid_format", "Имя устройства: от 1 до 80 символов")
        current = self._devices.get(device_id)
        # Чужой device_id не перехватить: переподключиться может тот же
        # пользователь (или администратор), иначе вызов можно было бы украсть.
        if current is not None and current.user_id != user_id and not is_admin:
            raise HubError("device_owned", "Это устройство уже занято другим пользователем")
        if current is None and len(self._devices) >= MAX_DEVICES:
            raise HubError("hub_full", "Слишком много устройств")
        device = Device(device_id, name, user_id, user_name, is_admin, owner, send, bool(can_call))
        self._devices[device_id] = device
        self.broadcast()
        # Приложение открыли по уведомлению: отдаём вызов, который ждал.
        pending = self._pending.pop(device_id, None)
        if pending is not None and pending["until"] > (time.monotonic() if now is None else now):
            for message in pending["msgs"]:
                self._deliver(device, message)
        return device

    def unregister(self, device: Device) -> None:
        # Старая подписка не должна снять новую после переподключения.
        if self._devices.get(device.device_id) is device:
            del self._devices[device.device_id]
            self.broadcast()

    def broadcast(self) -> None:
        payload = {"type": "peers", "peers": self.peers()}
        for device in list(self._devices.values()):
            self._deliver(device, payload)

    def send_peers(self, device: Device) -> None:
        self._deliver(device, {"type": "peers", "peers": self.peers()})

    def signal(self, *, sender_id: str, owner: object, to: str, call_id: str,
               kind: str, data: dict | None, now: float | None = None) -> list[dict[str, Any]]:
        """Переслать сигнал. Возвращает push, которые нужно отправить: [{"push": device_id, "message": {...}}]."""
        sender = self._devices.get(sender_id)
        if sender is None or sender.owner is not owner:
            raise HubError("not_registered", "Устройство не подписано на интерком")
        if kind not in SIGNAL_KINDS:
            raise HubError("invalid_format", "Неизвестный тип сигнала")
        if to == sender_id:
            raise HubError("offline", "Устройство не в сети")
        now = time.monotonic() if now is None else now
        message = {
            "type": "signal", "from": sender.device_id, "from_name": sender.name,
            "call_id": call_id, "kind": kind, "data": data or {},
        }
        call = {"type": "call", "call_id": call_id, "from_name": sender.name, "video": bool((data or {}).get("video"))}
        target = self._devices.get(to)
        actions: list[dict[str, Any]] = []
        if target is None:
            if to not in self._pushable:
                raise HubError("offline", "Устройство не в сети")
            pending = self._pending.get(to)
            if kind == "offer":
                self._pending[to] = {"call_id": call_id, "from": sender.device_id, "from_name": sender.name,
                                     "until": now + PENDING_TTL, "msgs": [message]}
                actions.append({"push": to, "message": call, "ttl": int(PENDING_TTL)})
                # Звонящему: «звонок идёт», хотя приложение у собеседника ещё закрыто.
                self._deliver(sender, {"type": "signal", "from": to, "from_name": self._pushable[to]["name"],
                                       "call_id": call_id, "kind": "ringing", "data": {}})
            elif pending is not None and pending["call_id"] == call_id and pending["from"] == sender.device_id:
                if kind == "hangup":
                    del self._pending[to]
                    actions.append({"push": to, "message": {"type": "cancel", "call_id": call_id}, "ttl": 60})
                elif kind == "ice" and len(pending["msgs"]) < MAX_PENDING_MSGS:
                    pending["msgs"].append(message)
            return actions
        if kind == "offer" and not target.can_call:
            raise HubError("no_mic", "На этом устройстве нет микрофона: откройте дом по https")
        self._deliver(target, message)
        if not target.visible and to in self._pushable:
            if kind == "offer":
                actions.append({"push": to, "message": call, "ttl": int(PENDING_TTL)})
            elif kind == "hangup":
                actions.append({"push": to, "message": {"type": "cancel", "call_id": call_id}, "ttl": 60})
        return actions

    @staticmethod
    def _deliver(device: Device, payload: dict) -> None:
        try:
            device.send(payload)
        except Exception:  # noqa: BLE001 — один мёртвый сокет не должен ронять остальных
            pass
