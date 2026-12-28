"""Список фото комнат и временные задания для ИИ: только данные, без Home Assistant."""

from __future__ import annotations

from copy import deepcopy
import re
import secrets
import time
from typing import Any

ROOM_ID = re.compile(r"[\w-]{4,40}")
SIDE = re.compile(r"(?:wall[1-9]\d?|ceiling|floor|detail)")
MAX_SHOTS = 40       # на комнату
MAX_ALL = 800        # на дом
MAX_MISSING = 30
MAX_TASK = 600_000   # символов в задании и байт в ответе
TASK_HOURS = 3
MAX_TASKS = 6


def change_photos(photos: dict[str, Any], msg: dict[str, Any]) -> dict[str, Any]:
    """Новый список фото. Прежний не меняется."""
    room_id = msg.get("room")
    if not isinstance(room_id, str) or not ROOM_ID.fullmatch(room_id):
        raise ValueError("Некорректная комната")
    out = deepcopy(photos)
    room = out.setdefault(room_id, {"shots": [], "missing": []})
    shots = room["shots"]
    action = msg.get("action")
    if action == "add":
        if len(shots) >= MAX_SHOTS:
            raise ValueError(f"В комнате уже {MAX_SHOTS} фото. Удалите лишние")
        if sum(len(r["shots"]) for r in out.values()) >= MAX_ALL:
            raise ValueError("Слишком много фото в доме. Удалите лишние")
        shots.append(dict(msg["shot"]))
    elif action == "side":
        side = msg.get("side") or ""
        if side and (not isinstance(side, str) or not SIDE.fullmatch(side)):
            raise ValueError("Некорректная сторона")
        _known(shots, msg.get("id"))[0]["side"] = side
    elif action == "delete":
        shots.remove(_known(shots, msg.get("id"))[0])
    elif action == "clear":
        shots.clear()
        room["missing"] = []
        room.pop("done", None)
    elif action == "result":  # ИИ разобрал комнату: чего не увидел
        missing = msg.get("missing")
        if not isinstance(missing, list):
            raise ValueError("Некорректный список")
        room["missing"] = [str(t).strip()[:200] for t in missing if str(t).strip()][:MAX_MISSING]
        room["done"] = str(msg.get("now") or "")[:40]
    else:
        raise ValueError("Неизвестное действие")
    if not shots and not room["missing"] and not room.get("done"):
        out.pop(room_id)
    return out


def _known(shots: list[dict[str, Any]], shot_id: Any) -> list[dict[str, Any]]:
    found = [s for s in shots if s["id"] == shot_id]
    if not found:
        raise ValueError("Такого фото уже нет")
    return found


def clean_photos(data: Any) -> dict[str, Any]:
    """Раздел с диска: всё, что не похоже на фото, отбрасываем."""
    out: dict[str, Any] = {}
    for key, room in (data.items() if isinstance(data, dict) else ()):
        if not isinstance(key, str) or not ROOM_ID.fullmatch(key) or not isinstance(room, dict):
            continue
        shots = [s for s in room.get("shots") or [] if isinstance(s, dict) and isinstance(s.get("id"), str) and isinstance(s.get("file"), str)]
        out[key] = {"shots": shots, "missing": [t for t in room.get("missing") or [] if isinstance(t, str)], **({"done": room["done"]} if isinstance(room.get("done"), str) else {})}
    return out


class AiDesk:
    """Открытые задания. Ключ и есть доступ: он длинный, случайный и живёт несколько часов."""

    def __init__(self, clock=time.monotonic) -> None:
        self._tasks: dict[str, dict[str, Any]] = {}
        self._clock = clock

    def open(self, task: dict[str, Any]) -> str:
        text, title, photos = task.get("text"), task.get("title"), task.get("photos") or []
        if not isinstance(text, str) or not 0 < len(text) <= MAX_TASK or not isinstance(title, str) or not title.strip():
            raise ValueError("Пустое или слишком длинное задание")
        if task.get("kind") not in ("plan", "photos") or not isinstance(photos, list) or len(photos) > MAX_ALL:
            raise ValueError("Некорректное задание")
        for p in photos:
            if not isinstance(p, dict) or not isinstance(p.get("id"), str) or not re.fullmatch(r"[0-9a-f]{32}", p["id"]) or not isinstance(p.get("title"), str):
                raise ValueError("Некорректное фото в задании")
        self._sweep()
        while len(self._tasks) >= MAX_TASKS:
            self._tasks.pop(next(iter(self._tasks)))
        key = secrets.token_urlsafe(32)
        self._tasks[key] = {
            "kind": task["kind"], "title": title.strip()[:120], "text": text,
            "photos": [{"id": p["id"], "title": p["title"][:160]} for p in photos],
            "answer": None, "count": 0, "until": self._clock() + TASK_HOURS * 3600}
        return key

    def get(self, key: str) -> dict[str, Any] | None:
        self._sweep()
        return self._tasks.get(key)

    def answer(self, key: str, text: Any) -> None:
        task = self.get(key)
        if task is None or not isinstance(text, str) or not text.strip() or len(text) > MAX_TASK:
            raise ValueError("Пустой ответ")
        task["answer"], task["count"] = text, task["count"] + 1

    def close(self, key: str) -> None:
        self._tasks.pop(key, None)

    def _sweep(self) -> None:
        now = self._clock()
        for key in [k for k, t in self._tasks.items() if t["until"] <= now]:
            del self._tasks[key]
