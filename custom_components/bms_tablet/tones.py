"""Лампы, которые меняют цвет щелчком выключателя.

Такая лампа (обычно «3 цвета») стоит на простом реле: выключили и сразу включили -
загорелся следующий оттенок. Сама она о нём не сообщает, поэтому оттенок считаем
по щелчкам. Порядок оттенков у производителей разный, его задаёт монтажник строкой
из букв: w тёплый, n нейтральный, c холодный, например "wnc".
"""

from __future__ import annotations

import re

# Выключили и включили быстрее - лампа перешла к следующему цвету, дольше - осталась на прежнем.
QUICK = 4.0
# Пауза между щелчками, когда цвет выбирают с планшета.
CLICK = 0.8
ORDER = re.compile(r"(?=[wnc]{2,3}\Z)(?!.*(.).*\1)[wnc]+\Z")


def valid(order) -> bool:
    return isinstance(order, str) and bool(ORDER.match(order))


def clicks(order: str, now: str | None, want: str) -> int:
    """Сколько раз щёлкнуть, чтобы от now прийти к want."""
    if want not in order:
        raise ValueError("У этой лампы нет такого цвета")
    start = order.index(now) if now and now in order else 0
    return (order.index(want) - start) % len(order)


class Tones:
    """Какой оттенок сейчас у каждой лампы: {entity_id: буква}."""

    def __init__(self, known: dict[str, str] | None = None) -> None:
        self.known = dict(known or {})
        self.orders: dict[str, str] = {}
        self._off_at: dict[str, float] = {}

    def now(self, entity_id: str) -> str | None:
        order = self.orders.get(entity_id)
        if not order:
            return None
        tone = self.known.get(entity_id)
        return tone if tone and tone in order else order[0]

    def switched(self, entity_id: str, old: str | None, new: str | None, at: float) -> bool:
        """Реле щёлкнуло. True - цвет сменился."""
        order = self.orders.get(entity_id)
        if not order:
            return False
        if new == "off" and old == "on":
            self._off_at[entity_id] = at
            return False
        if new != "on" or old != "off":
            # пропала связь: сколько лампа была без питания, неизвестно
            self._off_at.pop(entity_id, None)
            return False
        off_at = self._off_at.pop(entity_id, None)
        if off_at is None or at - off_at > QUICK:
            return False
        self.known[entity_id] = order[(order.index(self.now(entity_id)) + 1) % len(order)]
        return True
