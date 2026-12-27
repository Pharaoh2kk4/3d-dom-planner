"""Проверка Web Push: шифрование сверяется с примером из RFC 8291 (приложение A)."""
import importlib.util
import json
import pathlib
import sys

from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.hazmat.primitives.asymmetric.utils import encode_dss_signature

ROOT = pathlib.Path(__file__).resolve().parent.parent / "custom_components" / "bms_tablet"
spec = importlib.util.spec_from_file_location("webpush", ROOT / "webpush.py")
wp = importlib.util.module_from_spec(spec)
sys.modules["webpush"] = wp
spec.loader.exec_module(wp)

# Значения из RFC 8291, приложение A (пробелы из текста убраны)
AS_PRIVATE = "yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw"
UA_PUBLIC = "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4"
UA_PRIVATE = "q1dXpw3UpT5VOmu_cf_v6ih07Aems3njxI-JWgLcM94"
SALT = "DGv6ra1nlYgDCS1FRnbzlw"
AUTH = "BTBZMqHH6r4Tts7J_aSIgg"
PLAINTEXT = "When I grow up, I want to be a watermelon"
HEADER = ("DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIg"
          "Dll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8")
CIPHER = "8pfeW0KbunFT06SuDKoJH9Ql87S1QUrdirN6GcG7sFz1y1sqLgVi1VhjVkHsUoEsbI_0LpXMuGvnzQ"


def test_rfc8291_vector():
    as_key = wp._private(AS_PRIVATE)
    out = wp.encrypt(PLAINTEXT.encode(), UA_PUBLIC, AUTH, salt=wp.b64d(SALT), as_private=as_key)
    assert out[:86] == wp.b64d(HEADER), "заголовок не совпал с примером из RFC 8291"
    assert out[86:] == wp.b64d(CIPHER), "шифртекст не совпал с примером из RFC 8291"


def test_roundtrip_with_random_keys():
    ua = ec.generate_private_key(ec.SECP256R1())
    ua_pub = wp.b64u(wp._point(ua.public_key()))
    auth = wp.b64u(b"0123456789abcdef")
    data = wp.encrypt("Звонок".encode(), ua_pub, auth)
    # расшифровываем как браузер
    salt, as_raw, ct = data[:16], data[21:86], data[86:]
    from cryptography.hazmat.primitives.ciphers.aead import AESGCM
    shared = ua.exchange(ec.ECDH(), ec.EllipticCurvePublicKey.from_encoded_point(ec.SECP256R1(), as_raw))
    ikm = wp._hkdf(32, wp.b64d(auth), b"WebPush: info\x00" + wp._point(ua.public_key()) + as_raw, shared)
    cek = wp._hkdf(16, salt, b"Content-Encoding: aes128gcm\x00", ikm)
    nonce = wp._hkdf(12, salt, b"Content-Encoding: nonce\x00", ikm)
    assert AESGCM(cek).decrypt(nonce, ct, None) == "Звонок".encode() + b"\x02"


def test_vapid_signature_verifies():
    private = wp.generate_vapid_private()
    header = wp.vapid_authorization("https://fcm.googleapis.com/fcm/send/abc", private, "mailto:a@b.co", now=1_000_000)
    token, key = header[len("vapid t="):].split(", k=")
    head, claims, sig = token.split(".")
    assert key == wp.vapid_public(private)
    assert json.loads(wp.b64d(claims)) == {"aud": "https://fcm.googleapis.com", "exp": 1_043_200, "sub": "mailto:a@b.co"}
    raw = wp.b64d(sig)
    assert len(raw) == 64
    pub = ec.EllipticCurvePublicKey.from_encoded_point(ec.SECP256R1(), wp.b64d(key))
    pub.verify(encode_dss_signature(int.from_bytes(raw[:32], "big"), int.from_bytes(raw[32:], "big")),
               f"{head}.{claims}".encode(), ec.ECDSA(hashes.SHA256()))  # бросит исключение, если подпись неверна


def test_subscription_validation():
    good = {"endpoint": "https://fcm.googleapis.com/fcm/send/xyz", "keys": {"p256dh": UA_PUBLIC, "auth": AUTH}}
    assert wp.valid_subscription(good)["endpoint"] == good["endpoint"]
    for endpoint in ("http://fcm.googleapis.com/x", "https://192.168.0.111/x", "https://localhost/x",
                     "https://evil.example.com/x", "https://fcm.googleapis.com.evil.com/x",
                     "https://fcm.googleapis.com:8443/x", "https://user:pw@fcm.googleapis.com/x",
                     "https://web.push.apple.com/ok"):
        sub = dict(good, endpoint=endpoint)
        assert (wp.valid_subscription(sub) is not None) == (endpoint == "https://web.push.apple.com/ok"), endpoint
    assert wp.valid_subscription({"endpoint": good["endpoint"], "keys": {"p256dh": "AAAA", "auth": AUTH}}) is None
    assert wp.valid_subscription({"endpoint": good["endpoint"], "keys": {"p256dh": UA_PUBLIC, "auth": "AAAA"}}) is None
    assert wp.valid_subscription("x") is None and wp.valid_subscription({}) is None


def test_request_shape():
    sub = wp.valid_subscription({"endpoint": "https://updates.push.services.mozilla.com/wpush/v2/x", "keys": {"p256dh": UA_PUBLIC, "auth": AUTH}})
    url, headers, body = wp.build_request(sub, {"type": "call"}, wp.generate_vapid_private(), "mailto:a@b.co", ttl=45)
    assert url == sub["endpoint"] and headers["TTL"] == "45" and headers["Content-Encoding"] == "aes128gcm"
    assert headers["Authorization"].startswith("vapid t=") and len(body) > 86


if __name__ == "__main__":
    for name, fn in list(globals().items()):
        if name.startswith("test_"):
            fn()
            print("ok", name)
