"""Guarda o segredo das duas etapas (a "semente" dos códigos de 6 dígitos) embaralhado no banco.

Quem copiar o banco vê só um texto embaralhado e não consegue gerar os códigos. A chave para
desembaralhar vem de DATA_KEY no .env (ou, se ela não existir, da SECRET_KEY) e fica fora do banco.
Atenção no deploy: o servidor precisa da MESMA chave usada no PC para ler os segredos que vieram de lá
(senão, entre com um código de reserva e ligue as duas etapas de novo)."""
import base64
import hashlib

from cryptography.fernet import Fernet, InvalidToken
from sqlalchemy import select
from sqlalchemy.orm import Session

from .config import settings

TAG = "f1:"


def _box() -> Fernet:
    raw = hashlib.sha256(("engram-tfa:" + (settings.data_key or settings.secret_key)).encode()).digest()
    return Fernet(base64.urlsafe_b64encode(raw))


def seal(plain: str) -> str:
    return TAG + _box().encrypt(plain.encode()).decode() if plain else ""


def open_(stored: str) -> str:
    """Devolve o segredo de verdade. Texto sem a marca é de antes da criptografia e vale como está."""
    if not stored or not stored.startswith(TAG):
        return stored or ""
    try:
        return _box().decrypt(stored[len(TAG):].encode()).decode()
    except InvalidToken:
        return ""  # chave diferente: o código do app não confere, mas o código de reserva ainda entra


def seal_old(db: Session) -> int:
    """Na partida do servidor: embaralha os segredos que ainda estão em texto puro."""
    from .models import User
    n = 0
    for u in db.scalars(select(User).where(User.tfa_secret != "", ~User.tfa_secret.startswith(TAG))):
        u.tfa_secret = seal(u.tfa_secret)
        n += 1
    if n:
        try:
            db.commit()
        except Exception:  # se der errado, o servidor liga mesmo assim e tenta de novo na próxima partida
            db.rollback()
            import logging
            logging.getLogger(__name__).exception("Não deu para embaralhar os segredos das duas etapas agora.")
            return 0
    return n
