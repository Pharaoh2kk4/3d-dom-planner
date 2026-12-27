"""Планы на день: общий список для всех планшетов и телефонов дома."""

from __future__ import annotations

from datetime import date, timedelta
import re
from typing import Any
from uuid import uuid4

TIME = re.compile(r"([01]\d|2[0-3]):[0-5]\d")
MAX_PLANS = 1000
MAX_TEXT = 120
KEEP_DAYS = 366


def _day(value: Any) -> str:
    try:
        return date.fromisoformat(value).isoformat()
    except (TypeError, ValueError) as err:
        raise ValueError("Некорректная дата") from err


def change(plans: list[dict[str, Any]], msg: dict[str, Any], today: date) -> list[dict[str, Any]]:
    """Новый список после одного действия; исходный не меняется.

    Приходит одно действие, а не весь список: два планшета не затрут записи друг друга.
    """
    action = msg.get("action")
    if action == "add":
        text = msg.get("text")
        text = " ".join(text.split()) if isinstance(text, str) else ""
        time = msg.get("time") or ""
        if not text or len(text) > MAX_TEXT:
            raise ValueError("Некорректный текст плана")
        if time and (not isinstance(time, str) or not TIME.fullmatch(time)):
            raise ValueError("Некорректное время")
        oldest = (today - timedelta(days=KEEP_DAYS)).isoformat()
        kept = [item for item in plans if item["day"] >= oldest]
        if len(kept) >= MAX_PLANS:
            raise ValueError("Слишком много планов, удалите старые")
        return [*kept, {"id": uuid4().hex, "day": _day(msg.get("day")), "time": time, "text": text, "done": False}]
    if action == "done":
        return [{**item, "done": bool(msg.get("done"))} if item["id"] == msg.get("plan_id") else item for item in plans]
    if action == "delete":
        return [item for item in plans if item["id"] != msg.get("plan_id")]
    raise ValueError("Неизвестное действие")
