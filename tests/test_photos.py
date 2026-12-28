"""Запуск: python tests/test_photos.py"""
import importlib.util
from pathlib import Path

spec = importlib.util.spec_from_file_location("photos_data", Path(__file__).resolve().parents[1] / "custom_components/bms_tablet/photos_data.py")
P = importlib.util.module_from_spec(spec)
spec.loader.exec_module(P)


def refused(call, *args):
    try:
        call(*args)
    except ValueError:
        return True
    return False


add = lambda photos, n, room="r-12ab": P.change_photos(photos, {"action": "add", "room": room, "shot": {"id": f"{n:032x}", "file": f"{n}.jpg", "side": ""}})
one = add({}, 1)
two = add(one, 2)
assert len(one["r-12ab"]["shots"]) == 1 and len(two["r-12ab"]["shots"]) == 2, "прежний список не меняется"
side = P.change_photos(two, {"action": "side", "room": "r-12ab", "id": f"{1:032x}", "side": "wall3"})
assert side["r-12ab"]["shots"][0]["side"] == "wall3"
assert refused(P.change_photos, two, {"action": "side", "room": "r-12ab", "id": f"{1:032x}", "side": "../x"})
assert refused(P.change_photos, two, {"action": "delete", "room": "r-12ab", "id": "нет"}) and refused(P.change_photos, {}, {"action": "add", "room": "../etc", "shot": {}})
told = P.change_photos(side, {"action": "result", "room": "r-12ab", "missing": [" Пол ", "", "x" * 500], "now": "2026-12-28"})
assert told["r-12ab"]["missing"] == ["Пол", "x" * 200]
gone = P.change_photos(one, {"action": "delete", "room": "r-12ab", "id": f"{1:032x}"})
assert gone == {}, "пустая комната не хранится"
full = {}
for n in range(P.MAX_SHOTS): full = add(full, n)
assert refused(add, full, 99)
assert P.clean_photos({"r-12ab": {"shots": [{"id": "a", "file": "a.jpg"}, 5], "missing": ["x", 1]}, "../": {}, "r-0000": 7}) == {"r-12ab": {"shots": [{"id": "a", "file": "a.jpg"}], "missing": ["x"]}}

# страница задания: ключ длинный, живёт несколько часов, лишнего не принимает
now = [0.0]
desk = P.AiDesk(lambda: now[0])
task = {"kind": "photos", "title": "Спальня", "text": "Задание", "photos": [{"id": "a" * 32, "title": "Стена 1"}]}
key = desk.open(task)
assert len(key) > 40 and desk.get(key)["text"] == "Задание" and desk.get("угадал") is None
desk.answer(key, "{}")
assert desk.get(key)["answer"] == "{}" and desk.get(key)["count"] == 1
assert refused(desk.answer, key, " ") and refused(desk.answer, "чужой", "{}") and refused(desk.answer, key, "x" * (P.MAX_TASK + 1))
for bad in ({"text": ""}, {"kind": "x"}, {"photos": [{"id": "../a", "title": "x"}]}, {"title": " "}):
    assert refused(desk.open, {**task, **bad}), bad
now[0] = P.TASK_HOURS * 3600 + 1
assert desk.get(key) is None, "срок вышел"
keys = [desk.open(task) for _ in range(P.MAX_TASKS + 1)]
assert desk.get(keys[0]) is None and desk.get(keys[-1])
desk.close(keys[-1])
assert desk.get(keys[-1]) is None
print("ok photos")
