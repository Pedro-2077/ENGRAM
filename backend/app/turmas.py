"""Turmas (parte 1): grupo de estudo com dono, líderes e membros; convite por amigos ou @usuário exato,
código ao vivo (troca a cada 5 min), link fixo e pedidos de entrada que um líder aceita ou recusa."""
import json
import re
import secrets
import time
from collections import defaultdict, deque
from datetime import datetime, timedelta, timezone
from pathlib import Path

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session

from . import profiles
from .config import settings
from .db import get_db
from .models import Friendship, Turma, TurmaComment, TurmaItem, TurmaMember, TurmaPost, TurmaSubmission, TurmaTopic, User
from .security import current_user

router = APIRouter(prefix="/api/turmas")

KINDS = ("materia", "curso", "idioma", "outro")
CODE_SECONDS = 300
CODE_LEN = 6
MAX_MEMBERS = 200
MAX_OWNED = 20
MAX_INVITE_AT_ONCE = 50
LEAD = ("dono", "lider")
FILES = (Path(settings.media_dir) if settings.media_dir else Path(__file__).resolve().parents[1] / "media") / "turmas"  # arquivos dos materiais (fora do banco)


def _aware(d: datetime | None) -> datetime | None:
    return None if d is None else (d if d.tzinfo else d.replace(tzinfo=timezone.utc))


def _now() -> datetime:
    return datetime.now(timezone.utc)


# ---------- limite de tentativas (código errado / busca de pessoas) ----------
_hits: dict[tuple[str, int], deque] = defaultdict(deque)


def _limit(kind: str, uid: int, max_n: int, per_s: int, record: bool = True) -> None:
    q = _hits[(kind, uid)]
    t = time.monotonic()
    while q and t - q[0] > per_s:
        q.popleft()
    if len(q) >= max_n:
        raise HTTPException(429, "Muitas tentativas. Espere alguns minutos e tente de novo.")
    if record:
        q.append(t)


def _norm_code(c: str) -> str:
    return re.sub(r"[^A-Za-z0-9]", "", c or "").upper()


def _fmt_code(c: str) -> str:
    return c[:3] + "-" + c[3:]


# ---------- acesso ----------
def _member(db: Session, tid: int, uid: int) -> TurmaMember | None:
    return db.get(TurmaMember, (tid, uid))


def _turma(db: Session, tid: int, user: User, lead: bool = False, owner: bool = False) -> tuple[Turma, TurmaMember]:
    t = db.get(Turma, tid)
    m = _member(db, tid, user.id) if t else None
    if t is None or m is None:
        raise HTTPException(404, "Turma não encontrada.")
    if m.status == "convidado":
        raise HTTPException(403, "Você foi convidado: aceite o convite na lista de turmas.")
    if m.status != "ativo":
        raise HTTPException(403, "Você ainda não entrou: um líder precisa aceitar seu pedido.")
    if owner and m.role != "dono":
        raise HTTPException(403, "Só o dono da turma pode fazer isso.")
    if lead and m.role not in LEAD:
        raise HTTPException(403, "Só líderes podem fazer isso.")
    return t, m


def _count(db: Session, tid: int) -> int:
    return db.scalar(select(func.count()).select_from(TurmaMember).where(TurmaMember.turma_id == tid, TurmaMember.status == "ativo")) or 0


def _person(db: Session, u: User, m: TurmaMember | None, me_id: int) -> dict:
    p = profiles.public(db, u)
    return {"id": u.id, "name": p["name"], "username": u.username, "avatar": p["avatar"], "role": m.role if m else "membro",
            "label": m.label if m else "", "me": u.id == me_id}


def _owner_of(db: Session, tid: int) -> User | None:
    uid = db.scalar(select(TurmaMember.user_id).where(TurmaMember.turma_id == tid, TurmaMember.role == "dono"))
    return db.get(User, uid) if uid else None


def _last_post(db: Session, tid: int) -> str:
    """Última linha do cartão da turma: o aviso mais recente, "Nome: texto"."""
    row = db.execute(select(TurmaPost, User).join(User, User.id == TurmaPost.user_id).where(TurmaPost.turma_id == tid)
                     .order_by(TurmaPost.created_at.desc(), TurmaPost.id.desc()).limit(1)).first()
    if row is None:
        return ""
    p, u = row
    first = (u.display_name or u.username or "").split(" ")[0]
    return (first + ": " + " ".join(p.text.split()))[:140]


def _inviter(db: Session, m: TurmaMember) -> str:
    u = db.get(User, m.invited_by) if m.invited_by else None
    return (u.display_name or u.username) if u else "Um líder"


def _pending(db: Session, tid: int, uid: int) -> int:
    """Atividades da turma que a pessoa ainda não entregou."""
    return db.scalar(select(func.count()).select_from(TurmaItem).where(
        TurmaItem.turma_id == tid, TurmaItem.kind == "atv",
        ~select(TurmaSubmission.item_id).where(TurmaSubmission.item_id == TurmaItem.id, TurmaSubmission.user_id == uid).exists())) or 0


def _card(db: Session, t: Turma, m: TurmaMember) -> dict:
    ow = _owner_of(db, t.id)
    pend = _pending(db, t.id, m.user_id) if m.status == "ativo" and m.role == "membro" else 0
    last = (f"{pend} atividade pendente" if pend == 1 else f"{pend} atividades pendentes") if pend else (_last_post(db, t.id) if m.status == "ativo" else "")
    return {"id": t.id, "name": t.name, "kind": t.kind, "color": t.color, "pat": t.pat, "role": m.role, "status": m.status,
            "n": _count(db, t.id), "approve": t.approve,
            "leader": {"name": (ow.display_name or ow.username) if ow else "", "me": bool(ow and ow.id == m.user_id),
                       "avatar": profiles.avatar_of(ow) if ow else profiles.DEFAULT_AVATAR},
            "last": last, "pending": pend,
            "by": _inviter(db, m) if m.status == "convidado" else ""}


def _detail(db: Session, t: Turma, m: TurmaMember) -> dict:
    out = _card(db, t, m)
    rows = db.execute(select(TurmaMember, User).join(User, User.id == TurmaMember.user_id)
                      .where(TurmaMember.turma_id == t.id, User.deleted_at.is_(None))).all()
    order = {"dono": 0, "lider": 1, "membro": 2}
    act = sorted([(mm, u) for mm, u in rows if mm.status == "ativo"],
                 key=lambda x: (order[x[0].role], (x[1].display_name or x[1].username).lower()))
    out["leaders"] = [_person(db, u, mm, m.user_id) for mm, u in act if mm.role in LEAD]
    out["members"] = [_person(db, u, mm, m.user_id) for mm, u in act if mm.role == "membro"]
    out["requests"] = ([_person(db, u, mm, m.user_id) for mm, u in sorted(rows, key=lambda x: _aware(x[0].created_at)) if mm.status == "pendente"]
                       if m.role in LEAD else [])
    out["invites"] = ([_person(db, u, mm, m.user_id) for mm, u in sorted(rows, key=lambda x: _aware(x[0].created_at)) if mm.status == "convidado"]
                      if m.role in LEAD else [])
    return out


# ---------- código ao vivo e link ----------
def _live_code(db: Session, t: Turma) -> tuple[str, int]:
    """O código vale 5 minutos. Quando vence, o próximo pedido gera outro (único entre os que ainda valem)."""
    now = _now()
    until = _aware(t.code_until)
    if not t.code or until is None or until <= now:
        taken = {c for (c,) in db.execute(select(Turma.code).where(Turma.code.isnot(None), Turma.code_until > now))}
        while True:
            c = "".join(secrets.choice(profiles.CODE_ALPHABET) for _ in range(CODE_LEN))
            if c not in taken:
                break
        t.code, t.code_until = c, now + timedelta(seconds=CODE_SECONDS)
        db.commit()
        until = _aware(t.code_until)
    return t.code, max(1, int((until - now).total_seconds()))


def _invite_out(db: Session, t: Turma) -> dict:
    code, left = _live_code(db, t)
    return {"code": _fmt_code(code), "left": left, "total": CODE_SECONDS, "link": t.link_token, "link_on": t.link_on, "approve": t.approve}


def _new_token(db: Session) -> str:
    while True:
        tok = secrets.token_urlsafe(9).replace("_", "x").replace("-", "y")[:12].lower()
        if not db.scalar(select(Turma.id).where(Turma.link_token == tok)):
            return tok


def _resolve(db: Session, user: User, code: str | None, token: str | None) -> Turma:
    """Acha a turma pelo código ao vivo ou pelo link. Erro genérico para não dar pista do que existe."""
    _limit("join", user.id, 10, 600, record=False)  # só os erros contam: quem acerta não é travado
    t = None
    if token:
        t = db.scalar(select(Turma).where(Turma.link_token == token.strip().lower()))
        if t is not None and not t.link_on:
            t = None
    elif code:
        c = _norm_code(code)
        if len(c) == CODE_LEN:
            t = db.scalar(select(Turma).where(Turma.code == c, Turma.code_until > _now()))
    if t is None:
        _hits[("join", user.id)].append(time.monotonic())
        raise HTTPException(404, "Código não encontrado ou já trocou. Peça o código novo a um líder." if not token
                            else "Esse link não funciona mais. Peça um link novo a um líder.")
    return t


# ---------- lista e criação ----------
@router.get("")
def listar(user: User = Depends(current_user), db: Session = Depends(get_db)):
    rows = db.execute(select(Turma, TurmaMember).join(TurmaMember, TurmaMember.turma_id == Turma.id)
                      .where(TurmaMember.user_id == user.id).order_by(Turma.created_at.desc(), Turma.id.desc())).all()
    return [_card(db, t, m) for t, m in rows]


class NewIn(BaseModel):
    name: str = Field(max_length=200)
    kind: str = "materia"
    color: int = Field(default=0, ge=0, le=5)
    pat: int = Field(default=0, ge=0, le=5)
    invite: list[int] = Field(default_factory=list, max_length=MAX_INVITE_AT_ONCE)


def _add_people(db: Session, t: Turma, ids: list[int], me_id: int) -> tuple[int, int]:
    """Amigos entram direto como membros; quem não é amigo recebe um convite e só entra quando aceitar.
    Quem tinha pedido para entrar e é convidado entra na hora. Devolve (entraram agora, convites enviados)."""
    have = {m.user_id: m for m in db.scalars(select(TurmaMember).where(TurmaMember.turma_id == t.id))}
    friends = {f for (f,) in db.query(Friendship.friend_id).filter(Friendship.user_id == me_id)}
    room = MAX_MEMBERS - _count(db, t.id)
    entered = sent = 0
    for uid in dict.fromkeys(ids):
        u = db.get(User, uid)
        if uid == me_id or u is None or u.deleted_at is not None:
            continue
        cur = have.get(uid)
        if cur is not None and cur.status in ("ativo", "convidado"):
            continue
        if cur is not None or uid in friends:  # pedido pendente ou amigo: entra
            if room <= 0:
                raise HTTPException(409, f"A turma chegou ao limite de {MAX_MEMBERS} pessoas.")
            if cur is None:
                db.add(TurmaMember(turma_id=t.id, user_id=uid, role="membro", status="ativo"))
            else:
                cur.status = "ativo"
            room -= 1
            entered += 1
        else:
            db.add(TurmaMember(turma_id=t.id, user_id=uid, role="membro", status="convidado", invited_by=me_id))
            sent += 1
    return entered, sent


@router.post("")
def criar(body: NewIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    name = body.name.strip()
    if not name or len(name) > 80:
        raise HTTPException(422, "Dê um nome de até 80 letras para a turma.")
    if body.kind not in KINDS:
        raise HTTPException(422, "Tipo de turma inválido.")
    if (db.scalar(select(func.count()).select_from(TurmaMember).where(TurmaMember.user_id == user.id, TurmaMember.role == "dono")) or 0) >= MAX_OWNED:
        raise HTTPException(409, f"Você já é dono de {MAX_OWNED} turmas. Apague alguma antes de criar outra.")
    t = Turma(name=name, kind=body.kind, color=body.color, pat=body.pat, link_token=_new_token(db))
    db.add(t)
    db.flush()
    m = TurmaMember(turma_id=t.id, user_id=user.id, role="dono", status="ativo")
    db.add(m)
    entered, sent = _add_people(db, t, body.invite, user.id)
    db.commit()
    out = _detail(db, t, m)
    out["invited"], out["sent"] = entered, sent
    return out


# ---------- achar pessoas (convite) ----------
@router.get("/search")
def buscar_pessoa(q: str = "", user: User = Depends(current_user), db: Session = Depends(get_db)):
    """Só acha por @usuário exato ou código de amigo exato. Nunca lista usuários nem mostra e-mail."""
    _limit("search", user.id, 40, 60)
    q = (q or "").strip()
    other = None
    if re.match(r"^ENG-?[A-Za-z0-9]{5}$", q, re.I):
        c = q.upper().replace("-", "")
        other = db.scalar(select(User).where(User.friend_code == "ENG-" + c[3:]))
    elif q:
        un = q.lstrip("@").strip().lower()
        if profiles.USERNAME_RE.match(un):
            other = db.scalar(select(User).where(User.username == un))
    if other is None or other.deleted_at is not None or other.id == user.id:
        return {"user": None}
    p = profiles.public(db, other)
    return {"user": {"id": other.id, "name": p["name"], "username": other.username, "avatar": p["avatar"]}}


# ---------- entrar ----------
def _preview(db: Session, t: Turma, user: User) -> dict:
    ow = _owner_of(db, t.id)
    m = _member(db, t.id, user.id)
    return {"name": t.name, "kind": t.kind, "color": t.color, "pat": t.pat, "n": _count(db, t.id), "approve": t.approve,
            "leader": (ow.display_name or ow.username) if ow else "", "state": m.status if m else ""}


@router.get("/lookup")
def procurar(code: str = "", token: str = "", user: User = Depends(current_user), db: Session = Depends(get_db)):
    return _preview(db, _resolve(db, user, code, token), user)


class JoinIn(BaseModel):
    code: str = ""
    token: str = ""


@router.post("/join")
def entrar(body: JoinIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    t = _resolve(db, user, body.code, body.token)
    m = _member(db, t.id, user.id)
    if m is not None and m.status == "convidado":  # já foi convidado e usou o código: aceitar o convite
        if _count(db, t.id) >= MAX_MEMBERS:
            raise HTTPException(409, f"Essa turma chegou ao limite de {MAX_MEMBERS} pessoas.")
        m.status = "ativo"
        db.commit()
        return {"id": t.id, "status": "ativo"}
    if m is not None:
        return {"id": t.id, "status": m.status}
    if _count(db, t.id) >= MAX_MEMBERS:
        raise HTTPException(409, f"Essa turma chegou ao limite de {MAX_MEMBERS} pessoas.")
    st = "pendente" if t.approve else "ativo"
    db.add(TurmaMember(turma_id=t.id, user_id=user.id, role="membro", status=st))
    db.commit()
    return {"id": t.id, "status": st}


# ---------- convites que eu recebi ----------
@router.post("/{tid}/convite/{action}")
def responder_convite(tid: int, action: str, user: User = Depends(current_user), db: Session = Depends(get_db)):
    m = _member(db, tid, user.id)
    if action not in ("aceitar", "recusar") or m is None or m.status != "convidado":
        raise HTTPException(404, "Esse convite não existe mais.")
    if action == "recusar":
        db.delete(m)
        db.commit()
        return {"ok": True}
    if _count(db, tid) >= MAX_MEMBERS:
        raise HTTPException(409, f"Essa turma chegou ao limite de {MAX_MEMBERS} pessoas.")
    m.status = "ativo"
    db.commit()
    return {"ok": True, "id": tid}


# ---------- uma turma ----------
@router.get("/{tid}")
def ver(tid: int, user: User = Depends(current_user), db: Session = Depends(get_db)):
    t, m = _turma(db, tid, user)
    return _detail(db, t, m)


class PatchIn(BaseModel):
    name: str | None = Field(default=None, max_length=200)
    color: int | None = Field(default=None, ge=0, le=5)
    pat: int | None = Field(default=None, ge=0, le=5)
    approve: bool | None = None


@router.patch("/{tid}")
def editar(tid: int, body: PatchIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    t, m = _turma(db, tid, user, lead=True)
    if (body.name is not None or body.color is not None or body.pat is not None) and m.role != "dono":
        raise HTTPException(403, "Só o dono da turma pode mudar o nome e a capa.")
    if body.name is not None:
        n = body.name.strip()
        if not n or len(n) > 80:
            raise HTTPException(422, "Dê um nome de até 80 letras para a turma.")
        t.name = n
    if body.color is not None:
        t.color = body.color
    if body.pat is not None:
        t.pat = body.pat
    if body.approve is not None:
        t.approve = body.approve
    db.commit()
    return _detail(db, t, m)


@router.delete("/{tid}")
def apagar(tid: int, user: User = Depends(current_user), db: Session = Depends(get_db)):
    t, _m = _turma(db, tid, user, owner=True)
    _drop_posts(db, TurmaPost.turma_id == tid)
    _drop_items(db, TurmaItem.turma_id == tid)
    db.execute(delete(TurmaTopic).where(TurmaTopic.turma_id == tid))
    db.execute(delete(TurmaMember).where(TurmaMember.turma_id == tid))
    db.delete(t)
    db.commit()
    return {"ok": True}


@router.post("/{tid}/leave")
def sair(tid: int, user: User = Depends(current_user), db: Session = Depends(get_db)):
    t = db.get(Turma, tid)
    m = _member(db, tid, user.id) if t else None
    if t is None or m is None:
        raise HTTPException(404, "Turma não encontrada.")
    if m.role == "dono":
        raise HTTPException(400, "O dono não pode sair. Passe a posse para outra pessoa ou apague a turma.")
    _drop_member_subs(db, tid, user.id)
    db.delete(m)
    db.commit()
    return {"ok": True}


class OwnerIn(BaseModel):
    user_id: int


@router.post("/{tid}/owner")
def passar_posse(tid: int, body: OwnerIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    t, me = _turma(db, tid, user, owner=True)
    nm = _member(db, tid, body.user_id)
    if nm is None or nm.status != "ativo" or nm.user_id == user.id:
        raise HTTPException(404, "Essa pessoa não está na turma.")
    nm.role, nm.label = "dono", ""
    me.role = "lider"
    db.commit()
    return _detail(db, t, me)


# ---------- código e link ----------
@router.get("/{tid}/invite")
def convite(tid: int, user: User = Depends(current_user), db: Session = Depends(get_db)):
    t, _m = _turma(db, tid, user, lead=True)
    return _invite_out(db, t)


class LinkIn(BaseModel):
    action: str  # rotate | on | off


@router.post("/{tid}/invite/link")
def link(tid: int, body: LinkIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    t, _m = _turma(db, tid, user, lead=True)
    if body.action == "rotate":
        t.link_token, t.link_on = _new_token(db), True
    elif body.action in ("on", "off"):
        t.link_on = body.action == "on"
    else:
        raise HTTPException(422, "Ação inválida.")
    db.commit()
    return _invite_out(db, t)


# ---------- pessoas ----------
class PeopleIn(BaseModel):
    user_ids: list[int] = Field(max_length=MAX_INVITE_AT_ONCE)


@router.post("/{tid}/members")
def convidar(tid: int, body: PeopleIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    t, m = _turma(db, tid, user, lead=True)
    entered, sent = _add_people(db, t, body.user_ids, user.id)
    db.commit()
    out = _detail(db, t, m)
    out["invited"], out["sent"] = entered, sent
    return out


def _target(db: Session, t: Turma, me: TurmaMember, uid: int) -> TurmaMember:
    """Líder cuida de membros; só o dono mexe em líderes. O dono nunca é tocado."""
    x = _member(db, t.id, uid)
    if x is None:
        raise HTTPException(404, "Essa pessoa não está na turma.")
    if x.user_id == me.user_id or x.role == "dono" or (x.role == "lider" and me.role != "dono"):
        raise HTTPException(403, "Você não pode mudar essa pessoa.")
    return x


class RoleIn(BaseModel):
    role: str  # lider | membro


@router.patch("/{tid}/members/{uid}")
def mudar_papel(tid: int, uid: int, body: RoleIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    t, me = _turma(db, tid, user, lead=True)
    if body.role not in ("lider", "membro"):
        raise HTTPException(422, "Papel inválido.")
    x = _target(db, t, me, uid)
    if x.status != "ativo":
        raise HTTPException(409, "Aceite o pedido dessa pessoa primeiro.")
    x.role = body.role
    if body.role == "membro":
        x.label = ""
    db.commit()
    return _detail(db, t, me)


@router.delete("/{tid}/members/{uid}")
def remover(tid: int, uid: int, user: User = Depends(current_user), db: Session = Depends(get_db)):
    t, me = _turma(db, tid, user, lead=True)
    tgt = _target(db, t, me, uid)
    _drop_member_subs(db, tid, tgt.user_id)
    db.delete(tgt)
    db.commit()
    return _detail(db, t, me)


@router.post("/{tid}/requests/{uid}/{action}")
def pedido(tid: int, uid: int, action: str, user: User = Depends(current_user), db: Session = Depends(get_db)):
    t, me = _turma(db, tid, user, lead=True)
    x = _member(db, tid, uid)
    if action not in ("accept", "reject") or x is None or x.status != "pendente":
        raise HTTPException(404, "Esse pedido não existe mais.")
    if action == "accept":
        if _count(db, tid) >= MAX_MEMBERS:
            raise HTTPException(409, f"A turma chegou ao limite de {MAX_MEMBERS} pessoas.")
        x.status = "ativo"
    else:
        db.delete(x)
    db.commit()
    return _detail(db, t, me)


# ---------- mural: avisos e comentários ----------
MAX_POST = 2000
MAX_COMMENT = 1000


def _drop_posts(db: Session, cond) -> None:
    """Apaga avisos que casam com a condição, junto com os comentários deles."""
    ids = [i for (i,) in db.execute(select(TurmaPost.id).where(cond))]
    if ids:
        db.execute(delete(TurmaComment).where(TurmaComment.post_id.in_(ids)))
        db.execute(delete(TurmaPost).where(TurmaPost.id.in_(ids)))


def _item_brief(it: TurmaItem) -> dict:
    return {"id": it.id, "kind": it.kind, "type": it.type, "title": it.title, "meta": it.meta,
            "due": _aware(it.due_at).isoformat() if it.due_at else None}


def _drop_subs(db: Session, cond) -> None:
    """Apaga entregas que casam com a condição, junto com os arquivos delas."""
    for sub in db.scalars(select(TurmaSubmission).where(cond)).all():
        for f in json.loads(sub.files_json or "[]"):
            try:
                (FILES / f.get("stored", "x")).unlink(missing_ok=True)
            except OSError:
                pass
        db.delete(sub)
    db.flush()


def _drop_member_subs(db: Session, tid: int, uid: int) -> None:
    """Quem sai (ou é removido) leva as próprias entregas junto."""
    _drop_subs(db, (TurmaSubmission.user_id == uid) & TurmaSubmission.item_id.in_(select(TurmaItem.id).where(TurmaItem.turma_id == tid)))


def _drop_items(db: Session, cond) -> None:
    """Apaga materiais que casam com a condição: o arquivo no disco, o cartão no mural e a linha."""
    items = db.scalars(select(TurmaItem).where(cond)).all()
    for it in items:
        stored = json.loads(it.data_json or "{}").get("stored")
        if stored:
            try:
                (FILES / stored).unlink(missing_ok=True)
            except OSError:
                pass
    ids = [it.id for it in items]
    if ids:
        _drop_subs(db, TurmaSubmission.item_id.in_(ids))
        _drop_posts(db, TurmaPost.item_id.in_(ids))
        db.execute(delete(TurmaItem).where(TurmaItem.id.in_(ids)))


def _who(db: Session, u: User, role: TurmaMember | None) -> dict:
    return {"id": u.id, "name": u.display_name or u.username, "username": u.username, "avatar": profiles.avatar_of(u),
            "role": role.role if role else "", "label": role.label if role else ""}


def _feed(db: Session, t: Turma, me_id: int) -> list[dict]:
    posts = db.scalars(select(TurmaPost).where(TurmaPost.turma_id == t.id).order_by(TurmaPost.created_at.desc(), TurmaPost.id.desc()).limit(50)).all()
    if not posts:
        return []
    cms = db.scalars(select(TurmaComment).where(TurmaComment.post_id.in_([p.id for p in posts])).order_by(TurmaComment.created_at, TurmaComment.id)).all()
    uids = {p.user_id for p in posts} | {c.user_id for c in cms}
    users = {u.id: u for u in db.scalars(select(User).where(User.id.in_(uids)))}
    roles = {m.user_id: m for m in db.scalars(select(TurmaMember).where(TurmaMember.turma_id == t.id, TurmaMember.user_id.in_(uids)))}
    iids = {p.item_id for p in posts if p.item_id}
    items = {i.id: i for i in db.scalars(select(TurmaItem).where(TurmaItem.id.in_(iids)))} if iids else {}
    by_post: dict[int, list] = defaultdict(list)
    for c in cms:
        u = users.get(c.user_id)
        if u is not None:
            by_post[c.post_id].append({"id": c.id, "who": _who(db, u, roles.get(u.id)), "text": c.text, "at": _aware(c.created_at).isoformat(), "mine": u.id == me_id})
    out = []
    for p in posts:
        u = users.get(p.user_id)
        if u is None:
            continue
        out.append({"id": p.id, "who": _who(db, u, roles.get(u.id)), "text": p.text, "at": _aware(p.created_at).isoformat(),
                    "mine": u.id == me_id, "comments": by_post[p.id],
                    "ref": _item_brief(items[p.item_id]) if p.item_id in items else None})
    return out


@router.get("/{tid}/posts")
def mural(tid: int, user: User = Depends(current_user), db: Session = Depends(get_db)):
    t, _m = _turma(db, tid, user)
    return _feed(db, t, user.id)


class PostIn(BaseModel):
    text: str = Field(max_length=MAX_POST * 2)


@router.post("/{tid}/posts")
def avisar(tid: int, body: PostIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    t, _m = _turma(db, tid, user, lead=True)
    text = body.text.strip()
    if not text or len(text) > MAX_POST:
        raise HTTPException(422, f"Escreva o aviso (até {MAX_POST} letras).")
    _limit("post", user.id, 30, 600)
    db.add(TurmaPost(turma_id=t.id, user_id=user.id, text=text))
    db.commit()
    return _feed(db, t, user.id)


@router.delete("/{tid}/posts/{pid}")
def apagar_aviso(tid: int, pid: int, user: User = Depends(current_user), db: Session = Depends(get_db)):
    t, m = _turma(db, tid, user, lead=True)
    p = db.get(TurmaPost, pid)
    if p is None or p.turma_id != tid:
        raise HTTPException(404, "Esse aviso não existe mais.")
    if p.user_id != user.id and m.role != "dono":
        raise HTTPException(403, "Só quem postou ou o dono pode apagar o aviso.")
    _drop_posts(db, TurmaPost.id == pid)
    db.commit()
    return _feed(db, t, user.id)


class CommentIn(BaseModel):
    text: str = Field(max_length=MAX_COMMENT * 2)


@router.post("/{tid}/posts/{pid}/comments")
def comentar(tid: int, pid: int, body: CommentIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    t, _m = _turma(db, tid, user)
    p = db.get(TurmaPost, pid)
    if p is None or p.turma_id != tid:
        raise HTTPException(404, "Esse aviso não existe mais.")
    text = body.text.strip()
    if not text or len(text) > MAX_COMMENT:
        raise HTTPException(422, f"Escreva o comentário (até {MAX_COMMENT} letras).")
    _limit("comment", user.id, 20, 60)
    db.add(TurmaComment(post_id=pid, user_id=user.id, text=text))
    db.commit()
    return _feed(db, t, user.id)


@router.delete("/{tid}/posts/{pid}/comments/{cid}")
def apagar_comentario(tid: int, pid: int, cid: int, user: User = Depends(current_user), db: Session = Depends(get_db)):
    t, m = _turma(db, tid, user)
    c = db.get(TurmaComment, cid)
    if c is None or c.post_id != pid or db.get(TurmaPost, pid) is None or db.get(TurmaPost, pid).turma_id != tid:
        raise HTTPException(404, "Esse comentário não existe mais.")
    if c.user_id != user.id and m.role not in LEAD:
        raise HTTPException(403, "Só quem comentou ou um líder pode apagar o comentário.")
    db.delete(c)
    db.commit()
    return _feed(db, t, user.id)


# ---------- conta apagada ----------
def drop_user_turmas(db: Session, uid: int) -> None:
    """Quem tinha turma passa a posse (a um líder, senão ao membro mais antigo); turma sem mais ninguém é apagada."""
    _drop_posts(db, TurmaPost.user_id == uid)
    _drop_items(db, TurmaItem.user_id == uid)
    _drop_subs(db, TurmaSubmission.user_id == uid)
    db.execute(delete(TurmaComment).where(TurmaComment.user_id == uid))
    for m in db.scalars(select(TurmaMember).where(TurmaMember.user_id == uid)).all():
        tid = m.turma_id
        if m.role == "dono":
            others = db.scalars(select(TurmaMember).where(TurmaMember.turma_id == tid, TurmaMember.user_id != uid, TurmaMember.status == "ativo")
                                .order_by(TurmaMember.role, TurmaMember.created_at)).all()  # "lider" vem antes de "membro"
            if others:
                others[0].role, others[0].label = "dono", ""
            else:
                _drop_posts(db, TurmaPost.turma_id == tid)
                _drop_items(db, TurmaItem.turma_id == tid)
                db.execute(delete(TurmaTopic).where(TurmaTopic.turma_id == tid))
                db.execute(delete(TurmaMember).where(TurmaMember.turma_id == tid))
                t = db.get(Turma, tid)
                if t is not None:
                    db.delete(t)
                continue
        db.delete(m)
    db.flush()
