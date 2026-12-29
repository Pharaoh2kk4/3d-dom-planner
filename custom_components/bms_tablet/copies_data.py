"""Копии чертежа: только данные, без Home Assistant.

Копия делается сама перед каждым сохранением поверх старого чертежа и перед
сборкой ИИ, а ещё по кнопке в редакторе. Свои копии с программными не делят место:
лишние убираются только среди тех, что сделала программа.
"""

from __future__ import annotations

from copy import deepcopy
from typing import Any

MAX_AUTO = 20
MAX_OWN = 30
OPENINGS = ("door", "window")


def change_copies(copies: list[dict[str, Any]], msg: dict[str, Any]) -> list[dict[str, Any]]:
    """Новый список, свежие первыми. Прежний не меняется."""
    action = msg.get("action")
    if action == "delete":
        found(copies, msg.get("id"))
        return [c for c in copies if c["id"] != msg["id"]]
    if action != "add":
        raise ValueError("Неизвестное действие")
    plan, auto = msg.get("plan"), bool(msg.get("auto"))
    if not isinstance(plan, dict) or not isinstance(plan.get("floors"), list):
        raise ValueError("Некорректный план")
    if auto and (not any(f.get("rooms") for f in plan["floors"]) or any(c["plan"] == plan for c in copies)):
        return copies  # пустой чертёж хранить незачем, а такая копия уже есть
    name, why = (str(msg.get(k) or "").strip()[:80] for k in ("name", "why"))
    out = [{"id": msg["id"], "at": msg["now"], "auto": auto, "name": name, "why": why, "plan": deepcopy(plan)}, *copies]
    if not auto and sum(not c["auto"] for c in out) > MAX_OWN:
        raise ValueError(f"Своих копий уже {MAX_OWN}. Удалите лишние")
    spare = [c["id"] for c in out if c["auto"]][MAX_AUTO:]
    return [c for c in out if c["id"] not in spare]


def found(copies: list[dict[str, Any]], copy_id: Any) -> dict[str, Any]:
    """Копия по номеру."""
    one = next((c for c in copies if c["id"] == copy_id), None)
    if one is None:
        raise ValueError("Этой копии уже нет")
    return one


def brief(copies: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Список для редактора: без самих чертежей, они большие."""
    rows = []
    for c in copies:
        floors = c["plan"]["floors"]
        rows.append({
            **{k: c[k] for k in ("id", "at", "auto", "name", "why")},
            "floors": len(floors),
            "rooms": sum(len(f.get("rooms") or []) for f in floors),
            "things": sum(sum(i.get("type") not in OPENINGS for i in f.get("items") or []) + len(f.get("devices") or {}) + len(f.get("fixtures") or []) for f in floors),
        })
    return rows


def clean_copies(raw: Any) -> list[dict[str, Any]]:
    """С диска берём только целые копии."""
    items = raw.get("copies") if isinstance(raw, dict) else None
    return [
        {"id": c["id"], "at": str(c.get("at") or ""), "auto": bool(c.get("auto")), "name": str(c.get("name") or ""), "why": str(c.get("why") or ""), "plan": c["plan"]}
        for c in (items if isinstance(items, list) else [])
        if isinstance(c, dict) and isinstance(c.get("id"), str) and isinstance(c.get("plan"), dict) and isinstance(c["plan"].get("floors"), list) and all(isinstance(f, dict) for f in c["plan"]["floors"])
    ]
