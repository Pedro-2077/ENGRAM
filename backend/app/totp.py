"""Código de 6 dígitos que muda a cada 30 s (TOTP, RFC 6238), sem biblioteca externa."""
import base64
import hashlib
import hmac
import secrets
import struct
import time
from urllib.parse import quote


def new_secret() -> str:
    return base64.b32encode(secrets.token_bytes(10)).decode().rstrip("=")  # 16 letras


def _code(secret: str, counter: int) -> str:
    key = base64.b32decode(secret + "=" * (-len(secret) % 8))
    h = hmac.new(key, struct.pack(">Q", counter), hashlib.sha1).digest()
    o = h[-1] & 15
    return f"{(struct.unpack('>I', h[o:o + 4])[0] & 0x7FFFFFFF) % 1_000_000:06d}"


def verify(secret: str, code: str, now: float | None = None) -> bool:
    code = "".join(ch for ch in (code or "") if ch.isdigit())
    if len(code) != 6 or not secret:
        return False
    c = int((now if now is not None else time.time()) // 30)
    return any(hmac.compare_digest(_code(secret, c + d), code) for d in (-1, 0, 1))


def uri(secret: str, account: str) -> str:
    return f"otpauth://totp/Engram:{quote(account)}?secret={secret}&issuer=Engram&algorithm=SHA1&digits=6&period=30"


def new_backup_codes(n: int = 8) -> list[str]:
    alpha = "23456789ABCDEFGHJKMNPQRSTUVWXYZ"
    return ["".join(secrets.choice(alpha) for _ in range(4)) + "-" + "".join(secrets.choice(alpha) for _ in range(4)) for _ in range(n)]


def hash_backup(code: str) -> str:
    return hashlib.sha256(code.replace("-", "").upper().encode()).hexdigest()
