"""Revisão espaçada no estilo SM-2, com 4 notas: 0 Errei, 1 Difícil, 2 Bom, 3 Fácil."""
from datetime import datetime, timedelta, timezone

from .models import Flashcard

RATINGS = {0: "Errei", 1: "Difícil", 2: "Bom", 3: "Fácil"}


def apply_review(card: Flashcard, rating: int, now: datetime | None = None) -> Flashcard:
    if rating not in RATINGS:
        raise ValueError("nota inválida")
    now = now or datetime.now(timezone.utc)
    if rating == 0:
        card.lapses += 1
        card.reps = 0
        card.interval_days = 0
        card.ease = max(1.3, card.ease - 0.2)
        card.due = now + timedelta(minutes=10)
    else:
        if card.reps == 0:
            interval = {1: 1, 2: 1, 3: 3}[rating]
        elif card.reps == 1:
            interval = {1: 2, 2: 4, 3: 6}[rating]
        else:
            factor = {1: 1.2, 2: card.ease, 3: card.ease * 1.3}[rating]
            interval = max(card.interval_days + 1, round(card.interval_days * factor))
        if rating == 1:
            card.ease = max(1.3, card.ease - 0.15)
        elif rating == 3:
            card.ease = card.ease + 0.1
        card.reps += 1
        card.interval_days = interval
        card.due = now + timedelta(days=interval)
    card.last_review = now
    return card


def preview_intervals(card: Flashcard) -> dict[int, str]:
    """Texto de quando o cartão voltaria para cada nota (para os botões)."""
    out = {}
    for r in RATINGS:
        c = Flashcard(ease=card.ease, interval_days=card.interval_days, reps=card.reps, lapses=card.lapses)
        base = datetime(2000, 1, 1, tzinfo=timezone.utc)
        apply_review(c, r, base)
        delta = c.due - base
        out[r] = "10 min" if delta < timedelta(hours=1) else f"{delta.days} d"
    return out
