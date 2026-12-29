"""Запуск: python tests/test_copies.py"""
import importlib.util
from pathlib import Path

spec = importlib.util.spec_from_file_location("copies_data", Path(__file__).resolve().parents[1] / "custom_components/bms_tablet/copies_data.py")
C = importlib.util.module_from_spec(spec)
spec.loader.exec_module(C)


def refused(call, *args):
    try:
        call(*args)
    except ValueError:
        return True
    return False


def plan(n):
    return {"floors": [{"name": "1 этаж", "rooms": [{"x": 0, "y": 0, "w": n, "h": 3}], "items": [{"type": "door"}, {"type": "sofa"}], "devices": {"light.a": {}}, "fixtures": [{}, {}]}]}


def add(copies, n, auto=True, **more):
    return C.change_copies(copies, {"action": "add", "id": f"c{n}", "now": f"2026-12-28T10:{n:02}:00", "plan": plan(n), "auto": auto, **more})


one = add([], 1, why="Перед сохранением")
two = add(one, 2)
assert [c["id"] for c in two] == ["c2", "c1"] and len(one) == 1, "свежие первыми, прежний список цел"
assert add(two, 1) is two, "одинаковую копию второй раз не храним"
assert len(add(two, 1, auto=False)) == 3, "свою копию храним всегда"
assert C.change_copies(two, {"action": "add", "id": "x", "now": "", "auto": True, "plan": {"floors": [{"rooms": []}]}}) is two
assert C.brief(one)[0] == {"id": "c1", "at": "2026-12-28T10:01:00", "auto": True, "name": "", "why": "Перед сохранением", "floors": 1, "rooms": 1, "things": 4}

# свои копии программа не вытесняет
many = add([], 0, auto=False, name=" Сдача объекта ")
for n in range(1, 40):
    many = add(many, n)
assert len(many) == C.MAX_AUTO + 1 and many[0]["id"] == "c39" and many[-1]["name"] == "Сдача объекта"
own = []
for n in range(C.MAX_OWN):
    own = add(own, n, auto=False)
assert refused(add, own, 99, False)

assert [c["id"] for c in C.change_copies(two, {"action": "delete", "id": "c2"})] == ["c1"]
assert refused(C.change_copies, two, {"action": "delete", "id": "нет"}) and refused(C.found, two, "нет") and refused(C.change_copies, two, {"action": "add", "id": "x", "now": "", "plan": {}})
assert C.found(two, "c1")["plan"] == plan(1)
assert C.clean_copies({"copies": [*two, 5, {"id": "a"}, {"id": "b", "plan": {"floors": [1]}}]}) == two and C.clean_copies(None) == []
print("копии чертежа: порядок")
