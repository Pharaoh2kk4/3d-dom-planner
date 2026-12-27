"""Проверка серверной части push с заглушками Home Assistant: python tests/test_intercom_push.py"""
import asyncio, importlib.util, pathlib, sys, types

ROOT = pathlib.Path(__file__).resolve().parents[1] / "custom_components" / "bms_tablet"


def mod(name, **attrs):
    m = types.ModuleType(name); m.__dict__.update(attrs); sys.modules[name] = m; return m


class ClientError(Exception): pass
class ClientTimeout:
    def __init__(self, total): self.total = total
mod("aiohttp", ClientError=ClientError, ClientTimeout=ClientTimeout)
mod("voluptuous", Required=lambda *a, **k: a[0], Optional=lambda *a, **k: a[0], All=lambda *a, **k: None, Length=lambda **k: None, In=lambda *a: None)
ws = types.SimpleNamespace(websocket_command=lambda schema: (lambda f: f), async_response=lambda f: f,
                           async_register_command=lambda *a: None, event_message=lambda i, p: (i, p))
mod("homeassistant"); mod("homeassistant.components", websocket_api=ws); mod("homeassistant.components.websocket_api", **ws.__dict__)
mod("homeassistant.core", HomeAssistant=object, callback=lambda f: f)
SESSION = {}
mod("homeassistant.helpers"); mod("homeassistant.helpers.aiohttp_client", async_get_clientsession=lambda hass: SESSION["s"])


class Store:
    saved = None
    def __init__(self, hass, version, key): self.data = None
    async def async_load(self): return Store.saved
    async def async_save(self, data): Store.saved = data
    def async_delay_save(self, fn, delay): Store.saved = fn()
mod("homeassistant.helpers.storage", Store=Store)
pkg = mod("bms_tablet"); pkg.__path__ = []
for n in ("const", "webpush", "intercom_hub", "intercom_push", "intercom_ws"):
    spec = importlib.util.spec_from_file_location("bms_tablet." + n, ROOT / (n + ".py"))
    m = importlib.util.module_from_spec(spec); sys.modules["bms_tablet." + n] = m; spec.loader.exec_module(m)
W, H, P, WS = (sys.modules["bms_tablet." + n] for n in ("webpush", "intercom_hub", "intercom_push", "intercom_ws"))

UA = "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4"
SUB = {"endpoint": "https://web.push.apple.com/abc", "keys": {"p256dh": UA, "auth": "BTBZMqHH6r4Tts7J_aSIgg"}}


class Resp:
    def __init__(self, status): self.status = status
    async def __aenter__(self): return self
    async def __aexit__(self, *a): return False
class Session:
    def __init__(self, *statuses): self.statuses, self.calls = list(statuses), []
    def post(self, url, data=None, headers=None, timeout=None):
        self.calls.append((url, headers, data)); return Resp(self.statuses.pop(0))
class Hass:
    def __init__(self): self.data = {}; self.tasks = []; self.loop = types.SimpleNamespace(call_later=lambda *a: None)
    async def async_add_executor_job(self, f, *a): return f(*a)
    def async_create_task(self, coro): self.tasks.append(asyncio.ensure_future(coro))


def run(coro): return asyncio.run(coro)


def test_subscribe_send_and_gone():
    async def go():
        hub = H.IntercomHub(); svc = P.PushService(Hass(), hub); await svc.async_load()
        assert svc.public_key and Store.saved["vapid"] and not svc.subscribe(device_id="d", user_id="u", user_name="U", name="N", subscription={"endpoint": "http://x"})
        assert svc.subscribe(device_id="d", user_id="u", user_name="U", name="Phone", subscription=SUB)
        assert hub.peers() == [{"device_id": "d", "name": "Phone", "user": "U", "can_call": True, "online": False}]
        SESSION["s"] = Session(201); await svc.send("d", {"type": "call"})
        url, headers, body = SESSION["s"].calls[0]
        assert url == SUB["endpoint"] and headers["Urgency"] == "high" and headers["Authorization"].startswith("vapid ") and len(body) > 90
        # служба push говорит «подписки нет» -> убираем устройство из списка
        SESSION["s"] = Session(410); await svc.send("d", {"type": "call"})
        assert hub.peers() == [] and "d" not in Store.saved["subs"]
        # чужой пользователь не отпишет
        svc.subscribe(device_id="d2", user_id="u", user_name="U", name="X", subscription=SUB)
        svc.unsubscribe("d2", "other", False); assert hub.is_pushable("d2")
        svc.unsubscribe("d2", "u", False); assert not hub.is_pushable("d2")
        # ключ VAPID переживает перезапуск
        key = Store.saved["vapid"]; svc2 = P.PushService(Hass(), H.IntercomHub()); await svc2.async_load(); assert Store.saved["vapid"] == key
    run(go())


def test_ws_commands_and_actions():
    async def go():
        hass = Hass(); hub = WS.get_hub(hass)
        svc = P.PushService(hass, hub); await svc.async_load(); hass.data.setdefault("bms_tablet", {})["intercom_push"] = svc
        sent, errors = {}, {}
        def conn(uid):
            c = types.SimpleNamespace(user=types.SimpleNamespace(id=uid, name=uid, is_admin=False, system_generated=False), subscriptions={})
            c.send_result = lambda i, r=None: sent.setdefault(uid, []).append(r)
            c.send_error = lambda i, code, msg: errors.setdefault(uid, []).append(code)
            c.send_message = lambda m: None
            return c
        a, b = conn("alice"), conn("bob")
        WS.ws_subscribe(hass, a, {"id": 1, "device_id": "da", "name": "Alice phone", "can_call": True})
        WS.ws_subscribe(hass, b, {"id": 1, "device_id": "db", "name": "Bob phone", "can_call": True})
        WS.ws_push_key(hass, a, {"id": 2}); assert sent["alice"][-1]["public_key"] == svc.public_key
        # к чужому/неоткрытому устройству подписку не привязать
        WS.ws_push_subscribe(hass, a, {"id": 3, "device_id": "db", "subscription": SUB}); assert errors["alice"] == ["not_registered"]
        WS.ws_push_subscribe(hass, b, {"id": 3, "device_id": "db", "subscription": {"endpoint": "https://evil.example/x", "keys": {}}}); assert errors["bob"] == ["invalid_format"]
        WS.ws_push_subscribe(hass, b, {"id": 4, "device_id": "db", "subscription": SUB}); assert svc._data["subs"]["db"]["name"] == "Bob phone"
        # у Боба приложение свёрнуто: offer идёт и по сети, и push-ом
        WS.ws_visibility(hass, b, {"id": 5, "device_id": "db", "visible": False})
        SESSION["s"] = Session(201)
        WS.ws_signal(hass, a, {"id": 6, "from": "da", "to": "db", "call_id": "c1", "kind": "offer", "data": {"sdp": "x"}})
        await asyncio.gather(*hass.tasks)
        assert len(SESSION["s"].calls) == 1
        # приложение Боба закрыли: вызов копится, push уходит, при открытии доставляется
        hub.unregister(hub._devices["db"])
        SESSION["s"] = Session(201); hass.tasks.clear()
        WS.ws_signal(hass, a, {"id": 7, "from": "da", "to": "db", "call_id": "c2", "kind": "offer", "data": {"sdp": "x"}})
        await asyncio.gather(*hass.tasks); assert len(SESSION["s"].calls) == 1
        inbox = []
        b2 = conn("bob"); b2.send_message = lambda m: inbox.append(m[1])
        WS.ws_subscribe(hass, b2, {"id": 8, "device_id": "db", "name": "Bob phone", "can_call": True})
        assert [m["kind"] for m in inbox if m.get("type") == "signal"] == ["offer"]
    run(go())


if __name__ == "__main__":
    for name, fn in list(globals().items()):
        if name.startswith("test_"):
            fn(); print("ok", name)
