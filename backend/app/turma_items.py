"""Turmas (parte 3): materiais da turma — arquivo (PDF, imagem, Word, PowerPoint, planilha, áudio) ou link.
Cada material novo ganha um cartão automático no mural, com mensagem opcional."""
import html
import io
import ipaddress
import json
import re
import secrets
import socket
import zipfile
from datetime import datetime, timedelta, timezone
from urllib.parse import quote, urljoin, urlparse

import httpx
from fastapi import APIRouter, Body, Depends, File, Form, HTTPException, Query, Response, UploadFile
import jwt
from jwt import PyJWTError as JWTError
from pydantic import BaseModel, Field
from pypdf import PdfReader
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from . import profiles
from .config import settings
from .db import get_db
from .media import TYPES as MEDIA_TYPES, sniff
from .models import Materia, Source, Turma, TurmaItem, TurmaMember, TurmaPost, TurmaSubmission, TurmaTopic, User
from .security import ALGO, current_user
from . import storage
from .turmas import fdel, fkey, LEAD, MAX_POST, _aware, _drop_items, _drop_subs, _item_brief, _limit, _turma, _who

router = APIRouter(prefix="/api/turmas")

MAX_FILE = 25 * 1024 * 1024
MAX_ITEMS = 300
# extensão -> (tipo do material, tipo MIME)
EXT = {
    "pdf": ("pdf", "application/pdf"),
    "png": ("img", "image/png"), "jpg": ("img", "image/jpeg"), "jpeg": ("img", "image/jpeg"), "gif": ("img", "image/gif"), "webp": ("img", "image/webp"),
    "doc": ("doc", "application/msword"), "docx": ("doc", "application/vnd.openxmlformats-officedocument.wordprocessingml.document"),
    "ppt": ("ppt", "application/vnd.ms-powerpoint"), "pptx": ("ppt", "application/vnd.openxmlformats-officedocument.presentationml.presentation"),
    "xls": ("xls", "application/vnd.ms-excel"), "xlsx": ("xls", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"),
    "mp3": ("aud", "audio/mpeg"), "m4a": ("aud", "audio/mp4"), "wav": ("aud", "audio/wav"), "ogg": ("aud", "audio/ogg"), "webm": ("aud", "audio/webm"),
}
LABEL = {"pdf": "PDF", "img": "Imagem", "doc": "Word", "ppt": "PowerPoint", "xls": "Planilha", "aud": "Áudio", "link": "Link"}
OLE = b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1"
INLINE = {"pdf", "img", "aud"}  # o resto o navegador baixa em vez de abrir


def _fmt_size(n: int) -> str:
    if n < 1024:
        return f"{n} B"
    if n < 1024 * 1024:
        return f"{round(n / 1024)} KB"
    return f"{n / 1048576:.1f}".replace(".", ",") + " MB"


def _check_file(name: str, data: bytes) -> tuple[str, str, str]:
    """Confere o arquivo pelo conteúdo, não pelo nome. Devolve (tipo, extensão guardada, MIME)."""
    ext = name.rsplit(".", 1)[-1].lower() if "." in name else ""
    bad = HTTPException(415, "Esse tipo de arquivo não é aceito. Use PDF, imagem, Word, PowerPoint, planilha ou áudio.")
    if ext not in EXT:
        raise bad
    kind = EXT[ext][0]
    if kind in ("img", "aud"):
        real = sniff(data[:64])
        if not real or MEDIA_TYPES[real][0] != kind:
            raise bad
        return kind, real, MEDIA_TYPES[real][1]
    if kind == "pdf":
        if not data.startswith(b"%PDF"):
            raise bad
    elif ext.endswith("x"):  # docx, pptx, xlsx: um .zip com [Content_Types].xml
        try:
            ok = data.startswith(b"PK\x03\x04") and "[Content_Types].xml" in zipfile.ZipFile(io.BytesIO(data)).namelist()
        except Exception:
            ok = False
        if not ok:
            raise bad
    elif not data.startswith(OLE):  # doc, ppt, xls antigos
        raise bad
    return kind, ext, EXT[ext][1]


def _who_of(db: Session, uid: int) -> dict:
    u = db.get(User, uid)
    return _who(db, u, None) if u else {"id": uid, "name": "Alguém", "username": "", "avatar": profiles.DEFAULT_AVATAR, "role": "", "label": ""}


def _item_out(db: Session, it: TurmaItem, me_id: int, ctx: dict | None = None) -> dict:
    out = {**_item_brief(it), "who": _who_of(db, it.user_id), "at": _aware(it.created_at).isoformat(), "mine": it.user_id == me_id, "topic_id": it.topic_id}
    if it.kind == "atv":
        out["inst"] = json.loads(it.data_json or "{}").get("inst", "")
        ctx = ctx or _task_ctx(db, it.turma_id, me_id)
        if ctx["lead"]:
            out["stats"] = {"done": sum(1 for u in ctx["members"] if (it.id, u) in ctx["subs"]), "total": len(ctx["members"])}
        else:
            out["my"] = {"status": _task_status(it, ctx["subs"].get((it.id, me_id)))}
    return out


# ---------- Tarefa (atividade com entrega) ----------
def _task_ctx(db: Session, tid: int, me_id: int) -> dict:
    """O que a lista precisa saber para mostrar a situação de cada atividade, numa consulta só."""
    rows = db.execute(select(TurmaMember.user_id, TurmaMember.role).where(TurmaMember.turma_id == tid, TurmaMember.status == "ativo")).all()
    mine = next((r for u, r in rows if u == me_id), "membro")
    subs = {(x.item_id, x.user_id): x for x in db.scalars(select(TurmaSubmission).join(TurmaItem, TurmaItem.id == TurmaSubmission.item_id).where(TurmaItem.turma_id == tid))}
    return {"lead": mine in LEAD, "members": [u for u, r in rows if r == "membro"], "subs": subs}


def _task_status(it: TurmaItem, sub: TurmaSubmission | None) -> str:
    """pend (a fazer) | late (venceu sem entregar) | sent (entregue) | sent_late (entregue depois do prazo)."""
    due = _aware(it.due_at) if it.due_at else None
    if sub is not None:
        return "sent_late" if due and _aware(sub.created_at) > due else "sent"
    return "late" if due and due < datetime.now(timezone.utc) else "pend"


def _sub_files(sub: TurmaSubmission) -> list[dict]:
    return [{"n": i, "name": f.get("name", "arquivo"), "size": f.get("size", 0), "type": EXT.get(f.get("ext", ""), ("pdf", ""))[0]}
            for i, f in enumerate(json.loads(sub.files_json or "[]"))]


def _sub_out(it: TurmaItem, sub: TurmaSubmission | None) -> dict:
    return {"status": _task_status(it, sub), "text": sub.text if sub else "", "files": _sub_files(sub) if sub else [], "at": _aware(sub.created_at).isoformat() if sub else None}


def _topic_ok(db: Session, tid: int, topic_id: int | None) -> int | None:
    """O tema precisa ser desta turma (0 ou vazio = sem tema)."""
    if not topic_id:
        return None
    tp = db.get(TurmaTopic, topic_id)
    if tp is None or tp.turma_id != tid:
        raise HTTPException(422, "Esse tema não existe nesta turma.")
    return tp.id


def _post_card(db: Session, t: Turma, it: TurmaItem, user: User, message: str) -> None:
    db.add(TurmaPost(turma_id=t.id, user_id=user.id, text=(message or "").strip()[:MAX_POST], item_id=it.id))


def _new_item(db: Session, t: Turma, user: User, type_: str, title: str, meta: str, data: dict, message: str, topic_id: int | None = None,
              kind: str = "mat", due_at: datetime | None = None) -> TurmaItem:
    if (db.scalar(select(func.count()).select_from(TurmaItem).where(TurmaItem.turma_id == t.id)) or 0) >= MAX_ITEMS:
        raise HTTPException(409, f"A turma chegou ao limite de {MAX_ITEMS} itens.")
    it = TurmaItem(turma_id=t.id, user_id=user.id, kind=kind, due_at=due_at, type=type_, title=title[:255], meta=meta[:120], data_json=json.dumps(data), topic_id=topic_id)
    db.add(it)
    db.flush()
    _post_card(db, t, it, user, message)
    db.commit()
    return it


def _get(db: Session, tid: int, iid: int) -> TurmaItem:
    it = db.get(TurmaItem, iid)
    if it is None or it.turma_id != tid:
        raise HTTPException(404, "Esse material não existe mais.")
    return it


# ---------- lista, detalhe, apagar ----------
@router.get("/{tid}/items")
def listar(tid: int, user: User = Depends(current_user), db: Session = Depends(get_db)):
    _turma(db, tid, user)
    rows = db.scalars(select(TurmaItem).where(TurmaItem.turma_id == tid).order_by(TurmaItem.created_at.desc(), TurmaItem.id.desc()).limit(MAX_ITEMS)).all()
    ctx = _task_ctx(db, tid, user.id)
    return {"topics": _topics_out(db, tid), "items": [_item_out(db, it, user.id, ctx) for it in rows]}


@router.get("/{tid}/items/{iid}")
def detalhe(tid: int, iid: int, user: User = Depends(current_user), db: Session = Depends(get_db)):
    _turma(db, tid, user)
    it = _get(db, tid, iid)
    d = json.loads(it.data_json or "{}")
    out = _item_out(db, it, user.id)
    if it.kind == "atv":
        ctx = _task_ctx(db, tid, user.id)
        if ctx["lead"]:
            people = db.execute(select(TurmaMember, User).join(User, User.id == TurmaMember.user_id)
                                .where(TurmaMember.turma_id == tid, TurmaMember.status == "ativo", TurmaMember.role == "membro", User.deleted_at.is_(None))).all()
            subs = []
            for mm, u in sorted(people, key=lambda x: (x[1].display_name or x[1].username).lower()):
                sub = ctx["subs"].get((it.id, u.id))
                subs.append({"who": {"id": u.id, "name": u.display_name or u.username, "username": u.username, "avatar": profiles.avatar_of(u)}, **_sub_out(it, sub)})
            out["subs"] = subs
            out["stats"] = {"done": sum(1 for x in subs if x["at"]), "total": len(subs)}
        else:
            out["my"] = _sub_out(it, ctx["subs"].get((it.id, user.id)))
    elif it.type == "link":
        out.update({"url": d.get("url", ""), "domain": d.get("domain", ""), "video": bool(d.get("video"))})
    else:
        out.update({"name": d.get("name", it.title), "size": d.get("size", 0), "ext": d.get("ext", "")})
    return out


@router.delete("/{tid}/items/{iid}")
def apagar_item(tid: int, iid: int, user: User = Depends(current_user), db: Session = Depends(get_db)):
    _t, m = _turma(db, tid, user, lead=True)
    it = _get(db, tid, iid)
    if it.user_id != user.id and m.role != "dono":
        raise HTTPException(403, "Só quem adicionou ou o dono pode tirar o material.")
    _drop_items(db, TurmaItem.id == iid)
    db.commit()
    return {"ok": True}


# ---------- arquivo ----------
@router.post("/{tid}/items/file")
async def enviar_arquivo(tid: int, file: UploadFile = File(...), message: str = Form(""), topic_id: int = Form(0), user: User = Depends(current_user), db: Session = Depends(get_db)):
    t, _m = _turma(db, tid, user, lead=True)
    topic = _topic_ok(db, tid, topic_id)
    _limit("upload", user.id, 20, 600)
    data = await file.read(MAX_FILE + 1)
    if len(data) > MAX_FILE:
        raise HTTPException(413, "O arquivo passa do limite de 25 MB.")
    if not data:
        raise HTTPException(422, "Esse arquivo está vazio.")
    name = re.sub(r"[\\/\x00-\x1f]", "", (file.filename or "arquivo").split("/")[-1].split("\\")[-1]).strip() or "arquivo"
    kind, ext, _mime = _check_file(name, data)
    stored = secrets.token_hex(16) + "." + ext
    storage.store.put(fkey(stored), data, _mime)
    try:
        it = _new_item(db, t, user, kind, name, f"{LABEL[kind]} · {_fmt_size(len(data))}", {"stored": stored, "name": name, "ext": ext, "size": len(data)}, message, topic)
    except Exception:
        fdel(stored)
        raise
    return _item_out(db, it, user.id)


def _signed(it_id: int) -> str:
    return jwt.encode({"t": "tf", "i": it_id, "exp": datetime.now(timezone.utc) + timedelta(minutes=10)}, settings.secret_key, algorithm=ALGO)


@router.get("/{tid}/items/{iid}/open")
def abrir(tid: int, iid: int, user: User = Depends(current_user), db: Session = Depends(get_db)):
    """Link curto para abrir o arquivo em outra aba (a aba nova não leva o login, então o link vem assinado e vale 10 minutos)."""
    _turma(db, tid, user)
    it = _get(db, tid, iid)
    d = json.loads(it.data_json or "{}")
    if it.type == "link":
        return {"url": d.get("url", ""), "external": True}
    return {"url": "/api/turmas/file/" + _signed(it.id), "external": False}


@router.get("/file/{token}")
def arquivo(token: str, via: str = Query(""), db: Session = Depends(get_db)):
    """via=app: o próprio servidor entrega os bytes (o app guarda o arquivo para abrir sem internet)."""
    try:
        claims = jwt.decode(token, settings.secret_key, algorithms=[ALGO])
    except JWTError:
        raise HTTPException(404, "Esse link venceu. Abra o material de novo.")
    it = db.get(TurmaItem, int(claims.get("i", 0))) if claims.get("t") in ("tf", "ts") else None
    d = json.loads(it.data_json or "{}") if it else {}
    if it is not None and claims.get("t") == "ts":  # arquivo de uma entrega
        sub = db.get(TurmaSubmission, (it.id, int(claims.get("u", 0))))
        fl = json.loads(sub.files_json or "[]") if sub else []
        n = int(claims.get("n", -1))
        d = fl[n] if 0 <= n < len(fl) else {}
    stored = d.get("stored", "")
    if not it or not re.fullmatch(r"[0-9a-f]{32}\.[a-z0-9]{2,5}", stored):
        raise HTTPException(404, "Arquivo não encontrado.")
    mime = EXT.get(d.get("ext", ""), (None, "application/octet-stream"))[1]
    if d.get("ext") in MEDIA_TYPES:
        mime = MEDIA_TYPES[d["ext"]][1]
    kind_ = EXT.get(d.get("ext", ""), ("pdf", ""))[0]
    disp = "inline" if (kind_ if claims.get("t") == "ts" else it.type) in INLINE else "attachment"
    if via == "app":
        data = storage.store.get(fkey(stored))
        if data is None:
            raise HTTPException(404, "Arquivo não encontrado.")
        return Response(data, media_type=mime, headers={"Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff",
                                                        "Content-Disposition": storage._disposition(disp, d.get("name") or "arquivo")})
    r = storage.store.response(fkey(stored), mime, cache="private, max-age=300", filename=d.get("name") or "arquivo", disposition=disp)
    if r is None:
        raise HTTPException(404, "Arquivo não encontrado.")
    return r


# ---------- link ----------
VIDEO_HOSTS = re.compile(r"^(www\.|m\.)?(youtube\.com|youtu\.be|youtube-nocookie\.com|vimeo\.com)$")


def _clean_url(u: str) -> str:
    u = (u or "").strip()
    p = urlparse(u)
    if len(u) > 2000 or p.scheme not in ("http", "https") or not p.hostname or "." not in p.hostname or p.username or p.password:
        raise HTTPException(422, "Cole um link que comece com http:// ou https://.")
    return u


def _domain(u: str) -> str:
    h = (urlparse(u).hostname or "").lower()
    return h[4:] if h.startswith("www.") else h


def _public_host(host: str, port: int) -> bool:
    """Só deixa o servidor visitar endereços da internet pública (nada de rede da casa ou do próprio PC)."""
    try:
        infos = socket.getaddrinfo(host, port, type=socket.SOCK_STREAM)
    except OSError:
        return False
    return bool(infos) and all(ipaddress.ip_address(i[4][0]).is_global for i in infos)


def _link_title(u: str) -> str:
    """Título da página (YouTube e Vimeo pelo oEmbed deles; o resto lendo o começo da página). "" se não der."""
    host = (urlparse(u).hostname or "").lower()
    try:
        if VIDEO_HOSTS.match(host):
            ep = "https://vimeo.com/api/oembed.json" if "vimeo" in host else "https://www.youtube.com/oembed"
            r = httpx.get(ep, params={"url": u, "format": "json"}, timeout=4)
            return str(r.json().get("title", ""))[:200] if r.status_code == 200 else ""
        cur = u
        with httpx.Client(timeout=4, follow_redirects=False, headers={"User-Agent": "Mozilla/5.0 (Engram link preview)"}) as c:
            for _ in range(4):
                p = urlparse(cur)
                port = p.port or (443 if p.scheme == "https" else 80)
                if p.scheme not in ("http", "https") or port not in (80, 443) or not _public_host(p.hostname or "", port):
                    return ""
                with c.stream("GET", cur) as r:
                    if r.is_redirect and r.headers.get("location"):
                        cur = urljoin(cur, r.headers["location"])
                        continue
                    if r.status_code != 200 or "html" not in r.headers.get("content-type", ""):
                        return ""
                    buf = b""
                    for chunk in r.iter_bytes():
                        buf += chunk
                        if len(buf) > 256 * 1024:
                            break
                txt = buf.decode("utf-8", errors="replace")
                m = re.search(r'<meta[^>]+property=["\']og:title["\'][^>]+content=["\']([^"\']+)', txt, re.I) or re.search(r"<title[^>]*>(.*?)</title>", txt, re.I | re.S)
                return " ".join(html.unescape(m.group(1)).split())[:200] if m else ""
    except Exception:
        return ""
    return ""


@router.get("/link/preview")
def previa_link(url: str = "", user: User = Depends(current_user)):
    u = _clean_url(url)
    _limit("preview", user.id, 30, 60)
    dom = _domain(u)
    video = bool(VIDEO_HOSTS.match((urlparse(u).hostname or "").lower()))
    return {"url": u, "domain": dom, "video": video, "title": _link_title(u) or dom}


class LinkIn(BaseModel):
    url: str = Field(max_length=2100)
    title: str = Field(default="", max_length=300)
    message: str = Field(default="", max_length=MAX_POST * 2)
    topic_id: int | None = None


@router.post("/{tid}/items/link")
def enviar_link(tid: int, body: LinkIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    t, _m = _turma(db, tid, user, lead=True)
    u = _clean_url(body.url)
    dom = _domain(u)
    video = bool(VIDEO_HOSTS.match((urlparse(u).hostname or "").lower()))
    title = " ".join(body.title.split())[:200] or dom
    it = _new_item(db, t, user, "link", title, f"Link · {dom}", {"url": u, "domain": dom, "video": video}, body.message, _topic_ok(db, tid, body.topic_id))
    return _item_out(db, it, user.id)


# ---------- estudar com o Engram (PDF vira fonte numa matéria de quem estuda) ----------
class StudyIn(BaseModel):
    materia_id: int | None = None  # uma matéria que a pessoa já tem
    name: str = Field(default="", max_length=120)  # ou o nome de uma matéria nova (vazio = nome da turma)


@router.post("/{tid}/items/{iid}/study")
def estudar(tid: int, iid: int, body: StudyIn | None = Body(default=None), user: User = Depends(current_user), db: Session = Depends(get_db)):
    t, _m = _turma(db, tid, user)
    it = _get(db, tid, iid)
    if it.type != "pdf":
        raise HTTPException(400, "Só PDF vira fonte de estudo.")
    body = body or StudyIn()
    d = json.loads(it.data_json or "{}")
    raw = storage.store.get(fkey(d.get("stored", "x")))
    if not raw:
        raise HTTPException(404, "O arquivo desse material não está mais no servidor.")
    try:
        text = "\n\n".join((pg.extract_text() or "") for pg in PdfReader(io.BytesIO(raw)).pages)
    except Exception:
        raise HTTPException(400, "Não consegui ler esse PDF.")
    text = text.replace("\x00", "").strip()
    if len(text) < 20:
        raise HTTPException(400, "Não achei texto nesse PDF. PDFs só com imagem ainda não são lidos.")
    if body.materia_id:
        mat = db.get(Materia, body.materia_id)
        if mat is None or mat.user_id != user.id:
            raise HTTPException(404, "Matéria não encontrada.")
        created = False
    else:
        name = (body.name.strip() or t.name.strip())[:120]
        mat = db.scalar(select(Materia).where(Materia.user_id == user.id, func.lower(Materia.name) == name.lower()))
        created = mat is None
        if created:
            mat = Materia(user_id=user.id, name=name, color=t.color % 5)
            db.add(mat)
            db.flush()
    title = re.sub(r"\.pdf$", "", it.title, flags=re.I)[:255]
    src = db.scalar(select(Source).where(Source.materia_id == mat.id, Source.user_id == user.id, Source.title == title, Source.kind == "pdf"))
    new_src = src is None or src.text != text
    if new_src:
        src = Source(user_id=user.id, title=title, kind="pdf", text=text, materia_id=mat.id)
        db.add(src)
    db.commit()
    return {"materia_id": mat.id, "materia": mat.name, "source_id": src.id, "created_materia": created, "added": new_src}


# ---------- temas ----------
def _topics_out(db: Session, tid: int) -> list[dict]:
    return [{"id": x.id, "name": x.name} for x in db.scalars(select(TurmaTopic).where(TurmaTopic.turma_id == tid).order_by(TurmaTopic.id))]


class TopicIn(BaseModel):
    name: str = Field(max_length=200)


def _topic_name(name: str) -> str:
    n = " ".join(name.split())
    if not n or len(n) > 80:
        raise HTTPException(422, "Dê um nome de até 80 letras para o tema.")
    return n


@router.post("/{tid}/topics")
def criar_tema(tid: int, body: TopicIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    _t, _m = _turma(db, tid, user, lead=True)
    if (db.scalar(select(func.count()).select_from(TurmaTopic).where(TurmaTopic.turma_id == tid)) or 0) >= 50:
        raise HTTPException(409, "A turma chegou ao limite de 50 temas.")
    db.add(TurmaTopic(turma_id=tid, name=_topic_name(body.name)))
    db.commit()
    return _topics_out(db, tid)


@router.patch("/{tid}/topics/{tpid}")
def renomear_tema(tid: int, tpid: int, body: TopicIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    _t, _m = _turma(db, tid, user, lead=True)
    tp = db.get(TurmaTopic, tpid)
    if tp is None or tp.turma_id != tid:
        raise HTTPException(404, "Esse tema não existe mais.")
    tp.name = _topic_name(body.name)
    db.commit()
    return _topics_out(db, tid)


@router.delete("/{tid}/topics/{tpid}")
def apagar_tema(tid: int, tpid: int, user: User = Depends(current_user), db: Session = Depends(get_db)):
    """Os itens do tema ficam sem tema; nada é apagado da turma."""
    _t, _m = _turma(db, tid, user, lead=True)
    tp = db.get(TurmaTopic, tpid)
    if tp is None or tp.turma_id != tid:
        raise HTTPException(404, "Esse tema não existe mais.")
    for it in db.scalars(select(TurmaItem).where(TurmaItem.topic_id == tpid)):
        it.topic_id = None
    db.delete(tp)
    db.commit()
    return _topics_out(db, tid)


class MoveIn(BaseModel):
    topic_id: int | None = None


@router.patch("/{tid}/items/{iid}")
def mover_item(tid: int, iid: int, body: MoveIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    _t, _m = _turma(db, tid, user, lead=True)
    it = _get(db, tid, iid)
    it.topic_id = _topic_ok(db, tid, body.topic_id)
    db.commit()
    return _item_out(db, it, user.id)


# ---------- Tarefa: criar, entregar, cancelar, abrir arquivo de entrega ----------
class TarefaIn(BaseModel):
    title: str = Field(max_length=300)
    inst: str = Field(default="", max_length=4000)
    due: datetime | None = None  # com fuso (o navegador manda o horário local com o deslocamento)
    topic_id: int | None = None


@router.post("/{tid}/items/tarefa")
def criar_tarefa(tid: int, body: TarefaIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    t, _m = _turma(db, tid, user, lead=True)
    title = " ".join(body.title.split())
    if not title or len(title) > 200:
        raise HTTPException(422, "Dê um título de até 200 letras para a atividade.")
    due = None
    if body.due is not None:
        if body.due.tzinfo is None:
            raise HTTPException(422, "O prazo precisa ter o fuso do horário.")
        due = body.due.astimezone(timezone.utc)
        if due <= datetime.now(timezone.utc):
            raise HTTPException(422, "O prazo precisa ser no futuro.")
    it = _new_item(db, t, user, "tarefa", title, "Tarefa", {"inst": body.inst.strip()}, "", _topic_ok(db, tid, body.topic_id), kind="atv", due_at=due)
    return _item_out(db, it, user.id)


def _task(db: Session, tid: int, iid: int) -> TurmaItem:
    it = _get(db, tid, iid)
    if it.kind != "atv" or it.type != "tarefa":
        raise HTTPException(400, "Essa atividade não recebe entregas.")
    return it


MAX_SUB_FILES = 5
MAX_SUB_TEXT = 5000


@router.post("/{tid}/items/{iid}/submission")
async def entregar(tid: int, iid: int, text: str = Form(""), files: list[UploadFile] = File(default=[]), user: User = Depends(current_user), db: Session = Depends(get_db)):
    _t, m = _turma(db, tid, user)
    if m.role != "membro":
        raise HTTPException(403, "Líderes não entregam trabalhos: quem entrega são os membros.")
    it = _task(db, tid, iid)
    if db.get(TurmaSubmission, (iid, user.id)) is not None:
        raise HTTPException(409, "Você já entregou. Cancele a entrega para entregar de novo.")
    text = text.strip()
    if len(text) > MAX_SUB_TEXT:
        raise HTTPException(422, f"O texto passa do limite de {MAX_SUB_TEXT} letras.")
    files = [f for f in files if f.filename]
    if not text and not files:
        raise HTTPException(422, "Escreva um texto ou anexe um arquivo para entregar.")
    if len(files) > MAX_SUB_FILES:
        raise HTTPException(422, f"Dá para entregar até {MAX_SUB_FILES} arquivos.")
    _limit("upload", user.id, 20, 600)
    saved: list[dict] = []
    try:
        for f in files:
            data = await f.read(MAX_FILE + 1)
            if len(data) > MAX_FILE:
                raise HTTPException(413, "Um arquivo passa do limite de 25 MB.")
            if not data:
                raise HTTPException(422, "Um dos arquivos está vazio.")
            name = re.sub(r"[\\/\x00-\x1f]", "", (f.filename or "arquivo").split("/")[-1].split("\\")[-1]).strip() or "arquivo"
            _kind, ext, _mime = _check_file(name, data)
            stored = secrets.token_hex(16) + "." + ext
            storage.store.put(fkey(stored), data, _mime)
            saved.append({"stored": stored, "name": name, "ext": ext, "size": len(data)})
        db.add(TurmaSubmission(item_id=iid, user_id=user.id, text=text, files_json=json.dumps(saved)))
        db.commit()
    except Exception:
        for f in saved:
            fdel(f["stored"])
        db.rollback()
        raise
    return _sub_out(it, db.get(TurmaSubmission, (iid, user.id)))


@router.delete("/{tid}/items/{iid}/submission")
def cancelar_entrega(tid: int, iid: int, user: User = Depends(current_user), db: Session = Depends(get_db)):
    _turma(db, tid, user)
    it = _task(db, tid, iid)
    if db.get(TurmaSubmission, (iid, user.id)) is None:
        raise HTTPException(404, "Você ainda não entregou.")
    _drop_subs(db, (TurmaSubmission.item_id == iid) & (TurmaSubmission.user_id == user.id))
    db.commit()
    return _sub_out(it, None)


@router.get("/{tid}/items/{iid}/submissions/{uid}/files/{n}/open")
def abrir_entrega(tid: int, iid: int, uid: int, n: int, user: User = Depends(current_user), db: Session = Depends(get_db)):
    """Quem entregou abre o próprio arquivo; líderes abrem o de qualquer aluno. Ninguém mais."""
    _t, m = _turma(db, tid, user)
    _task(db, tid, iid)
    if uid != user.id and m.role not in LEAD:
        raise HTTPException(403, "Só líderes veem a entrega dos outros.")
    sub = db.get(TurmaSubmission, (iid, uid))
    fl = json.loads(sub.files_json or "[]") if sub else []
    if not sub or not 0 <= n < len(fl):
        raise HTTPException(404, "Arquivo não encontrado.")
    tok = jwt.encode({"t": "ts", "i": iid, "u": uid, "n": n, "exp": datetime.now(timezone.utc) + timedelta(minutes=10)}, settings.secret_key, algorithm=ALGO)
    return {"url": "/api/turmas/file/" + tok, "external": False}
