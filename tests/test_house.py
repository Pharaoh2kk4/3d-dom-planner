"""Запуск: python tests/test_house.py. Таймер выключения, цвет по щелчку, цены, проверка настроек.

Home Assistant не нужен: вместо него крошечные заглушки с теми же именами.
"""
import asyncio
from datetime import datetime, timedelta, timezone
import importlib
from pathlib import Path
import sys
import types
from types import SimpleNamespace as NS

ROOT = Path(__file__).resolve().parents[1] / "custom_components/bms_tablet"
package = types.ModuleType("bms_house_test")
package.__path__ = [str(ROOT)]
sys.modules["bms_house_test"] = package


def stub(name, **items):
    module = types.ModuleType(name)
    module.__dict__.update(items)
    sys.modules[name] = module


clock = NS(now=datetime(2026, 12, 26, 12, 0, tzinfo=timezone.utc))
timers = []


def track(hass, job, at):
    entry = (at, job)
    timers.append(entry)
    return lambda: entry in timers and timers.remove(entry)


def parse(value):
    try:
        return datetime.fromisoformat(value)
    except (TypeError, ValueError):
        return None


class HassError(Exception):
    pass


page = NS(total=None, asked=[])


class Answer:
    def __init__(self, params):
        self.params = params

    async def __aenter__(self):
        return self

    async def __aexit__(self, *args):
        return False

    def raise_for_status(self):
        pass

    async def text(self):
        kwh = int(self.params["Calculator[amount]"])
        page.asked.append(kwh)
        return page.total(kwh)


stub("aiohttp", ClientError=type("ClientError", (Exception,), {}), ClientTimeout=lambda total: total)
stub("homeassistant")
stub("homeassistant.const", EVENT_STATE_CHANGED="state_changed")
stub("homeassistant.core", Context=object, HomeAssistant=object, callback=lambda f: f)
stub("homeassistant.exceptions", HomeAssistantError=HassError)
stub("homeassistant.helpers")
stub("homeassistant.helpers.aiohttp_client", async_get_clientsession=lambda hass: NS(get=lambda url, params, headers, timeout: Answer(params)))
stub("homeassistant.helpers.dispatcher", async_dispatcher_connect=lambda *a: lambda: None, async_dispatcher_send=lambda hass, signal: hass.sent.append(signal))
stub("homeassistant.helpers.event", async_track_point_in_utc_time=track)
dt = NS(utcnow=lambda: clock.now, parse_datetime=parse, now=lambda: clock.now)
stub("homeassistant.util", dt=dt)
ROOMS = []
stub("bms_house_test.discovery", async_room_payload=lambda *a: ROOMS)
stub("bms_house_test.store", BmsTabletStore=object, NotLoaded=HassError)

house_module = importlib.import_module("bms_house_test.house")
tariff = importlib.import_module("bms_house_test.tariff")
tones = importlib.import_module("bms_house_test.tones")
v = importlib.import_module("bms_house_test.validation")


class Store:
    def __init__(self, home=None, runtime=None):
        self._home, self._runtime = home or {}, runtime or {}

    def home(self):
        return self._home

    def backgrounds(self):
        return {}

    def runtime(self):
        return self._runtime

    async def async_set_runtime(self, **changes):
        self._runtime = {**self._runtime, **changes}


class Hass:
    def __init__(self, states):
        self.sent, self.calls, self.on = [], [], None
        self.values = dict(states)
        self.states = NS(get=lambda i: NS(state=self.values[i], attributes={}) if i in self.values else None)
        self.bus = NS(async_listen=lambda *a, **k: lambda: None)
        self.services = NS(async_call=self.call)

    async def call(self, domain, service, data, blocking=False, context=None):
        ids = data["entity_id"] if isinstance(data["entity_id"], list) else [data["entity_id"]]
        self.calls.append((f"{domain}.{service}", *ids))
        for i in ids:
            self.values[i] = "on" if service == "turn_on" else "off"


def refused(job):
    try:
        job()
    except ValueError:
        return True
    return False


# --------------------------------------------------------- цвет по щелчку
assert all(tones.valid(x) for x in ("wnc", "cwn", "wc")) and not any(tones.valid(x) for x in ("w", "wwn", "wnx", "wncw", "", None, "wnc\n"))
assert [tones.clicks("wnc", "c", t) for t in "wnc"] == [1, 2, 0] and tones.clicks("wnc", None, "n") == 1
assert refused(lambda: tones.clicks("wc", "w", "n"))
t = tones.Tones()
t.orders = {"switch.l": "wnc"}
assert t.now("switch.l") == "w" and t.now("light.other") is None
t.switched("switch.l", "on", "off", 0)
assert t.switched("switch.l", "off", "on", 1.5) and t.now("switch.l") == "n", "быстро - следующий цвет"
t.switched("switch.l", "on", "off", 10)
assert not t.switched("switch.l", "off", "on", 60) and t.now("switch.l") == "n", "долго - цвет прежний"
t.switched("switch.l", "on", "off", 70)
t.switched("switch.l", "off", "unavailable", 71)
assert not t.switched("switch.l", "unavailable", "on", 72) and not t.switched("switch.l", "off", "on", 73)


# -------------------------------------------------------------- тарифы
def cost(kwh):
    return min(kwh, 200) * 650 + max(0, min(kwh, 500) - 200) * 900 + max(0, min(kwh, 1000) - 500) * 1100 + max(0, min(kwh, 5000) - 1000) * 1600 + max(0, min(kwh, 10000) - 5000) * 1900 + max(0, kwh - 10000) * 2200


def answer(kwh):
    import json
    return json.dumps(json.dumps({"new": {"value": cost(kwh)}}))


PRICES = [[200, 650], [500, 900], [1000, 1100], [5000, 1600], [10000, 1900], [None, 2200]]
assert tariff.parse(answer(300)) == 220000
assert refused(lambda: tariff.parse('"{}"')) and refused(lambda: tariff.parse("<html>"))


async def prices():
    page.total = answer
    store = Store()
    h = house_module.House(Hass({}), store)
    first = await h.async_tariff()
    assert first["kind"] == "home" and first["tiers"] == PRICES and page.asked == [200, 500, 1000, 5000, 10000, 10100], first
    await h.async_tariff()
    assert len(page.asked) == 6, "сутки сайт не трогаем"
    clock.now += timedelta(hours=25)
    page.total = lambda kwh: "сайт сломался"
    assert (await h.async_tariff())["tiers"] == PRICES, "сайт лежит - прежние цены"
    asked = len(page.asked)
    await h.async_tariff()
    assert len(page.asked) == asked, "и не долбим его чаще раза в час"
    assert "tiers" not in await house_module.House(Hass({}), Store()).async_tariff(), "цен ещё не было - ничего не выдумываем"
    assert await house_module.House(Hass({}), Store({"tariff": "off"})).async_tariff() == {"kind": "off"}


# ------------------------------------------------------ выключить через
def entity(i, role):
    return {"entity_id": i, "role": role}


STATES = {"light.a": "on", "light.b": "off", "switch.fridge": "on", "climate.ac": "cool", "climate.floor": "heat", "media_player.tv": "standby", "media_player.k": "playing", "fan.x": "unavailable"}


async def timer():
    ROOMS[:] = [{"entities": [entity("light.a", "light"), entity("light.b", "light"), entity("switch.fridge", "other"), entity("climate.ac", "ac"), entity("climate.floor", "floor"),
                              entity("media_player.tv", "tv"), entity("media_player.k", "tv"), entity("fan.x", "fan")]}, {"entities": [entity("light.a", "light")]}]
    hass, store = Hass(STATES), Store()
    h = house_module.House(hass, store)
    await h.async_start()
    await h.async_off_after(30)
    await h.async_off_after(60)
    assert len(timers) == 1 and h.off_at == clock.now + timedelta(minutes=60) and store.runtime()["off_at"], "новый срок заменяет старый"
    # перезапуск Home Assistant: таймер на месте
    timers.clear()
    again = house_module.House(hass, store)
    await again.async_start()
    assert len(timers) == 1 and again.off_at == h.off_at
    at, job = timers.pop()
    await job(at)
    assert hass.calls == [("climate.set_hvac_mode", "climate.ac"), ("homeassistant.turn_off", "light.a", "media_player.k")], hass.calls
    assert hass.values["switch.fridge"] == "on" and hass.values["climate.floor"] == "heat", "холодильник и отопление не трогаем"
    assert again.off_at is None and store.runtime()["off_at"] is None
    await again.async_off_after(15)
    await again.async_off_after(0)
    assert not timers and again.off_at is None
    late = Store(runtime={"off_at": (clock.now - timedelta(hours=3)).isoformat()})
    await house_module.House(hass, late).async_start()
    assert not timers and late.runtime()["off_at"] is None, "проспали - дом среди дня не гасим"


async def tone():
    house_module.tones.CLICK = 0
    hass, store = Hass({"switch.l": "off"}), Store({"rooms": {"a": {"entity_tones": {"switch.l": "wnc", "switch.bad": "zz"}}, "b": None}})
    h = house_module.House(hass, store)
    await h.async_start()
    assert h.tones.orders == {"switch.l": "wnc"}
    await h.async_set_tone("switch.l", "c", False)
    assert [c[0][14:] for c in hass.calls] == ["turn_on", "turn_off", "turn_on", "turn_off", "turn_on"] and h.tones.now("switch.l") == "c" and store.runtime()["tones"] == {"switch.l": "c"}
    hass.calls.clear()
    await h.async_set_tone("switch.l", "w", True)
    assert not hass.calls and h.tones.now("switch.l") == "w", "поправка счёта лампу не щёлкает"
    for bad in (("switch.no", "w"), ("switch.l", "x")):
        try:
            await h.async_set_tone(*bad, False)
            raise AssertionError(bad)
        except ValueError:
            pass


asyncio.run(prices())
asyncio.run(timer())
asyncio.run(tone())

# ------------------------------------------------- настройки из редактора
v.validate_home_patch({"scenes": {"list": ["scene.kino", "script.utro"], "leave": False}, "tariff": "stove"})
v.validate_home_patch({"scenes": {"list": None}, "rooms": {"a": {"entity_tones": {"switch.l": "wnc"}}}})
v.validate_home_patch({"rooms": {"a": {"entity_tones": {"switch.l": None}}}}, True)
for bad in ({"scenes": {"list": ["light.a"]}}, {"scenes": {"list": [None]}}, {"scenes": {"x": 1}}, {"scenes": []}, {"tariff": "free"}, {"rooms": {"a": {"entity_tones": {"switch.l": "www"}}}}):
    assert refused(lambda: v.validate_home_patch(bad)), bad
print("ok house")
