"""Imagens e áudios dos cartões. O arquivo fica no depósito (storage.py: pasta no PC, nuvem no servidor) e é servido por um id impossível de adivinhar
mais uma assinatura que vence (o link só chega ao dono, junto com os cartões dele, e para de valer em 1 a 2 dias)."""
import hashlib
import hmac
import json
import secrets
import time

from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, Response, UploadFile
from sqlalchemy import select
from sqlalchemy.orm import Session

from .config import settings
from .db import get_db
from .models import Flashcard, Media, User
from .security import current_user
from . import storage

router = APIRouter(prefix="/api")


def key(m) -> str:
    """Etiqueta fixa do arquivo no depósito."""
    return f"{m.id}.{m.ext}"


def save(mid: str, ext: str, data: bytes) -> None:
    storage.store.put(f"{mid}.{ext}", data, TYPES[ext][1])
MAX = {"img": 5 * 1024 * 1024, "aud": 10 * 1024 * 1024}
TYPES = {
    "png": ("img", "image/png"), "jpg": ("img", "image/jpeg"), "gif": ("img", "image/gif"), "webp": ("img", "image/webp"),
    "mp3": ("aud", "audio/mpeg"), "m4a": ("aud", "audio/mp4"), "wav": ("aud", "audio/wav"), "ogg": ("aud", "audio/ogg"), "webm": ("aud", "audio/webm"),
}


def sniff(b: bytes) -> str | None:
    """Tipo real pelo começo do arquivo (não confia no nome nem no navegador)."""
    if b.startswith(b"\x89PNG\r\n\x1a\n"):
        return "png"
    if b.startswith(b"\xff\xd8\xff"):
        return "jpg"
    if b[:6] in (b"GIF87a", b"GIF89a"):
        return "gif"
    if b[:4] == b"RIFF" and b[8:12] == b"WEBP":
        return "webp"
    if b[:4] == b"RIFF" and b[8:12] == b"WAVE":
        return "wav"
    if b.startswith(b"OggS"):
        return "ogg"
    if b.startswith(b"\x1a\x45\xdf\xa3"):
        return "webm"
    if b.startswith(b"ID3") or (len(b) > 1 and b[0] == 0xFF and (b[1] & 0xE0) == 0xE0):
        return "mp3"
    if b[4:8] == b"ftyp":
        return "m4a"
    return None


DAY = 86400


def _sig(mid: str, day: int) -> str:
    return hmac.new(settings.secret_key.encode(), f"media:{mid}:{day}".encode(), hashlib.sha256).hexdigest()[:32]


def url(mid: str) -> str:
    """Link assinado. Fica igual o dia todo (o navegador guarda em cache) e vale até o fim do dia seguinte."""
    day = int(time.time() // DAY)
    return f"/api/media/{mid}?k={day}.{_sig(mid, day)}"


def _ok(mid: str, k: str) -> bool:
    day, _, sig = (k or "").partition(".")
    if not day.isdigit() or int(time.time() // DAY) - int(day) not in (0, 1):
        return False
    return hmac.compare_digest(sig, _sig(mid, int(day)))


@router.post("/media")
async def upload(kind: str = Form(...), file: UploadFile = File(...), db: Session = Depends(get_db), user: User = Depends(current_user)):
    if kind not in MAX:
        raise HTTPException(422, "Tipo de arquivo inválido.")
    data = await file.read(MAX[kind] + 1)
    mb = MAX[kind] // (1024 * 1024)
    if len(data) > MAX[kind]:
        raise HTTPException(413, f"O arquivo passa do limite de {mb} MB.")
    ext = sniff(data[:64])
    if not ext or TYPES[ext][0] != kind:
        raise HTTPException(415, "Use PNG, JPG, GIF ou WEBP." if kind == "img" else "Use MP3, M4A, WAV, OGG ou WEBM.")
    mid = secrets.token_hex(16)
    save(mid, ext, data)
    db.add(Media(id=mid, user_id=user.id, kind=kind, ext=ext, size=len(data)))
    db.commit()
    return {"id": mid, "url": url(mid), "kind": kind}


@router.get("/media/{mid}")
def get_media(mid: str, k: str = Query(""), via: str = Query(""), db: Session = Depends(get_db)):
    """via=app: o próprio servidor entrega os bytes (para quando o app lê o arquivo por código, ex.: marcar
    palavras no áudio; ir direto ao depósito, outro endereço, o navegador bloquearia). Sem via: ticket para o depósito."""
    ok = len(mid) == 32 and mid.isalnum() and _ok(mid, k)
    m = db.get(Media, mid) if ok else None
    if m and via == "app":
        data = storage.store.get(key(m))
        if data is None:
            raise HTTPException(404, "Arquivo não encontrado.")
        return Response(data, media_type=TYPES[m.ext][1], headers={"Cache-Control": "private, max-age=3600", "X-Content-Type-Options": "nosniff"})
    r = storage.store.response(key(m), TYPES[m.ext][1], cache="private, max-age=172800") if m else None
    if r is None:
        raise HTTPException(404, "Arquivo não encontrado.")
    return r


def check(db: Session, user: User, media: dict) -> dict:
    """Só aceita mídia do próprio usuário e do tipo certo para cada lado."""
    out = {}
    for k, v in (media or {}).items():
        if k not in ("img_f", "img_b", "aud_f", "aud_b") or not v:
            continue
        m = db.get(Media, str(v))
        if not m or m.user_id != user.id or m.kind != k[:3]:
            raise HTTPException(422, "Arquivo do cartão não encontrado. Envie de novo.")
        out[k] = m.id
    return out


def drop_unused(db: Session, ids: set[str]) -> None:
    """Apaga arquivos que nenhum cartão usa mais."""
    if not ids:
        return
    used = set()
    for (mj,) in db.execute(select(Flashcard.media_json).where(Flashcard.media_json.contains('"'))):
        for v in json.loads(mj or "{}").values():
            used.add(v)
    from .models import EnAudio, EnSentence, EnText
    used |= {a for (a,) in db.execute(select(EnSentence.aud).where(EnSentence.aud.in_(ids)))}
    used |= {a for (a,) in db.execute(select(EnAudio.media_id).where(EnAudio.media_id.in_(ids)))}
    for mid in ids - used:  # guardado para o Desfazer de juntar/dividir/apagar frase
        if db.scalar(select(EnText.id).where(EnText.undo_json.contains(mid)).limit(1)):
            used.add(mid)
    for mid in ids - used:
        m = db.get(Media, mid)
        if m:
            storage.store.delete(key(m))
            db.delete(m)
    db.commit()


def drop_user(db: Session, uid: int) -> None:
    from .turmas import drop_user_turmas
    drop_user_turmas(db, uid)
    for m in db.scalars(select(Media).where(Media.user_id == uid)).all():
        storage.store.delete(key(m))
