"""Perfil: @usuário, código de amigo, personagem, sequência de estudo."""
import json
import re
import secrets
from datetime import date, datetime, timedelta, timezone

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from .models import Attempt, EssayAttempt, Flashcard, StudyDay, User

TZ = timezone(timedelta(hours=-3))  # horário de Brasília: o "dia" da sequência
USERNAME_RE = re.compile(r"^[a-z0-9_.]{3,20}$")
RESERVED = {"admin", "engram", "suporte", "support", "root", "sistema", "api", "me", "voce"}
CODE_ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ"  # sem 0/O, 1/I/L
DEFAULT_AVATAR = {"f": 1, "h": 2, "g": 1, "m": 1, "b": 1}
AVATAR_MAX = {"f": 1, "h": 9, "g": 5, "m": 6, "b": 6}


def today() -> date:
    return datetime.now(TZ).date()


def new_friend_code(db: Session) -> str:
    while True:
        code = "ENG-" + "".join(secrets.choice(CODE_ALPHABET) for _ in range(5))
        if not db.scalar(select(User.id).where(User.friend_code == code)):
            return code


def username_state(db: Session, u: str, mine: str | None = None) -> str:
    """free | mine | taken | short | bad (reservado conta como em uso)."""
    u = (u or "").strip().lower()
    if mine and u == mine:
        return "mine"
    if len(u) < 3:
        return "short"
    if not USERNAME_RE.match(u):
        return "bad"
    if u in RESERVED or db.scalar(select(User.id).where(User.username == u)):
        return "taken"
    return "free"


def suggestions(db: Session, u: str) -> list[str]:
    out = []
    base = (u or "estudante")[:17]
    for i in (secrets.randbelow(90) + 10 for _ in range(6)):
        cand = f"{base}{i}"
        if USERNAME_RE.match(cand) and username_state(db, cand) == "free" and cand not in out:
            out.append(cand)
        if len(out) == 2:
            break
    return out


def avatar_of(u: User) -> dict:
    try:
        a = json.loads(u.avatar_json or "{}")
    except ValueError:
        a = {}
    return {k: (a.get(k) if isinstance(a.get(k), int) and 1 <= a.get(k) <= AVATAR_MAX[k] else DEFAULT_AVATAR[k]) for k in AVATAR_MAX}


def valid_avatar(a: dict) -> bool:
    return set(a) == set(AVATAR_MAX) and all(isinstance(a[k], int) and not isinstance(a[k], bool) and 1 <= a[k] <= AVATAR_MAX[k] for k in a)


def touch_day(db: Session, uid: int, when: datetime | None = None) -> None:
    d = (when.astimezone(TZ) if when else datetime.now(TZ)).date()
    if db.get(StudyDay, (uid, d)) is None:
        db.add(StudyDay(user_id=uid, day=d))


def backfill_days(db: Session) -> None:
    """Uma vez: dias de estudo que já existiam (tentativas, dissertativas e a última revisão de cada cartão)."""
    if db.query(StudyDay).first() is not None:
        return
    seen: set[tuple[int, date]] = set()
    for model in (Attempt, EssayAttempt):
        for uid, at in db.query(model.user_id, model.created_at).all():
            seen.add((uid, (at if at.tzinfo else at.replace(tzinfo=timezone.utc)).astimezone(TZ).date()))
    for uid, at in db.query(Flashcard.user_id, Flashcard.last_review).filter(Flashcard.last_review.isnot(None)).all():
        seen.add((uid, (at if at.tzinfo else at.replace(tzinfo=timezone.utc)).astimezone(TZ).date()))
    for uid, d in seen:
        db.add(StudyDay(user_id=uid, day=d))
    db.commit()


def streak(db: Session, uid: int) -> int:
    days = {d for (d,) in db.query(StudyDay.day).filter(StudyDay.user_id == uid)}
    d = today()
    if d not in days:
        d -= timedelta(days=1)  # ainda não estudou hoje: a sequência de ontem segue viva
    n = 0
    while d in days:
        n += 1
        d -= timedelta(days=1)
    return n


def stats(db: Session, uid: int) -> dict:
    reviews = (db.scalar(select(func.coalesce(func.sum(Flashcard.reps), 0)).where(Flashcard.user_id == uid)) or 0) \
        + (db.scalar(select(func.count()).select_from(Attempt).where(Attempt.user_id == uid)) or 0)
    topics = db.scalar(select(func.count(func.distinct(Flashcard.topic))).where(Flashcard.user_id == uid, Flashcard.reps > 0, Flashcard.topic != "")) or 0
    return {"streak": streak(db, uid), "reviews": int(reviews), "topics": int(topics)}


def public(db: Session, u: User) -> dict:
    return {"id": u.id, "name": u.display_name or u.username, "username": u.username, "avatar": avatar_of(u), "streak": streak(db, u.id)}


# Todo registro de estudo (resposta de questão, dissertativa, revisão de cartão) marca o dia da sequência.
from sqlalchemy import event, inspect as _inspect  # noqa: E402
from sqlalchemy.orm import Session as _Session  # noqa: E402


@event.listens_for(_Session, "before_flush")
def _mark_study_days(session, _ctx, _instances):
    seen = {(o.user_id, o.day) for o in session.new if isinstance(o, StudyDay)}
    uids = set()
    for o in list(session.new):
        if isinstance(o, (Attempt, EssayAttempt)):
            uids.add(o.user_id)
    for o in list(session.dirty):
        if isinstance(o, Flashcard) and _inspect(o).attrs.last_review.history.has_changes():
            uids.add(o.user_id)
    if not uids:
        return
    d = today()
    with session.no_autoflush:
        for uid in uids:
            if (uid, d) not in seen and session.get(StudyDay, (uid, d)) is None:
                session.add(StudyDay(user_id=uid, day=d))
