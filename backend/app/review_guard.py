"""Nota de revisão sem "somar" quando a pessoa clica de novo no mesmo cartão.

Antes de cada nota, guardamos como o cartão estava. Se a pessoa volta e dá outra nota no mesmo cartão
antes dele vencer de novo, a nota nova TROCA a anterior (parte do estado guardado) em vez de empilhar:
clicar Fácil 5 vezes seguidas dá o mesmo resultado que clicar Fácil uma vez.

Exceção: depois de um "Errei" (o cartão volta em 10 min), a próxima nota é uma revisão de verdade,
como na fila da sessão ("Revisar agora mesmo").

Vale para os cartões (matérias e Palavras do Inglês, kind="c") e para as frases do Inglês (kind="s").
"""
import json
from datetime import datetime, timezone
from types import SimpleNamespace

from sqlalchemy import DateTime, Integer, String, Text, delete, select, update
from sqlalchemy.orm import Mapped, Session, mapped_column

from . import srs
from .db import Base
from .models import AppSetting

FIELDS = ("ease", "interval_days", "reps", "lapses")


class SrsUndo(Base):
    """Como o cartão estava antes da última nota (uma linha por cartão)."""
    __tablename__ = "srs_undo"
    kind: Mapped[str] = mapped_column(String(2), primary_key=True)  # c = cartão | s = frase do Inglês
    card_id: Mapped[int] = mapped_column(Integer, primary_key=True)
    rating: Mapped[int] = mapped_column(Integer, default=-1)  # nota dada por último
    state_json: Mapped[str] = mapped_column(Text, default="{}")
    at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


def _aware(d: datetime | None) -> datetime | None:
    return d if d is None or d.tzinfo else d.replace(tzinfo=timezone.utc)


def _state(c) -> dict:
    return {**{f: getattr(c, f) for f in FIELDS}, "due": _aware(c.due).isoformat() if c.due else None,
            "last_review": _aware(c.last_review).isoformat() if c.last_review else None}


def _restore(c, st: dict) -> None:
    for f in FIELDS:
        setattr(c, f, st[f])
    c.due = datetime.fromisoformat(st["due"]) if st.get("due") else datetime.now(timezone.utc)
    c.last_review = datetime.fromisoformat(st["last_review"]) if st.get("last_review") else None


def _is_fix(c, u: "SrsUndo | None", now: datetime) -> bool:
    """A nota nova corrige a anterior? (já tem nota, ainda não venceu e a última não foi Errei)."""
    return bool(u and c.last_review and c.due and _aware(c.due) > now and u.rating != 0)


class OfflineOp(Base):
    """Revisões feitas sem internet que já chegaram (para não contar duas vezes se o aparelho reenviar)."""
    __tablename__ = "offline_ops"
    op_id: Mapped[str] = mapped_column(String(40), primary_key=True)
    user_id: Mapped[int] = mapped_column(Integer, index=True)
    at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


MAX_OFFLINE_DAYS = 30


def when(c, at: datetime | None) -> datetime:
    """Hora em que a revisão aconteceu de verdade. Feita sem internet, ela chega depois com a hora do aparelho:
    vale essa hora, desde que não seja no futuro, não seja muito antiga e não venha antes da última revisão
    do cartão (se outro aparelho revisou depois, todas contam, na ordem em que chegaram)."""
    now = datetime.now(timezone.utc)
    if at is None:
        return now
    at = _aware(at)
    if at > now or (now - at).days > MAX_OFFLINE_DAYS:
        return now
    last = _aware(getattr(c, "last_review", None))
    return max(at, last) if last else at


def edited(item, request) -> None:
    """Edição de texto (cartão, questão, frase): vale a mais recente.
    Feita sem internet, chega depois com a hora do aparelho (cabeçalho X-Offline-At). Se o item foi mudado
    depois disso (em outro aparelho), a edição antiga não entra (409). Senão, anota a hora da edição."""
    from fastapi import HTTPException
    now = datetime.now(timezone.utc)
    raw = request.headers.get("x-offline-at") if request is not None else None
    at = None
    if raw:
        try:
            at = _aware(datetime.fromisoformat(raw.replace("Z", "+00:00")))
        except ValueError:
            at = None
    if at is None or at > now or (now - at).days > MAX_OFFLINE_DAYS:
        at = now
    last = _aware(getattr(item, "edited_at", None))
    if raw and last and last > at:
        raise HTTPException(409, "Isso foi mudado depois em outro aparelho: vale a mudança mais recente.")
    item.edited_at = at


def seen_op(db: Session, uid: int, op: str) -> bool:
    """True se essa revisão sem internet já tinha chegado antes; senão anota e devolve False."""
    if not op:
        return False
    if db.get(OfflineOp, op[:40]) is not None:
        return True
    db.add(OfflineOp(op_id=op[:40], user_id=uid, at=datetime.now(timezone.utc)))
    return False


def rate(db: Session, kind: str, c, rating: int, at: datetime | None = None) -> None:
    now = when(c, at)
    u = db.get(SrsUndo, (kind, c.id))
    if _is_fix(c, u, now):
        _restore(c, json.loads(u.state_json))  # volta para antes da nota anterior e aplica a nova no lugar
    else:
        if u is None:
            u = SrsUndo(kind=kind, card_id=c.id)
            db.add(u)
        u.state_json = json.dumps(_state(c))
    u.rating = rating
    u.at = now
    srs.apply_review(c, rating, now)


def undo_map(db: Session, kind: str, ids: list[int]) -> dict[int, "SrsUndo"]:
    if not ids:
        return {}
    return {u.card_id: u for u in db.scalars(select(SrsUndo).where(SrsUndo.kind == kind, SrsUndo.card_id.in_(ids)))}


def preview_base(c, u: "SrsUndo | None"):
    """Estado usado para os tempos dos botões: se a próxima nota vai corrigir a anterior, mostra a partir de antes dela."""
    if c is not None and _is_fix(c, u, datetime.now(timezone.utc)):
        st = json.loads(u.state_json)
        return SimpleNamespace(**{f: st[f] for f in FIELDS})
    return c


def run_fixes(db: Session) -> None:
    """Correções de dados que rodam uma vez só (marcadas em app_settings)."""
    _fix_reset(db)
    _fix_all_due(db)


def _fix_reset(db: Session) -> None:
    key = "fix.en_sent_reset_1"
    if db.get(AppSetting, key) is not None:
        return
    # As frases do Inglês somavam dias quando a pessoa voltava e clicava de novo.
    # Zera a revisão delas: todas voltam como se fossem para revisar hoje.
    from .english import EnSentCard
    db.execute(update(EnSentCard).values(ease=2.5, interval_days=0, reps=0, lapses=0, due=datetime.now(timezone.utc)))
    db.execute(delete(SrsUndo).where(SrsUndo.kind == "s"))
    db.add(AppSetting(name=key, value=datetime.now(timezone.utc).isoformat()))
    db.commit()


def _fix_all_due(db: Session) -> None:
    """Uma vez: TODAS as frases de todos os textos entram na revisão de hoje (pedido do Pedro, 08/11/2026).

    Frases que já tinham revisão voltam para o começo; as que nunca foram marcadas ganham revisão vencendo agora.
    """
    key = "fix.en_sent_all_due_1"
    if db.get(AppSetting, key) is not None:
        return
    from .english import EnSentCard
    from .models import EnSentence, EnText
    now = datetime.now(timezone.utc)
    db.execute(update(EnSentCard).values(ease=2.5, interval_days=0, reps=0, lapses=0, due=now))
    db.execute(delete(SrsUndo).where(SrsUndo.kind == "s"))
    have = {sid for (sid,) in db.execute(select(EnSentCard.sentence_id))}
    for sid, tid, uid in db.execute(select(EnSentence.id, EnSentence.text_id, EnText.user_id).join(EnText, EnText.id == EnSentence.text_id)):
        if sid not in have:
            db.add(EnSentCard(user_id=uid, sentence_id=sid, text_id=tid, ease=2.5, interval_days=0, reps=0, lapses=0, last_rating=-1, due=now))
    db.add(AppSetting(name=key, value=now.isoformat()))
    db.commit()
