"""Conta: cadastro, entrada (e-mail ou @usuário), perfil, amigos e segurança."""
import hashlib
import json
import re
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Request
import jwt
from jwt import PyJWTError as JWTError
from pydantic import BaseModel, Field
from sqlalchemy import delete, or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from . import emailcheck, mailer, profiles, pwrule, ratelimit, secretbox, totp
from .db import get_db
from .models import Friendship, User, UserSession, UserSetting
from .config import settings
from .security import (ALGO, GRACE_DAYS, burn_time, create_ticket, current_sid, current_user, current_user_any,
                       hash_password, open_session, read_ticket, verify_password)

router = APIRouter(prefix="/api")
EMAIL_RE = r"^[^@\s]+@[^@\s]+\.[^@\s]+$"
NEUTRAL = "Confira os dados e tente de novo."
BAD_LOGIN = "E-mail, @usuário ou senha incorretos."


def _aware(d: datetime | None) -> datetime | None:
    return None if d is None else (d if d.tzinfo else d.replace(tzinfo=timezone.utc))


def me_out(db: Session, u: User) -> dict:
    dele = None
    if u.deleted_at is not None:
        at = _aware(u.deleted_at)
        dele = {"at": at.isoformat(), "purge_at": (at + timedelta(days=GRACE_DAYS)).isoformat()}
    return {"id": u.id, "email": u.email, "name": u.display_name or u.username, "username": u.username,
            "avatar": profiles.avatar_of(u), "friend_code": u.friend_code, "created_at": _aware(u.created_at).isoformat(),
            "stats": profiles.stats(db, u.id), "tfa": u.tfa_state == "on", "email_ok": emailcheck.is_ok(db, u),
            "pw_changed_at": _aware(u.pw_changed_at).isoformat() if u.pw_changed_at else None, "deletion": dele}


def purge_expired(db: Session) -> int:
    """Contas em exclusão há mais de 30 dias são apagadas de vez (com tudo que é delas)."""
    limit = datetime.now(timezone.utc) - timedelta(days=GRACE_DAYS)
    n = 0
    from .media import drop_user
    for u in db.query(User).filter(User.deleted_at.isnot(None), User.deleted_at < limit).all():
        drop_user(db, u.id)
        db.delete(u)
        n += 1
    if n:
        db.commit()
    return n


# ---------- cadastro e entrada ----------
class RegisterIn(BaseModel):
    name: str = Field(min_length=1, max_length=60)
    username: str = Field(min_length=3, max_length=20)
    email: str = Field(min_length=5, max_length=255, pattern=EMAIL_RE)
    password: str = Field(min_length=1, max_length=128)


class LoginIn(BaseModel):
    login: str = Field(min_length=1, max_length=255)
    password: str = Field(min_length=1, max_length=128)


class Login2In(BaseModel):
    ticket: str
    code: str = Field(min_length=4, max_length=12)


def _session_out(db: Session, u: User, request: Request) -> dict:
    return {"token": open_session(db, u, request), "email": u.email, "user": me_out(db, u)}


@router.get("/auth/username")
def username_check(u: str = "", db: Session = Depends(get_db)):
    st = profiles.username_state(db, u)
    return {"state": st, "suggestions": profiles.suggestions(db, u.strip().lower()) if st == "taken" else []}


@router.post("/auth/register")
def register(body: RegisterIn, request: Request, tasks: BackgroundTasks, db: Session = Depends(get_db)):
    un, email, name = body.username.strip().lower(), body.email.strip().lower(), body.name.strip()
    if not name or profiles.username_state(db, un) != "free" or db.scalar(select(User.id).where(User.email == email)):
        raise HTTPException(409, NEUTRAL)  # não diz se foi o e-mail ou o @ (não revela quem já tem conta)
    bad = pwrule.problem(body.password, [name, un, email])
    if bad:
        raise HTTPException(422, bad)
    user = User(email=email, password_hash=hash_password(body.password), username=un, display_name=name,
                friend_code=profiles.new_friend_code(db), pw_changed_at=datetime.now(timezone.utc))
    db.add(user)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(409, NEUTRAL)
    emailcheck.start(db, user)
    db.commit()
    if not emailcheck.is_ok(db, user):
        _send_confirm(user, request, tasks)
    return _session_out(db, user, request)


def _find(db: Session, ident: str) -> User | None:
    ident = ident.strip().lower()
    if ident.startswith("@"):
        return db.scalar(select(User).where(User.username == ident[1:]))
    if "@" in ident:
        return db.scalar(select(User).where(User.email == ident))
    return db.scalar(select(User).where(User.username == ident))



def _ip(request: Request) -> str:
    """IP de quem está usando o app. Atrás de proxy, a conexão vem do proxy, então o IP real está no
    X-Forwarded-For; cada proxy acrescenta um IP no fim, e só os últimos PROXY_HOPS são confiáveis
    (o começo da lista pode ter sido inventado por quem fez o pedido)."""
    hops = settings.proxy_hops
    if hops > 0:
        chain = [x.strip() for x in request.headers.get("x-forwarded-for", "").split(",") if x.strip()]
        if len(chain) >= hops:
            return chain[-hops]
    return request.client.host if request.client else "?"


@router.post("/auth/login")
def login(body: LoginIn, request: Request, db: Session = Depends(get_db)):
    purge_expired(db)
    keys = ("login:" + body.login.strip().lower().lstrip("@"), "ip:" + _ip(request))
    ratelimit.check(*keys)
    user = _find(db, body.login)
    if not user:
        burn_time(body.password)
        ratelimit.fail(*keys)
        raise HTTPException(401, BAD_LOGIN)
    if not verify_password(body.password, user.password_hash):
        ratelimit.fail(*keys)
        raise HTTPException(401, BAD_LOGIN)
    ratelimit.ok(keys[0])
    if user.tfa_state == "on":
        return {"need_2fa": True, "ticket": create_ticket(user.id)}
    return _session_out(db, user, request)


def _use_code(db: Session, u: User, code: str) -> bool:
    """Aceita o código do app ou um código de reserva (que vale uma vez)."""
    if totp.verify(secretbox.open_(u.tfa_secret), code):
        return True
    h = totp.hash_backup(code)
    left = json.loads(u.tfa_backup_json or "[]")
    if h in left:
        left.remove(h)
        u.tfa_backup_json = json.dumps(left)
        db.commit()
        return True
    return False


@router.post("/auth/login/2fa")
def login_2fa(body: Login2In, request: Request, db: Session = Depends(get_db)):
    uid = read_ticket(body.ticket)
    user = db.get(User, uid) if uid else None
    if user is None or user.tfa_state != "on":
        raise HTTPException(401, "O tempo para digitar o código acabou. Entre de novo.")
    key = "tfa:" + str(user.id)
    ratelimit.check(key)
    if not _use_code(db, user, body.code):
        ratelimit.fail(key)
        raise HTTPException(401, "Esse código não confere.")
    ratelimit.ok(key)
    return _session_out(db, user, request)


@router.post("/auth/logout")
def logout(db: Session = Depends(get_db), sid: str | None = Depends(current_sid), user: User = Depends(current_user_any)):
    s = db.get(UserSession, sid)
    if s is not None:
        s.revoked_at = datetime.now(timezone.utc)
        db.commit()
    return {"ok": True}


# ---------- perfil ----------
@router.get("/me")
def get_me(user: User = Depends(current_user_any), db: Session = Depends(get_db)):
    return me_out(db, user)


class ProfileIn(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=60)
    username: str | None = Field(default=None, min_length=3, max_length=20)


@router.patch("/me")
def patch_me(body: ProfileIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    if body.name is not None:
        if not body.name.strip():
            raise HTTPException(422, "Digite um nome.")
        user.display_name = body.name.strip()
    if body.username is not None:
        un = body.username.strip().lower()
        st = profiles.username_state(db, un, user.username)
        if st == "taken":
            raise HTTPException(409, f"@{un} já está em uso.")
        if st in ("short", "bad"):
            raise HTTPException(422, "Use 3 a 20 caracteres: letras minúsculas, números, _ ou .")
        user.username = un
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(409, "Esse @usuário acabou de ser usado por outra pessoa.")
    return me_out(db, user)


@router.get("/me/username")
def my_username_check(u: str = "", user: User = Depends(current_user), db: Session = Depends(get_db)):
    st = profiles.username_state(db, u, user.username)
    return {"state": st, "suggestions": profiles.suggestions(db, u.strip().lower()) if st == "taken" else []}


class AvatarIn(BaseModel):
    f: int
    h: int
    g: int
    m: int
    b: int


@router.put("/me/avatar")
def put_avatar(body: AvatarIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    a = body.model_dump()
    if not profiles.valid_avatar(a):
        raise HTTPException(422, "Personagem inválido.")
    user.avatar_json = json.dumps(a)
    db.commit()
    return me_out(db, user)


# ---------- amigos ----------
def _norm_code(c: str) -> str:
    c = re.sub(r"[^A-Za-z0-9]", "", c or "").upper()
    return "ENG-" + c[3:] if c.startswith("ENG") and len(c) > 3 else c


def _friend_ids(db: Session, uid: int) -> set[int]:
    return {f for (f,) in db.query(Friendship.friend_id).filter(Friendship.user_id == uid)}


@router.get("/friends")
def friends(user: User = Depends(current_user), db: Session = Depends(get_db)):
    ids = _friend_ids(db, user.id)
    rows = db.query(User).filter(User.id.in_(ids), User.deleted_at.is_(None)).all() if ids else []
    return [profiles.public(db, f) for f in sorted(rows, key=lambda x: (x.display_name or x.username).lower())]


@router.get("/friends/lookup")
def friend_lookup(code: str = "", user: User = Depends(current_user), db: Session = Depends(get_db)):
    code = _norm_code(code)
    other = db.scalar(select(User).where(User.friend_code == code)) if len(code) >= 6 else None
    if other is None or other.deleted_at is not None:
        return {"state": "bad"}
    if other.id == user.id:
        return {"state": "self"}
    return {"state": "dup" if other.id in _friend_ids(db, user.id) else "ok", "friend": profiles.public(db, other)}


class CodeIn(BaseModel):
    code: str


@router.post("/friends")
def add_friend(body: CodeIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    other = db.scalar(select(User).where(User.friend_code == _norm_code(body.code)))
    if other is None or other.deleted_at is not None:
        raise HTTPException(404, "Não achamos esse código.")
    if other.id == user.id:
        raise HTTPException(400, "Esse é o seu próprio código.")
    if other.id in _friend_ids(db, user.id):
        raise HTTPException(409, "Vocês já são amigos.")
    db.add(Friendship(user_id=user.id, friend_id=other.id))
    db.add(Friendship(user_id=other.id, friend_id=user.id))
    db.commit()
    return profiles.public(db, other)


@router.delete("/friends/{fid}")
def remove_friend(fid: int, user: User = Depends(current_user), db: Session = Depends(get_db)):
    db.execute(delete(Friendship).where(or_((Friendship.user_id == user.id) & (Friendship.friend_id == fid),
                                            (Friendship.user_id == fid) & (Friendship.friend_id == user.id))))
    db.commit()
    return {"ok": True}


# ---------- segurança ----------
@router.get("/security")
def security(user: User = Depends(current_user), db: Session = Depends(get_db)):
    left = len(json.loads(user.tfa_backup_json or "[]")) if user.tfa_state == "on" else 0
    n = db.query(UserSession).filter(UserSession.user_id == user.id, UserSession.revoked_at.is_(None)).count()
    return {"pw_changed_at": _aware(user.pw_changed_at).isoformat() if user.pw_changed_at else None,
            "tfa": user.tfa_state == "on", "backup_left": left, "devices": n}


class PwIn(BaseModel):
    current: str = Field(max_length=128)
    new: str = Field(max_length=128)
    sign_out_others: bool = True


@router.post("/security/password")
def change_password(body: PwIn, sid: str | None = Depends(current_sid), user: User = Depends(current_user), db: Session = Depends(get_db)):
    if not verify_password(body.current, user.password_hash):
        raise HTTPException(403, "Essa não é a sua senha atual.")
    bad = pwrule.problem(body.new, [user.display_name, user.username, user.email])
    if bad:
        raise HTTPException(422, bad)
    if body.new == body.current:
        raise HTTPException(422, "A senha nova precisa ser diferente da atual.")
    user.password_hash = hash_password(body.new)
    user.pw_changed_at = datetime.now(timezone.utc)
    if body.sign_out_others:
        _revoke(db, user.id, except_sid=sid)
    db.commit()
    return {"ok": True, "signed_out_others": body.sign_out_others}


# ---------- esqueci a senha ----------
RESET_MIN = 30
RESET_BAD = "Esse link não vale mais. Ele vence em 30 minutos e só funciona uma vez. Peça outro."


class ForgotIn(BaseModel):
    email: str = Field(min_length=3, max_length=255)


class ResetIn(BaseModel):
    t: str = Field(max_length=2000)
    password: str = Field(min_length=1, max_length=128)


def _pw_mark(u: User) -> str:
    """Muda junto com a senha: depois de trocada, o link antigo para de valer (por isso ele só funciona uma vez)."""
    return hashlib.sha256((u.password_hash or "").encode()).hexdigest()[:16]


def _reset_user(db: Session, t: str) -> User:
    try:
        d = jwt.decode(t, settings.secret_key, algorithms=[ALGO])
        u = db.get(User, int(d["sub"])) if d.get("t") == "pwr" else None
    except (JWTError, KeyError, ValueError):
        u = None
    if not u or u.deleted_at or d.get("h") != _pw_mark(u):
        raise HTTPException(410, RESET_BAD)
    return u


def app_base(request: Request) -> str:
    return (settings.app_url or str(request.base_url)).rstrip("/")


@router.post("/auth/forgot")
def forgot(body: ForgotIn, request: Request, tasks: BackgroundTasks, db: Session = Depends(get_db)):
    """Responde igual existindo ou não a conta (assim ninguém descobre quais e-mails têm conta aqui)."""
    email = body.email.strip().lower()
    if not re.match(EMAIL_RE, email):
        raise HTTPException(422, "Digite um e-mail válido.")
    keys = ("forgot:" + email, "fip:" + _ip(request))
    ratelimit.check(*keys)
    u = db.scalar(select(User).where(User.email == email))
    if u and not u.deleted_at and emailcheck.is_ok(db, u):  # e-mail não confirmado pode não ser da pessoa
        tok = jwt.encode({"sub": str(u.id), "t": "pwr", "h": _pw_mark(u), "exp": datetime.now(timezone.utc) + timedelta(minutes=RESET_MIN)},
                         settings.secret_key, algorithm=ALGO)
        from .security import parse_ua
        dev, br, _ = parse_ua(request.headers.get("user-agent", ""))
        subject, html = mailer.reset_email(u.display_name or u.username, u.username, app_base(request) + "/?senha=" + tok,
                                           RESET_MIN, f"um aparelho {dev} ({br})")
        tasks.add_task(mailer.send, u.email, subject, html)  # depois da resposta: o tempo não entrega se a conta existe
    try:
        ratelimit.fail(*keys)  # cada pedido conta: 3 por e-mail em 15 min
    except HTTPException:
        pass  # este pedido já foi; o próximo é que espera
    return {"ok": True}


@router.get("/auth/reset")
def reset_check(t: str = "", db: Session = Depends(get_db)):
    u = _reset_user(db, t)
    return {"username": u.username, "name": u.display_name or ""}


@router.post("/auth/reset")
def reset_password(body: ResetIn, db: Session = Depends(get_db)):
    u = _reset_user(db, body.t)
    bad = pwrule.problem(body.password, [u.display_name, u.username, u.email])
    if bad:
        raise HTTPException(422, bad)
    u.password_hash = hash_password(body.password)
    u.pw_changed_at = datetime.now(timezone.utc)
    _revoke(db, u.id)  # sai de todos os aparelhos; as duas etapas continuam valendo no próximo entrar
    db.commit()
    ratelimit.ok("login:" + u.username, "login:" + u.email)
    return {"ok": True, "username": u.username}


# ---------- confirmar o e-mail ----------
def _send_confirm(u: User, request: Request, tasks: BackgroundTasks) -> None:
    from .security import parse_ua
    dev, br, _ = parse_ua(request.headers.get("user-agent", ""))
    subject, html = mailer.confirm_email(u.display_name or u.username, u.username, app_base(request) + "/?confirmar=" + emailcheck.token(u),
                                         emailcheck.LINK_DAYS, f"um aparelho {dev} ({br})")
    tasks.add_task(mailer.send, u.email, subject, html)


@router.post("/auth/email/resend")
def email_resend(request: Request, tasks: BackgroundTasks, user: User = Depends(current_user), db: Session = Depends(get_db)):
    if emailcheck.is_ok(db, user):
        return {"ok": True, "already": True}
    key = "cmail:" + str(user.id)
    ratelimit.check(key)
    emailcheck.start(db, user)
    db.commit()
    _send_confirm(user, request, tasks)
    try:
        ratelimit.fail(key)  # 3 reenvios a cada 15 min
    except HTTPException:
        pass
    return {"ok": True, "already": False}


class ConfirmIn(BaseModel):
    t: str = Field(max_length=2000)


@router.post("/auth/email/confirm")
def email_confirm(body: ConfirmIn, db: Session = Depends(get_db)):
    """Sem login: o link pode ser aberto em outro aparelho (ex.: no celular, pelo app de e-mail)."""
    u = emailcheck.confirm(db, body.t)
    return {"ok": True, "username": u.username}


def _revoke(db: Session, uid: int, except_sid: str | None = None, only: str | None = None) -> int:
    q = db.query(UserSession).filter(UserSession.user_id == uid, UserSession.revoked_at.is_(None))
    if only:
        q = q.filter(UserSession.id == only)
    n = 0
    for s in q.all():
        if s.id != except_sid:
            s.revoked_at = datetime.now(timezone.utc)
            n += 1
    return n


class PwOnlyIn(BaseModel):
    password: str = Field(max_length=128)


@router.post("/security/2fa/start")
def tfa_start(body: PwOnlyIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    if not verify_password(body.password, user.password_hash):
        raise HTTPException(403, "Essa não é a sua senha.")
    if user.tfa_state == "on":
        raise HTTPException(409, "As duas etapas já estão ligadas.")
    if not emailcheck.is_ok(db, user):
        raise HTTPException(403, "Confirme seu e-mail antes de ligar as duas etapas.")
    secret = totp.new_secret()
    user.tfa_secret = secretbox.seal(secret)  # no banco fica embaralhado; a pessoa vê o de verdade uma vez, no QR code
    user.tfa_state = "pending"
    db.commit()
    return {"secret": secret, "uri": totp.uri(secret, user.email)}


class CodeOnlyIn(BaseModel):
    code: str = Field(max_length=12)


@router.post("/security/2fa/confirm")
def tfa_confirm(body: CodeOnlyIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    if user.tfa_state not in ("pending", "verified") or not totp.verify(secretbox.open_(user.tfa_secret), body.code):
        raise HTTPException(422, "Esse código não confere.")
    codes = totp.new_backup_codes()
    user.tfa_backup_json = json.dumps([totp.hash_backup(c) for c in codes])
    user.tfa_state = "verified"  # só liga de vez quando a pessoa confirma que guardou os códigos
    db.commit()
    return {"codes": codes}


@router.post("/security/2fa/finish")
def tfa_finish(user: User = Depends(current_user), db: Session = Depends(get_db)):
    if user.tfa_state != "verified":
        raise HTTPException(409, "Confirme o código do app primeiro.")
    user.tfa_state = "on"
    db.commit()
    return me_out(db, user)


@router.post("/security/2fa/regenerate")
def tfa_regen(user: User = Depends(current_user), db: Session = Depends(get_db)):
    if user.tfa_state != "on":
        raise HTTPException(409, "As duas etapas não estão ligadas.")
    codes = totp.new_backup_codes()
    user.tfa_backup_json = json.dumps([totp.hash_backup(c) for c in codes])
    db.commit()
    return {"codes": codes}


@router.post("/security/2fa/disable")
def tfa_disable(body: CodeOnlyIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    if user.tfa_state != "on":
        raise HTTPException(409, "As duas etapas não estão ligadas.")
    if not _use_code(db, user, body.code):
        raise HTTPException(422, "Esse código não confere.")
    user.tfa_state, user.tfa_secret, user.tfa_backup_json = "", "", "[]"
    db.commit()
    return me_out(db, user)


@router.post("/security/2fa/cancel")
def tfa_cancel(user: User = Depends(current_user), db: Session = Depends(get_db)):
    if user.tfa_state in ("pending", "verified"):
        user.tfa_state, user.tfa_secret, user.tfa_backup_json = "", "", "[]"
        db.commit()
    return {"ok": True}


@router.get("/security/devices")
def devices(sid: str | None = Depends(current_sid), user: User = Depends(current_user), db: Session = Depends(get_db)):
    rows = db.query(UserSession).filter(UserSession.user_id == user.id, UserSession.revoked_at.is_(None)).order_by(UserSession.last_seen.desc()).all()
    return [{"id": s.id, "device": s.device, "browser": s.browser, "kind": s.kind, "current": s.id == sid,
             "last_seen": _aware(s.last_seen).isoformat(), "created_at": _aware(s.created_at).isoformat()} for s in rows]


@router.delete("/security/devices/{sid_}")
def device_out(sid_: str, sid: str | None = Depends(current_sid), user: User = Depends(current_user), db: Session = Depends(get_db)):
    if sid_ == sid:
        raise HTTPException(400, "Para sair deste aparelho, use Sair.")
    if not _revoke(db, user.id, only=sid_):
        raise HTTPException(404, "Esse aparelho já saiu da conta.")
    db.commit()
    return {"ok": True}


@router.post("/security/devices/revoke-others")
def devices_out(sid: str | None = Depends(current_sid), user: User = Depends(current_user), db: Session = Depends(get_db)):
    n = _revoke(db, user.id, except_sid=sid)
    db.commit()
    return {"ok": True, "count": n}


class DeleteIn(BaseModel):
    username: str


@router.post("/security/delete")
def delete_account(body: DeleteIn, request: Request, sid: str | None = Depends(current_sid),
                   user: User = Depends(current_user), db: Session = Depends(get_db)):
    if body.username.strip().lower().lstrip("@") != user.username:
        raise HTTPException(422, "Digite o seu @usuário para confirmar.")
    user.deleted_at = datetime.now(timezone.utc)
    db.execute(delete(UserSetting).where(UserSetting.user_id == user.id, UserSetting.name.like("%\\_key", escape="\\")))  # chaves de IA saem agora
    db.commit()
    from .security import parse_ua
    dev, br, _ = parse_ua(request.headers.get("user-agent", ""))
    purge = _aware(user.deleted_at) + timedelta(days=GRACE_DAYS)
    subject, html = mailer.deletion_email(user.display_name or user.username, user.username, purge,
                                          app_base(request) + "/?restaurar=1", f"um aparelho {dev} ({br})")
    mailer.send(user.email, subject, html)
    return me_out(db, user)


@router.post("/security/restore")
def restore_account(user: User = Depends(current_user_any), db: Session = Depends(get_db)):
    user.deleted_at = None
    db.commit()
    return me_out(db, user)
