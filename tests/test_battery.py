"""Заряд батарейки: датчик находится по устройству, проценты важнее «села / в порядке»."""
import ast
from pathlib import Path
from types import SimpleNamespace as NS

source = (Path(__file__).parents[1] / "custom_components/bms_tablet/discovery.py").read_text(encoding="utf-8")
# Home Assistant для проверки не нужен: берём из файла одну чистую функцию
node = next(n for n in ast.parse(source).body if isinstance(n, ast.FunctionDef) and n.name == "battery_by_device")
scope = {}
exec(compile(ast.Module([node], []), "discovery.py", "exec"), scope)
find = scope["battery_by_device"]


def entry(entity_id, device, cls=None, original=None, disabled=None):
    return NS(entity_id=entity_id, domain=entity_id.split(".")[0], device_id=device, device_class=cls, original_device_class=original, disabled_by=disabled)


entries = [
    entry("binary_sensor.leak", "d1", original="moisture"),
    entry("binary_sensor.leak_low", "d1", original="battery"),
    entry("sensor.leak_battery", "d1", original="battery"),
    entry("sensor.leak_battery_2", "d1", original="battery"),
    entry("binary_sensor.motion_low", "d2", cls="battery"),
    entry("sensor.off_battery", "d3", original="battery", disabled="user"),
    entry("sensor.no_device", None, original="battery"),
    entry("sensor.by_state", "d4"),
    entry("light.lamp", "d5", original="battery"),
]
states = {"sensor.by_state": NS(attributes={"device_class": "battery"})}
assert find(entries, states.get) == {"d1": "sensor.leak_battery", "d2": "binary_sensor.motion_low", "d4": "sensor.by_state"}
print("ok battery")
