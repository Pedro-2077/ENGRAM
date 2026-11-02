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
from fastapi import APIRouter, Body, Depends, File, Form, HTTPException, UploadFile
from fastapi.responses import FileResponse
from jose import JWTError, jwt
from pydantic import BaseModel, Field
from pypdf import PdfReader
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from . import profiles
from .config import settings
from .db import get_db
from .media import TYPES as MEDIA_TYPES, sniff
from .models import Materia, Source, Turma, TurmaItem, TurmaPost, TurmaTopic, User
from .security import ALGO, current_user
from .turmas import FILES, LEAD, MAX_POST, _aware, _drop_items, _item_brief, _limit, _turma, _who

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


def _item_out(db: Session, it: TurmaItem, me_id: int) -> dict:
    return {**_item_brief(it), "who": _who_of(db, it.user_id), "at": _aware(it.created_at).isoformat(), "mine": it.user_id == me_id, "topic_id": it.topic_id}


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


def _new_item(db: Session, t: Turma, user: User, type_: str, title: str, meta: str, data: dict, message: str, topic_id: int | None = None) -> TurmaItem:
    if (db.scalar(select(func.count()).select_from(TurmaItem).where(TurmaItem.turma_id == t.id)) or 0) >= MAX_ITEMS:
        raise HTTPException(409, f"A turma chegou ao limite de {MAX_ITEMS} materiais.")
    it = TurmaItem(turma_id=t.id, user_id=user.id, kind="mat", type=type_, title=title[:255], meta=meta[:120], data_json=json.dumps(data), topic_id=topic_id)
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
    return {"topics": _topics_out(db, tid), "items": [_item_out(db, it, user.id) for it in rows]}


@router.get("/{tid}/items/{iid}")
def detalhe(tid: int, iid: int, user: User = Depends(current_user), db: Session = Depends(get_db)):
    _turma(db, tid, user)
    it = _get(db, tid, iid)
    d = json.loads(it.data_json or "{}")
    out = _item_out(db, it, user.id)
    if it.type == "link":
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
    FILES.mkdir(parents=True, exist_ok=True)
    stored = secrets.token_hex(16) + "." + ext
    (FILES / stored).write_bytes(data)
    try:
        it = _new_item(db, t, user, kind, name, f"{LABEL[kind]} · {_fmt_size(len(data))}", {"stored": stored, "name": name, "ext": ext, "size": len(data)}, message, topic)
    except Exception:
        (FILES / stored).unlink(missing_ok=True)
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
def arquivo(token: str, db: Session = Depends(get_db)):
    try:
        claims = jwt.decode(token, settings.secret_key, algorithms=[ALGO])
    except JWTError:
        raise HTTPException(404, "Esse link venceu. Abra o material de novo.")
    it = db.get(TurmaItem, int(claims.get("i", 0))) if claims.get("t") == "tf" else None
    d = json.loads(it.data_json or "{}") if it else {}
    stored = d.get("stored", "")
    p = FILES / stored if re.fullmatch(r"[0-9a-f]{32}\.[a-z0-9]{2,5}", stored) else None
    if not it or not p or not p.exists():
        raise HTTPException(404, "Arquivo não encontrado.")
    mime = EXT.get(d.get("ext", ""), (None, "application/octet-stream"))[1]
    if d.get("ext") in MEDIA_TYPES:
        mime = MEDIA_TYPES[d["ext"]][1]
    disp = "inline" if it.type in INLINE else "attachment"
    return FileResponse(p, media_type=mime, content_disposition_type=disp, filename=d.get("name") or "arquivo",
                        headers={"X-Content-Type-Options": "nosniff", "Cache-Control": "private, max-age=300"})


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
    p = FILES / d.get("stored", "x")
    if not p.exists():
        raise HTTPException(404, "O arquivo desse material não está mais no servidor.")
    try:
        text = "\n\n".join((pg.extract_text() or "") for pg in PdfReader(io.BytesIO(p.read_bytes())).pages)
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
