"""ИК-пульты и связи приборов: что узнаётся, что уходит на планшет, что проверяется при сохранении."""
import ast
import importlib.util
import sys
import types
from pathlib import Path

base = Path(__file__).parents[1] / "custom_components/bms_tablet"
source = (base / "discovery.py").read_text(encoding="utf-8")
# Home Assistant для проверки не нужен: берём из файла чистые функции и списки слов
keep = [n for n in ast.parse(source).body if isinstance(n, (ast.FunctionDef, ast.Assign)) and not getattr(n, "decorator_list", None)]
scope = {"re": __import__("re"), "Any": object, "HomeAssistant": object, "REMOTE_DOMAINS": ("remote", "infrared")}
exec(compile(ast.Module(keep, []), "discovery.py", "exec"), scope)
role, ties = scope["auto_role"], scope["ties_of"]

assert role("remote.living", "ИК-пульт", None) == "remote" and role("infrared.living_emitter", "IR", "emitter") == "remote"
assert role("infrared.living_receiver", "IR", "receiver") is None, "приёмник ничем не управляет"
assert role("light.relay_1", "Реле 1", None) == "light", "свитч, переделанный в light, это свет"

cfg = {"via": {"media_player.tv": "remote.ir", "climate.ac": "remote.gone"}, "drives": {"binary_sensor.m": ["light.a", "light.gone"], "binary_sensor.x": ["light.gone"]}}
here = {"remote.ir", "light.a"}.__contains__
assert ties(cfg, "media_player.tv", "tv", here) == {"via": "remote.ir"}
assert ties(cfg, "climate.ac", "ac", here) == {}, "удалённый пульт не отключает кондиционер"
assert ties(cfg, "binary_sensor.m", "sensor_motion", here) == {"lights": ["light.a"]}
assert ties(cfg, "binary_sensor.x", "sensor_motion", here) == {} and ties({}, "light.a", "light", here) == {}

package = types.ModuleType("bms_ties")
package.__path__ = [str(base)]
sys.modules["bms_ties"] = package


def load(name):
    spec = importlib.util.spec_from_file_location(f"bms_ties.{name}", base / f"{name}.py")
    module = importlib.util.module_from_spec(spec)
    sys.modules[spec.name] = module
    spec.loader.exec_module(module)
    return module


check = load("validation").validate_home_patch
room = lambda **data: {"rooms": {"hall": data}}
check(room(via={"media_player.tv": "remote.ir"}, drives={"binary_sensor.m": ["light.a", "light.b"]}))
check(room(via={"media_player.tv": None}, drives={"binary_sensor.m": None}), True)
check(room(roles={"switch.ir": "remote"}))
for bad in (room(via={"media_player.tv": ""}), room(via={"media_player.tv": ["remote.ir"]}), room(via=[]), room(drives={"binary_sensor.m": "light.a"}), room(drives={"binary_sensor.m": []}), room(drives={"binary_sensor.m": [5]})):
    try:
        check(bad)
    except ValueError:
        continue
    raise AssertionError(f"принято: {bad}")
# в каждой комнате связи сливаются по ключу, а не затирают друг друга
store = ast.parse((base / "store.py").read_text(encoding="utf-8"))
part = [n for n in store.body if isinstance(n, ast.FunctionDef) and n.name == "merge_room" or isinstance(n, ast.Assign) and getattr(n.targets[0], "id", "") in ("MAP_KEYS", "LIST_KEYS")]
inside = {"Any": object}
exec(compile(ast.Module(part, []), "store.py", "exec"), inside)
saved = {"via": {"climate.ac": "remote.ir"}, "drives": {"binary_sensor.m": ["light.a", "light.b"]}}
inside["merge_room"](saved, {"via": {"media_player.tv": "remote.ir", "climate.ac": None}, "drives": {"binary_sensor.m": ["light.a"]}})
assert saved == {"via": {"media_player.tv": "remote.ir"}, "drives": {"binary_sensor.m": ["light.a"]}}
print("ok ties")
