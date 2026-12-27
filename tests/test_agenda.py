"""Запуск: python tests/test_agenda.py"""
import importlib.util
from datetime import date
from pathlib import Path

path = Path(__file__).resolve().parents[1] / "custom_components/bms_tablet/agenda.py"
spec = importlib.util.spec_from_file_location("agenda", path)
agenda = importlib.util.module_from_spec(spec)
spec.loader.exec_module(agenda)
today = date(2026, 12, 25)


def refused(plans, msg):
    try:
        agenda.change(plans, msg, today)
    except ValueError:
        return True
    return False


add = {"action": "add", "day": "2026-12-25", "time": "18:30", "text": "  Забрать   посылку "}
plans = agenda.change([], add, today)
assert [(p["day"], p["time"], p["text"], p["done"]) for p in plans] == [("2026-12-25", "18:30", "Забрать посылку", False)]
first = plans[0]["id"]
plans = agenda.change(plans, {**add, "time": "", "text": "Уборка"}, today)
assert len({p["id"] for p in plans}) == 2 and plans[1]["time"] == ""
done = agenda.change(plans, {"action": "done", "plan_id": first, "done": True}, today)
assert [p["done"] for p in done] == [True, False] and [p["done"] for p in plans] == [False, False]
assert [p["text"] for p in agenda.change(done, {"action": "delete", "plan_id": first}, today)] == ["Уборка"]
for bad in ({"text": " "}, {"text": "я" * 121}, {"text": 5}, {"time": "25:00"}, {"day": "завтра"}, {"day": None}, {"action": "clear"}):
    assert refused(plans, {**add, **bad}), bad
old = {"id": "old", "day": "2025-01-01", "time": "", "text": "Старое", "done": False}
assert "old" not in {p["id"] for p in agenda.change([old], add, today)}  # записи старше года уходят сами
assert refused([{**plans[0], "id": str(i)} for i in range(agenda.MAX_PLANS)], add)
print("agenda: ok")
