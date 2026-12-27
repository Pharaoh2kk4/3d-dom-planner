"""Запуск: python -m pytest tests  (или python tests/test_intercom_hub.py)."""
import importlib.util, pathlib, sys

spec = importlib.util.spec_from_file_location(
    "intercom_hub", pathlib.Path(__file__).parents[1] / "custom_components/bms_tablet/intercom_hub.py")
hub_mod = importlib.util.module_from_spec(spec)
sys.modules["intercom_hub"] = hub_mod
spec.loader.exec_module(hub_mod)
IntercomHub, HubError = hub_mod.IntercomHub, hub_mod.HubError


def reg(hub, did, user="u1", admin=False, owner=None):
    inbox = []
    owner = owner or object()
    dev = hub.register(device_id=did, name=did.upper(), user_id=user, user_name=user,
                       is_admin=admin, owner=owner, send=inbox.append)
    return dev, owner, inbox


def raises(code, fn):
    try:
        fn()
    except HubError as err:
        assert err.code == code, err.code
        return
    raise AssertionError("ожидали " + code)


def test_peers_broadcast_and_signal():
    hub = IntercomHub()
    a, oa, ia = reg(hub, "a", "u1")
    b, ob, ib = reg(hub, "b", "u2")
    assert [p["device_id"] for p in ia[-1]["peers"]] == ["a", "b"]
    hub.signal(sender_id="a", owner=oa, to="b", call_id="c1", kind="offer", data={"sdp": "x"})
    msg = ib[-1]
    assert msg["type"] == "signal" and msg["from"] == "a" and msg["data"] == {"sdp": "x"}
    hub.unregister(b)
    assert [p["device_id"] for p in ia[-1]["peers"]] == ["a"]
    raises("offline", lambda: hub.signal(sender_id="a", owner=oa, to="b", call_id="c1", kind="hangup", data=None))


def test_cannot_spoof_sender():
    hub = IntercomHub()
    a, oa, _ = reg(hub, "a", "u1")
    b, ob, _ = reg(hub, "b", "u2")
    raises("not_registered", lambda: hub.signal(sender_id="a", owner=ob, to="b", call_id="c", kind="offer", data=None))
    raises("not_registered", lambda: hub.signal(sender_id="zzz", owner=oa, to="b", call_id="c", kind="offer", data=None))
    raises("offline", lambda: hub.signal(sender_id="a", owner=oa, to="a", call_id="c", kind="offer", data=None))
    raises("invalid_format", lambda: hub.signal(sender_id="a", owner=oa, to="b", call_id="c", kind="boom", data=None))


def test_device_id_ownership_and_reconnect():
    hub = IntercomHub()
    old, _, _ = reg(hub, "a", "u1")
    raises("device_owned", lambda: reg(hub, "a", "u2"))
    new, _, inbox = reg(hub, "a", "u1")          # то же устройство переподключилось
    hub.unregister(old)                            # старая подписка не снимает новую
    assert [p["device_id"] for p in hub.peers()] == ["a"]
    reg(hub, "a", "root", admin=True)              # админ может
    hub.unregister(new)


def test_validation_and_limit():
    hub = IntercomHub()
    raises("invalid_format", lambda: reg(hub, "bad id!"))
    raises("invalid_format", lambda: hub.register(device_id="a", name="  ", user_id="u", user_name="u",
                                                  is_admin=False, owner=object(), send=lambda p: None))
    for i in range(hub_mod.MAX_DEVICES):
        reg(hub, f"d{i}")
    raises("hub_full", lambda: reg(hub, "extra"))


def test_dead_socket_does_not_break_others():
    hub = IntercomHub()
    hub.register(device_id="x", name="X", user_id="u", user_name="u", is_admin=False,
                 owner=object(), send=lambda p: 1 / 0)
    _, _, inbox = reg(hub, "y")
    assert inbox and inbox[-1]["type"] == "peers"


def test_device_without_mic_is_listed_but_cannot_be_called():
    hub = IntercomHub()
    a, oa, ia = reg(hub, "a", "u1")
    inbox = []
    owner = object()
    hub.register(device_id="w", name="W", user_id="u2", user_name="u2", is_admin=False,
                 owner=owner, send=inbox.append, can_call=False)
    peers = {p["device_id"]: p["can_call"] for p in ia[-1]["peers"]}
    assert peers == {"a": True, "w": False}
    assert {p["device_id"] for p in inbox[-1]["peers"]} == {"a", "w"}  # видит остальных
    raises("no_mic", lambda: hub.signal(sender_id="a", owner=oa, to="w", call_id="c", kind="offer", data={}))
    hub.signal(sender_id="a", owner=oa, to="w", call_id="c", kind="hangup", data=None)  # отбой доходит


def test_turn_config_parsing():
    ok = hub_mod.parse_turn_config({"key_id": "0123456789abcdef0123456789abcdef", "secret": " primer-ne-nastoyashchiy-klyuch "})
    assert ok == ("0123456789abcdef0123456789abcdef", "primer-ne-nastoyashchiy-klyuch")
    for bad in (None, [], {}, {"key_id": "x", "secret": "primer-ne-nastoyashchiy-klyuch"},
                {"key_id": "../../etc/passwd", "secret": "primer-ne-nastoyashchiy-klyuch"},
                {"key_id": "0123456789abcdef", "secret": "short"}, {"key_id": 1, "secret": 2}):
        assert hub_mod.parse_turn_config(bad) is None, bad


def test_call_to_closed_app_goes_through_push():
    hub = IntercomHub()
    a, oa, ia = reg(hub, "a", "u1")
    # b закрыт, но на него можно отправить push
    hub.set_pushable("b", {"name": "B", "user": "u2"})
    peer_b = [p for p in ia[-1]["peers"] if p["device_id"] == "b"][0]
    assert peer_b["online"] is False and peer_b["can_call"] is True
    # offer -> push и «ringing» звонящему; вызов ждёт открытия приложения
    actions = hub.signal(sender_id="a", owner=oa, to="b", call_id="c1", kind="offer", data={"sdp": "o", "video": True}, now=100.0)
    assert actions == [{"push": "b", "message": {"type": "call", "call_id": "c1", "from_name": "A", "video": True}, "ttl": 45}]
    assert ia[-1]["kind"] == "ringing" and ia[-1]["from"] == "b"
    hub.signal(sender_id="a", owner=oa, to="b", call_id="c1", kind="ice", data={"candidate": {"c": 1}}, now=101.0)
    hub.signal(sender_id="a", owner=oa, to="b", call_id="OTHER", kind="ice", data={"candidate": {"c": 9}}, now=101.0)  # чужой вызов не копится
    # приложение открыли в срок: получает offer и ice по порядку
    ib = []
    b = hub.register(device_id="b", name="B", user_id="u2", user_name="u2", is_admin=False, owner=object(),
                     send=ib.append, now=110.0)
    kinds = [m["kind"] for m in ib if m["type"] == "signal"]
    assert kinds == ["offer", "ice"], kinds
    # повторно не доставляется
    hub.unregister(b)
    b2, ob2, ib2 = reg(hub, "b", "u2")
    assert not [m for m in ib2 if m["type"] == "signal"]


def test_push_call_expires_and_cancels():
    hub = IntercomHub()
    a, oa, ia = reg(hub, "a", "u1")
    hub.set_pushable("b", {"name": "B", "user": "u2"})
    hub.signal(sender_id="a", owner=oa, to="b", call_id="c1", kind="offer", data={"sdp": "o"}, now=100.0)
    assert hub.take_expired(now=120.0) == []
    assert hub.take_expired(now=146.0) == [{"to": "b", "call_id": "c1", "from_name": "A"}]
    assert hub.take_expired(now=200.0) == []
    # просроченный вызов при открытии приложения не доставляется
    hub.signal(sender_id="a", owner=oa, to="b", call_id="c2", kind="offer", data={"sdp": "o"}, now=300.0)
    b, ob, ib = hub.register(device_id="b", name="B", user_id="u2", user_name="u2", is_admin=False, owner=object(),
                             send=(inbox := []).append, now=400.0), None, inbox
    assert not [m for m in inbox if m["type"] == "signal"]
    # отбой звонящего: push «cancel», вызов снят
    hub.unregister(b)
    hub.signal(sender_id="a", owner=oa, to="b", call_id="c3", kind="offer", data={"sdp": "o"}, now=500.0)
    out = hub.signal(sender_id="a", owner=oa, to="b", call_id="c3", kind="hangup", data=None, now=502.0)
    assert out == [{"push": "b", "message": {"type": "cancel", "call_id": "c3"}, "ttl": 60}]
    assert hub.take_expired(now=999.0) == []


def test_hidden_app_gets_push_too_and_unpushable_stays_offline():
    hub = IntercomHub()
    a, oa, ia = reg(hub, "a", "u1")
    b, ob, ib = reg(hub, "b", "u2")
    hub.set_pushable("b", {"name": "B", "user": "u2"})
    hub.set_visible("b", object(), False)           # чужое соединение: игнорируется
    assert hub.signal(sender_id="a", owner=oa, to="b", call_id="c1", kind="offer", data={"sdp": "o"}) == []
    hub.set_visible("b", ob, False)
    actions = hub.signal(sender_id="a", owner=oa, to="b", call_id="c2", kind="offer", data={"sdp": "o"})
    assert [x["message"]["type"] for x in actions] == ["call"] and ib[-1]["kind"] == "offer"
    # без подписки на push закрытое устройство по-прежнему «не в сети»
    raises("offline", lambda: hub.signal(sender_id="a", owner=oa, to="zzz", call_id="c3", kind="offer", data=None))
    hub.set_pushable("b", None)
    assert hub.signal(sender_id="a", owner=oa, to="b", call_id="c4", kind="offer", data={"sdp": "o"}) == []


if __name__ == "__main__":
    for name, fn in list(globals().items()):
        if name.startswith("test_"):
            fn(); print("ok", name)
