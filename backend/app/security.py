import re
import secrets
from datetime import datetime, timedelta, timezone

import bcrypt
from fastapi import Depends, HTTPException, Request, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
import jwt
from jwt import PyJWTError as JWTError
from sqlalchemy.orm import Session

from . import app_config
from .config import settings
from .db import get_db
from .models import User, UserSession

_bearer = HTTPBearer(auto_error=False)
ALGO = "HS256"
GRACE_DAYS = 30


def hash_password(password: str) -> str:
    return bcrypt.hashpw(password.encode()[:72], bcrypt.gensalt()).decode()


def verify_password(password: str, hashed: str) -> bool:
    try:
        return bcrypt.checkpw(password.encode()[:72], hashed.encode())
    except ValueError:
        return False


_DUMMY = hash_password("senha-falsa-para-igualar-o-tempo")


def burn_time(password: str) -> None:
    """Login com conta que não existe gasta o mesmo tempo que um com senha errada."""
    verify_password(password, _DUMMY)


def create_token(user_id: int, sid: str) -> str:
    exp = datetime.now(timezone.utc) + timedelta(minutes=settings.access_token_minutes)
    return jwt.encode({"sub": str(user_id), "sid": sid, "exp": exp}, settings.secret_key, algorithm=ALGO)


def create_ticket(user_id: int) -> str:
    """Passe curto entre a senha certa e o código das duas etapas."""
    exp = datetime.now(timezone.utc) + timedelta(minutes=5)
    return jwt.encode({"sub": str(user_id), "t": "2fa", "exp": exp}, settings.secret_key, algorithm=ALGO)


def read_ticket(ticket: str) -> int | None:
    try:
        d = jwt.decode(ticket, settings.secret_key, algorithms=[ALGO])
        return int(d["sub"]) if d.get("t") == "2fa" else None
    except (JWTError, KeyError, ValueError):
        return None


def parse_ua(ua: str) -> tuple[str, str, str]:
    """(aparelho, navegador, tipo) a partir do User-Agent, sem biblioteca."""
    ua = ua or ""
    if re.search(r"iPhone|iPad|iPod", ua):
        dev, kind = ("iPad" if "iPad" in ua else "iPhone"), "phone"
    elif "Android" in ua:
        dev, kind = "Android", "phone"
    elif "Windows" in ua:
        dev, kind = "Windows", "desktop"
    elif "Mac OS X" in ua or "Macintosh" in ua:
        dev, kind = "Mac", "desktop"
    elif "CrOS" in ua:
        dev, kind = "Chromebook", "desktop"
    elif "Linux" in ua:
        dev, kind = "Linux", "desktop"
    else:
        dev, kind = "Aparelho", "desktop"
    if re.search(r"Edg/|EdgA/|EdgiOS/", ua):
        br = "Edge"
    elif re.search(r"OPR/|Opera", ua):
        br = "Opera"
    elif re.search(r"Firefox/|FxiOS/", ua):
        br = "Firefox"
    elif re.search(r"Chrome/|CriOS/", ua):
        br = "Chrome"
    elif "Safari/" in ua:
        br = "Safari"
    else:
        br = "Navegador"
    return dev, br, kind


def open_session(db: Session, user: User, request: Request) -> str:
    dev, br, kind = parse_ua(request.headers.get("user-agent", ""))
    s = UserSession(id=secrets.token_hex(16), user_id=user.id, device=dev, browser=br, kind=kind)
    db.add(s)
    db.commit()
    return create_token(user.id, s.id)


def token_sid(cred: HTTPAuthorizationCredentials | None) -> str | None:
    try:
        return jwt.decode(cred.credentials, settings.secret_key, algorithms=[ALGO]).get("sid")
    except (JWTError, AttributeError):
        return None


def _auth(cred: HTTPAuthorizationCredentials | None, db: Session, allow_deleted: bool) -> User:
    err = HTTPException(status.HTTP_401_UNAUTHORIZED, "Sessão inválida. Entre de novo.")
    if cred is None:
        raise err
    try:
        d = jwt.decode(cred.credentials, settings.secret_key, algorithms=[ALGO])
        uid, sid = int(d["sub"]), d["sid"]
    except (JWTError, KeyError, ValueError):
        raise err
    user = db.get(User, uid)
    sess = db.get(UserSession, sid)
    if user is None or sess is None or sess.user_id != uid or sess.revoked_at is not None:
        raise err
    now = datetime.now(timezone.utc)
    seen = sess.last_seen if sess.last_seen.tzinfo else sess.last_seen.replace(tzinfo=timezone.utc)
    if now - seen > timedelta(seconds=60):
        sess.last_seen = now
        db.commit()
    if user.deleted_at is not None and not allow_deleted:
        raise HTTPException(403, {"code": "conta_em_exclusao", "message": "Sua conta está em exclusão. Restaure para voltar a usar."})
    app_config.apply(db, user.id)
    return user


def current_user(cred: HTTPAuthorizationCredentials | None = Depends(_bearer), db: Session = Depends(get_db)) -> User:
    return _auth(cred, db, False)


def current_user_any(cred: HTTPAuthorizationCredentials | None = Depends(_bearer), db: Session = Depends(get_db)) -> User:
    """Também aceita a conta que está em exclusão (para restaurar ou sair)."""
    return _auth(cred, db, True)


def current_sid(cred: HTTPAuthorizationCredentials | None = Depends(_bearer)) -> str | None:
    return token_sid(cred)
