"""Запуск: python tests/test_plan_validation.py"""
import importlib
import sys
import types
from pathlib import Path

# пакет без __init__: проверка плана не требует установленного Home Assistant
package = types.ModuleType("bms_plan_test")
package.__path__ = [str(Path(__file__).resolve().parents[1] / "custom_components/bms_tablet")]
sys.modules["bms_plan_test"] = package
v = importlib.import_module("bms_plan_test.validation")


def plan(room=None, item=None):
    base = {"area_id": None, "name": "", "x": 0, "y": 0, "w": 4, "h": 4}
    return {"floors": [{"name": "1 этаж", "rooms": [{**base, **(room or {})}], "items": [{"type": "door", "x": 1, "y": 0, "rot": 0, **(item or {})}], "devices": {}}]}


def refused(value):
    try:
        v.validate_plan(value)
    except ValueError:
        return True
    return False


# мотор: только у двери и окна и только привод
v.validate_plan(plan(item={"motor": "cover.vhodnaya_dver"}))
v.validate_plan(plan(item={"type": "window", "motor": "cover.okno"}))
assert refused(plan(item={"motor": "light.kuhnya"})) and refused(plan(item={"motor": 5})) and refused(plan(item={"type": "sofa", "motor": "cover.okno"}))

# мебель: своё название и вид с фото
part = {"s": "cyl", "x": 0, "y": 0, "z": -0.4, "w": 0.2, "h": 1, "d": 0.2, "a": "x", "c": "#a0b1c2", "m": "wood"}
look = {"h": 1.2, "shape": "round", "color": "#a0b1c2", "color2": "#000000", "material": "leather", "parts": [part]}
sofa = {"type": "custom", "name": "Пианино", "look": look}
v.validate_plan(plan(item=sofa))
v.validate_plan(plan(item={"type": "chair"}))
for bad in ({"color": "red"}, {"color": "#A0B1C2;"}, {"shape": "star"}, {"material": ["wood"]}, {"h": 90}, {"url": "x"}, {"parts": [part] * 61}, {"parts": [{**part, "w": float("nan")}]}, {"parts": [{**part, "s": "mesh"}]}, {"parts": [{**part, "extra": 1}]}, {"parts": {}}):
    assert refused(plan(item={**sofa, "look": {**look, **bad}})), bad
assert refused(plan(item={**sofa, "name": "я" * 61})) and refused(plan(item={"look": look})) and refused(plan(item={"name": "Дверь"}))

corners = [{"x": 0, "y": 0}, {"x": 4, "y": 0}, {"x": 0, "y": 4}]
v.validate_plan(plan())
v.validate_plan(plan({"points": corners}, {"w": 1.6, "flip": 3}))
v.validate_plan(plan(item={"type": "sofa", "w": 3, "d": 1.1, "rot": 33.5}))
for bad in (plan({"points": corners[:2]}), plan({"points": [{"x": 0, "y": 0, "z": 1}] * 3}), plan({"points": [{"x": -1, "y": 0}] * 3}), plan({"points": corners * 30}),
            plan(item={"w": 0}), plan(item={"w": "2"}), plan(item={"flip": 7}), plan(item={"script": 1})):
    assert refused(bad), bad
# связь с приборами: вид прибора, прибор за мебелью и имена для поиска пропавших
def linked(place=None, names=None):
    base = plan()
    base["floors"][0]["devices"] = {"switch.rozetka": {"x": 1, "y": 1, **(place or {})}}
    return {**base, **({} if names is None else {"names": names})}


v.validate_plan(linked({"model": "fridge", "rot": 90}, {"switch.rozetka": "Розетка 3"}))
v.validate_plan(plan(item={"type": "fridge", "entity": "switch.rozetka"}))
for bad in (linked({"model": "rocket"}), linked({"model": ["fridge"]}), linked(names=[]), linked(names={"switch.a": 5}), linked(names={"switch.a": "я" * 300}), plan(item={"type": "sofa", "entity": "switch.a"}), plan(item={"entity": "switch.a"}), plan(item={"type": "fridge", "entity": "light.a"}), plan(item={"type": "fridge", "entity": 1}), plan(item={"type": "fridge", "entity": ""})):
    assert refused(bad), bad
# виды проёмов и балкон
for good in (plan(item={"kind": "open"}), plan(item={"kind": "slide", "w": 3.4, "flip": 2, "motor": "cover.a"}), plan(item={"type": "window", "kind": "balcony"}), plan({"kind": "balcony"})):
    v.validate_plan(good)
for bad in (plan(item={"kind": "balcony"}), plan(item={"type": "window", "kind": "open"}), plan(item={"kind": None}), plan(item={"kind": ["open"]}), plan(item={"type": "sofa", "kind": "open"}), plan(item={"kind": "open", "motor": "cover.a"}), plan({"kind": "roof"}), plan({"kind": ["balcony"]})):
    assert refused(bad), bad
# инженерия и отделка комнаты
def fitted(fix):
    base = plan()
    base["floors"][0]["fixtures"] = [fix]
    return base


for good in ({"type": "socket", "x": 1, "y": 0.1, "ports": "ppl", "ip": True, "h": 0.3}, {"type": "spots", "x": 1, "y": 1, "group": "4", "more": [{"x": 2, "y": 1}], "entity": "light.a"},
             {"type": "switch", "x": 1, "y": 0.1, "keys": [["4"], ["5", "6"]], "kind": "pass"}, {"type": "trench", "x": 1, "y": 1, "w": 2.2, "rot": 90}, {"type": "leak", "x": 1, "y": 1, "entity": "binary_sensor.a"}):
    v.validate_plan(fitted(good))
for bad in ({"type": "ufo", "x": 1, "y": 1}, {"type": "socket", "x": 1, "y": 1, "ports": "xyz"}, {"type": "spots", "x": 1, "y": 1, "ports": "p"}, {"type": "spots", "x": 1, "y": 1, "entity": "lock.a"}, {"type": "spots", "x": float("nan"), "y": 1},
            {"type": "spots", "x": 1, "y": 1, "more": [{"x": 1, "y": 1, "h": 1}]}, {"type": "switch", "x": 1, "y": 1, "keys": []}, {"type": "lamp", "x": 1, "y": 1, "script": 1}):
    assert refused(fitted(bad)), bad
v.validate_plan(plan({"id": "r-12ab", "real": True, "finish": {"floor": {"m": "parquet", "c": "#b99a72"}, "accents": {"2": {"m": "slat"}}}}))
for bad in ({"id": "../x"}, {"real": 1}, {"finish": {"floor": {"m": "slat"}}}, {"finish": {"walls": {"c": "red"}}}, {"finish": {"accents": {"0": {}}}}, {"finish": {"door": {}}}):
    assert refused(plan(bad)), bad
print("ok plan validation")
