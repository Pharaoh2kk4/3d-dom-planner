"""Web Push (RFC 8030, 8291, 8292) на одной библиотеке cryptography, которая уже есть в Home Assistant.

Модуль не знает про Home Assistant: только шифрование сообщения, подпись VAPID и проверка адреса
подписки. Отправку по сети делает intercom_push.py.
"""
from __future__ import annotations

import base64
import json
import os
import time
from urllib.parse import urlsplit

from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.hazmat.primitives.asymmetric.utils import decode_dss_signature
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.hazmat.primitives.kdf.hkdf import HKDF
from cryptography.hazmat.primitives.serialization import Encoding, PublicFormat

# Подписку присылает клиент, а сервер потом отправляет на её адрес запрос. Чтобы так нельзя было
# достучаться до внутренней сети, принимаем только известные службы push.
PUSH_HOST_SUFFIXES = (
    "fcm.googleapis.com",
    "android.googleapis.com",
    "push.services.mozilla.com",
    "push.apple.com",
    "notify.windows.com",
)
MAX_PAYLOAD = 3900  # запись 4096 байт минус заголовок и служебные байты


def b64u(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode()


def b64d(text: str) -> bytes:
    return base64.urlsafe_b64decode(text + "=" * (-len(text) % 4))


def _hkdf(length: int, salt: bytes, info: bytes, ikm: bytes) -> bytes:
    return HKDF(algorithm=hashes.SHA256(), length=length, salt=salt, info=info).derive(ikm)


def _point(public_key: ec.EllipticCurvePublicKey) -> bytes:
    return public_key.public_bytes(Encoding.X962, PublicFormat.UncompressedPoint)


def generate_vapid_private() -> str:
    """Закрытый ключ VAPID: 32 байта в base64url."""
    key = ec.generate_private_key(ec.SECP256R1())
    return b64u(key.private_numbers().private_value.to_bytes(32, "big"))


def _private(raw: str) -> ec.EllipticCurvePrivateKey:
    return ec.derive_private_key(int.from_bytes(b64d(raw), "big"), ec.SECP256R1())


def vapid_public(private_raw: str) -> str:
    """Открытый ключ VAPID (его получает браузер при подписке)."""
    return b64u(_point(_private(private_raw).public_key()))


def encrypt(payload: bytes, ua_public: str, auth: str, *, salt: bytes | None = None,
            as_private: ec.EllipticCurvePrivateKey | None = None) -> bytes:
    """Шифрование сообщения для браузера по RFC 8291 (aes128gcm), одна запись."""
    if len(payload) > MAX_PAYLOAD:
        raise ValueError("Сообщение слишком большое")
    ua_raw, auth_raw = b64d(ua_public), b64d(auth)
    ua_key = ec.EllipticCurvePublicKey.from_encoded_point(ec.SECP256R1(), ua_raw)
    as_key = as_private or ec.generate_private_key(ec.SECP256R1())
    as_raw = _point(as_key.public_key())
    salt = salt or os.urandom(16)
    ikm = _hkdf(32, auth_raw, b"WebPush: info\x00" + ua_raw + as_raw, as_key.exchange(ec.ECDH(), ua_key))
    cek = _hkdf(16, salt, b"Content-Encoding: aes128gcm\x00", ikm)
    nonce = _hkdf(12, salt, b"Content-Encoding: nonce\x00", ikm)
    body = AESGCM(cek).encrypt(nonce, payload + b"\x02", None)
    return salt + (4096).to_bytes(4, "big") + bytes([len(as_raw)]) + as_raw + body


def vapid_authorization(endpoint: str, private_raw: str, subject: str, now: float | None = None) -> str:
    """Заголовок Authorization по RFC 8292: так служба push узнаёт, что запрос от нашего сервера."""
    parts = urlsplit(endpoint)
    claims = {"aud": f"{parts.scheme}://{parts.netloc}", "exp": int(now or time.time()) + 12 * 3600, "sub": subject}
    head = b64u(json.dumps({"typ": "JWT", "alg": "ES256"}, separators=(",", ":")).encode())
    body = b64u(json.dumps(claims, separators=(",", ":")).encode())
    key = _private(private_raw)
    r, s = decode_dss_signature(key.sign(f"{head}.{body}".encode(), ec.ECDSA(hashes.SHA256())))
    signature = b64u(r.to_bytes(32, "big") + s.to_bytes(32, "big"))
    return f"vapid t={head}.{body}.{signature}, k={b64u(_point(key.public_key()))}"


def valid_subscription(sub: object) -> dict | None:
    """Разбор подписки браузера. Возвращает {endpoint, p256dh, auth} или None, если подписка негодная."""
    if not isinstance(sub, dict):
        return None
    endpoint, keys = sub.get("endpoint"), sub.get("keys")
    if not isinstance(endpoint, str) or not isinstance(keys, dict) or len(endpoint) > 1000:
        return None
    p256dh, auth = keys.get("p256dh"), keys.get("auth")
    if not isinstance(p256dh, str) or not isinstance(auth, str) or len(p256dh) > 200 or len(auth) > 100:
        return None
    parts = urlsplit(endpoint)
    host = (parts.hostname or "").lower()
    if parts.scheme != "https" or parts.port not in (None, 443) or parts.username or parts.password:
        return None
    if not any(host == s or host.endswith("." + s) for s in PUSH_HOST_SUFFIXES):
        return None
    try:
        ec.EllipticCurvePublicKey.from_encoded_point(ec.SECP256R1(), b64d(p256dh))
        if len(b64d(auth)) != 16:
            return None
    except (ValueError, TypeError):
        return None
    return {"endpoint": endpoint, "p256dh": p256dh, "auth": auth}


def build_request(sub: dict, message: dict, private_raw: str, subject: str, *, ttl: int = 45,
                  urgency: str = "high") -> tuple[str, dict[str, str], bytes]:
    """Всё для отправки: адрес, заголовки и зашифрованное тело."""
    body = encrypt(json.dumps(message, separators=(",", ":"), ensure_ascii=False).encode(), sub["p256dh"], sub["auth"])
    headers = {
        "Authorization": vapid_authorization(sub["endpoint"], private_raw, subject),
        "Content-Encoding": "aes128gcm",
        "Content-Type": "application/octet-stream",
        "TTL": str(ttl),
        "Urgency": urgency,
    }
    return sub["endpoint"], headers, body
