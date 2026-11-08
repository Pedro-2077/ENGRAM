"""Tela Hoje: tudo o que venceu hoje numa chamada só.

Junta os cartões das matérias, as palavras e as frases do Inglês, as atividades das Turmas com prazo,
quantos já foram feitos hoje e a sequência de dias.
"""
from datetime import datetime, time, timedelta, timezone

from fastapi import APIRouter, Depends
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from . import models
from .db import get_db
from .english import EnSentCard
from .models import EnText, Flashcard, Materia, StudyDay, User
from .profiles import TZ, streak, today
from .security import current_user

router = APIRouter(prefix="/api")


def _iso(d: datetime | None) -> str | None:
    if d is None:
        return None
    return (d if d.tzinfo else d.replace(tzinfo=timezone.utc)).isoformat()


def _tasks(db: Session, uid: int, now: datetime) -> list[dict]:
    """Atividades com prazo das turmas em que a pessoa está, que ela ainda não entregou (as mais perto primeiro).

    Depende das atividades das Turmas (prazo e entrega). Enquanto elas não existirem no banco, volta vazio.
    """
    Item, Turma, Member = models.TurmaItem, models.Turma, models.TurmaMember
    Sub = getattr(models, "TurmaSubmission", None)
    if not hasattr(Item, "due_at") or Sub is None:
        return []
    q = (select(Item, Turma)
         .join(Turma, Turma.id == Item.turma_id)
         .join(Member, (Member.turma_id == Item.turma_id) & (Member.user_id == uid) & (Member.status == "ativo"))
         .where(Item.kind == "atv", Item.due_at.isnot(None), Item.user_id != uid, Item.due_at >= now - timedelta(days=3))
         .where(~select(Sub.item_id).where(Sub.item_id == Item.id, Sub.user_id == uid).exists())
         .order_by(Item.due_at).limit(8))
    out = []
    for it, t in db.execute(q).all():
        out.append(dict(id=it.id, turma_id=t.id, turma=t.name, color=t.color, title=it.title or "Atividade",
                        type=it.type, due_at=_iso(it.due_at)))
    return out


@router.get("/today")
def today_view(db: Session = Depends(get_db), user: User = Depends(current_user)):
    now = datetime.now(timezone.utc)
    d0 = today()
    start = datetime.combine(d0, time.min, tzinfo=TZ).astimezone(timezone.utc)  # começo do dia em Brasília

    cnt = lambda model, *w: db.scalar(select(func.count()).select_from(model).where(*w)) or 0  # noqa: E731
    mine_card = (Flashcard.user_id == user.id)

    # matérias: cartões que venceram (o cartão pode estar na matéria direto ou numa fonte dela)
    mats = db.scalars(select(Materia).where(Materia.user_id == user.id).order_by(Materia.created_at)).all()
    due_by: dict[int, int] = {}
    all_by: dict[int, int] = {}
    rows = db.execute(select(Flashcard.materia_id, models.Source.materia_id, Flashcard.due)
                      .outerjoin(models.Source, models.Source.id == Flashcard.source_id)
                      .where(mine_card, Flashcard.deck != "en")).all()
    loose = 0
    for cm, sm, due in rows:
        mid = cm or sm
        late = (due if due.tzinfo else due.replace(tzinfo=timezone.utc)) <= now
        if not mid:
            loose += 1 if late else 0
            continue
        all_by[mid] = all_by.get(mid, 0) + 1
        if late:
            due_by[mid] = due_by.get(mid, 0) + 1
    materias = [dict(id=m.id, name=m.name, color=m.color, cover=bool(m.cover), due=due_by.get(m.id, 0), cards=all_by.get(m.id, 0))
                for m in mats if all_by.get(m.id)]
    mat_due = sum(due_by.values()) + loose

    words_due = cnt(Flashcard, mine_card, Flashcard.deck == "en", Flashcard.due <= now)
    words_all = cnt(Flashcard, mine_card, Flashcard.deck == "en")
    sent_due = cnt(EnSentCard, EnSentCard.user_id == user.id, EnSentCard.due <= now)
    texts = cnt(EnText, EnText.user_id == user.id)

    done_mat = cnt(Flashcard, mine_card, Flashcard.deck != "en", Flashcard.last_review >= start)
    done_en = cnt(Flashcard, mine_card, Flashcard.deck == "en", Flashcard.last_review >= start) \
        + cnt(EnSentCard, EnSentCard.user_id == user.id, EnSentCard.last_review >= start)

    nxt = [x for x in (db.scalar(select(func.min(Flashcard.due)).where(mine_card, Flashcard.due > now)),
                       db.scalar(select(func.min(EnSentCard.due)).where(EnSentCard.user_id == user.id, EnSentCard.due > now))) if x]

    monday = d0 - timedelta(days=d0.weekday())
    days = {d for (d,) in db.query(StudyDay.day).filter(StudyDay.user_id == user.id, StudyDay.day >= monday)}

    # caderno de erros: questões erradas que ainda não foram dominadas, por matéria
    errs: dict[int, int] = {}
    for qm, sm in db.execute(select(models.Question.materia_id, models.Source.materia_id)
                             .outerjoin(models.Source, models.Source.id == models.Question.source_id)
                             .where(models.Question.user_id == user.id, models.Question.in_notebook.is_(True))).all():
        k = qm or sm or 0
        errs[k] = errs.get(k, 0) + 1
    names = {m.id: m.name for m in mats}
    errors = [dict(materia_id=k or None, name=names.get(k, ""), n=v) for k, v in sorted(errs.items(), key=lambda x: -x[1])]

    return dict(
        errors=errors,
        materias=materias, mat_due=mat_due, loose_due=loose,
        en=dict(texts=texts, words=words_all, words_due=words_due, sentences_due=sent_due),
        done_mat=done_mat, done_en=done_en,
        next_due=_iso(min((x if x.tzinfo else x.replace(tzinfo=timezone.utc)) for x in nxt)) if nxt else None,
        streak=streak(db, user.id), week=[(monday + timedelta(days=i)) in days for i in range(7)], weekday=d0.weekday(),
        tasks=_tasks(db, user.id, now),
        sources=cnt(models.Source, models.Source.user_id == user.id),
    )
