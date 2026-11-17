"""Limite de tentativas erradas (senha e código das duas etapas).

Funciona como o cadeado de um celular: depois de muitas tentativas erradas seguidas, ele trava
por um tempo, e quem está tentando adivinhar a senha não consegue continuar chutando.

Fica na memória do servidor (some quando ele reinicia), o que basta para um servidor só."""
import math
import threading
import time

from fastapi import HTTPException

WINDOW = 15 * 60  # as tentativas erradas contam dentro de 15 minutos
LOCK = 15 * 60  # e, ao passar do limite, trava por 15 minutos
LIMITS = {"login": 5, "ip": 20, "tfa": 5, "forgot": 3, "fip": 10, "cmail": 3}

_lock = threading.Lock()
_fails: dict[str, list[float]] = {}
_until: dict[str, float] = {}


def _kind(key: str) -> str:
    return key.split(":", 1)[0]


def _raise(seconds: float) -> None:
    mins = max(1, math.ceil(seconds / 60))
    raise HTTPException(429, {
        "code": "muitas_tentativas",
        "message": f"Muitas tentativas erradas. Por segurança, espere {mins} min e tente de novo.",
        "retry": int(seconds),
    })


def check(*keys: str) -> None:
    """Dá 429 se alguma das chaves está travada."""
    now = time.monotonic()
    with _lock:
        left = max((_until.get(k, 0) - now for k in keys), default=0)
    if left > 0:
        _raise(left)


def fail(*keys: str) -> None:
    """Conta uma tentativa errada; se passou do limite, trava e já responde 429."""
    now = time.monotonic()
    locked = 0.0
    with _lock:
        for k in keys:
            arr = [t for t in _fails.get(k, []) if now - t < WINDOW]
            arr.append(now)
            _fails[k] = arr
            if len(arr) >= LIMITS.get(_kind(k), 5):
                _until[k] = now + LOCK
                _fails[k] = []
                locked = LOCK
    if locked:
        _raise(locked)


def ok(*keys: str) -> None:
    """Acertou: zera a contagem dessas chaves."""
    with _lock:
        for k in keys:
            _fails.pop(k, None)
            _until.pop(k, None)


def reset_all() -> None:
    """Só para os testes."""
    with _lock:
        _fails.clear()
        _until.clear()
