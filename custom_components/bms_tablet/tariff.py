"""Цены на электричество с калькулятора het.uz.

Сайт отдаёт стоимость месячного расхода, а не цену ступени, поэтому цена ступени -
это прирост стоимости, делённый на прирост киловатт-часов. На сайт уходят только
круглые числа 200, 500, 1000…: расход самого дома туда не отправляется.
"""

from __future__ import annotations

from collections.abc import Awaitable, Callable
import json
from typing import Any

URL = "https://het.uz/ru/pages/get-calc4"
# обычный дом и дом с электроплитами; "off" - цены не показывать
KINDS = {"home": 0, "stove": 1}
CHOICES = ("home", "stove", "off")
BOUNDS = (200, 500, 1000, 5000, 10000)


def query(category: int, kwh: int) -> dict[str, str]:
    return {
        "Calculator[type]": "0",
        "Calculator[category]": str(category),
        "Calculator[amount]": str(kwh),
        "Calculator[currency]": "0",
    }


def parse(body: str) -> float:
    """Стоимость из ответа сайта. Он кодирует JSON дважды."""
    data = json.loads(body)
    if isinstance(data, str):
        data = json.loads(data)
    try:
        return float(data["new"]["value"])
    except (KeyError, TypeError) as err:
        raise ValueError("het.uz ответил не так, как раньше") from err


async def tiers(total: Callable[[int], Awaitable[float]]) -> list[list[Any]]:
    """[[верхняя граница или None, цена 1 кВт·ч]…]; total(кВт·ч) - стоимость месяца."""
    result: list[list[Any]] = []
    before_kwh, before_cost = 0, 0.0
    for kwh in (*BOUNDS, BOUNDS[-1] + 100):
        cost = await total(kwh)
        price = round((cost - before_cost) / (kwh - before_kwh), 2)
        if not 0 < price < 100_000:
            raise ValueError(f"подозрительная цена: {price}")
        result.append([kwh if kwh in BOUNDS else None, price])
        before_kwh, before_cost = kwh, cost
    return result
