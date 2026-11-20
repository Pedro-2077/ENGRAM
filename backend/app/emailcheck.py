"""Confirmar o e-mail da conta.

Ao criar a conta, a pessoa já entra e usa o app, mas o e-mail fica "não confirmado" até ela clicar no
link que chegou nele. Enquanto isso, o app não manda "Esqueci a senha" para esse e-mail (pode não ser
dela), não deixa ligar as duas etapas e não deixa entrar em Turmas.

Contas criadas antes desta função não têm linha aqui e contam como confirmadas."""
from datetime import datetime, timedelta, timezone

from fastapi import Depends, HTTPException
import jwt
from jwt import PyJWTError as JWTError
from sqlalchemy import DateTime, ForeignKey, String
from sqlalchemy.orm import Mapped, Session, mapped_column

from .config import settings
from .db import Base, get_db
from .models import User
from .security import ALGO, current_user

LINK_DAYS = 7
NEED = "Confirme seu e-mail para usar isso. Enviamos um link para a sua caixa de entrada."
BAD = "Esse link não vale mais. Entre na sua conta e peça outro."


class EmailCheck(Base):
    __tablename__ = "email_checks"
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    email: Mapped[str] = mapped_column(String(255))  # o e-mail que precisa ser confirmado
    sent_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    confirmed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


def is_ok(db: Session, u: User) -> bool:
    row = db.get(EmailCheck, u.id)
    return row is None or (row.confirmed_at is not None and row.email == u.email)


def start(db: Session, u: User) -> None:
    """Conta nova: e-mail ainda não confirmado (substitui qualquer linha velha do mesmo id)."""
    row = db.get(EmailCheck, u.id)
    if row is None:
        db.add(EmailCheck(user_id=u.id, email=u.email, sent_at=datetime.now(timezone.utc)))
    else:
        row.email, row.confirmed_at, row.sent_at = u.email, None, datetime.now(timezone.utc)


def token(u: User) -> str:
    exp = datetime.now(timezone.utc) + timedelta(days=LINK_DAYS)
    return jwt.encode({"sub": str(u.id), "t": "emc", "e": u.email, "exp": exp}, settings.secret_key, algorithm=ALGO)


def confirm(db: Session, t: str) -> User:
    try:
        d = jwt.decode(t, settings.secret_key, algorithms=[ALGO])
        u = db.get(User, int(d["sub"])) if d.get("t") == "emc" else None
    except (JWTError, KeyError, ValueError):
        u = None
    if not u or u.deleted_at or d.get("e") != u.email:
        raise HTTPException(410, BAD)
    row = db.get(EmailCheck, u.id)
    if row is not None and row.confirmed_at is None:
        row.confirmed_at = datetime.now(timezone.utc)
        db.commit()
    return u


def require_ok(user: User = Depends(current_user), db: Session = Depends(get_db)) -> None:
    if not is_ok(db, user):
        raise HTTPException(403, {"code": "email_nao_confirmado", "message": NEED})
