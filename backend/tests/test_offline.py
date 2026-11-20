"""Revisões feitas sem internet: chegam depois com a hora do aparelho e não contam duas vezes."""
from datetime import datetime, timedelta, timezone


def _card(client, auth):
    m = client.post("/api/materias", json={"name": "SO"}, headers=auth).json()
    return client.post(f"/api/materias/{m['id']}/cards", json={"front": "O que é processo?", "back": "Programa em execução"}, headers=auth).json()


def test_revisao_offline_usa_a_hora_do_aparelho(client, auth):
    c = _card(client, auth)
    quando = datetime.now(timezone.utc) - timedelta(hours=3)
    r = client.post(f"/api/cards/{c['id']}/review", json={"rating": 2, "at": quando.isoformat(), "op": "op-1"}, headers=auth)
    assert r.status_code == 200, r.text
    from app.db import SessionLocal
    from app.models import Flashcard
    with SessionLocal() as db:
        f = db.get(Flashcard, c["id"])
        lr = f.last_review if f.last_review.tzinfo else f.last_review.replace(tzinfo=timezone.utc)
        assert abs((lr - quando).total_seconds()) < 2  # contou na hora em que revisou, não na hora em que subiu
        reps = f.reps
    # o aparelho reenviou a mesma revisão (a internet caiu antes da resposta): não soma de novo
    r2 = client.post(f"/api/cards/{c['id']}/review", json={"rating": 2, "at": quando.isoformat(), "op": "op-1"}, headers=auth)
    assert r2.status_code == 200
    with SessionLocal() as db:
        assert db.get(Flashcard, c["id"]).reps == reps


def test_hora_no_futuro_ou_muito_antiga_vira_agora(client, auth):
    c = _card(client, auth)
    fut = datetime.now(timezone.utc) + timedelta(days=2)
    client.post(f"/api/cards/{c['id']}/review", json={"rating": 2, "at": fut.isoformat(), "op": "op-f"}, headers=auth)
    from app.db import SessionLocal
    from app.models import Flashcard
    with SessionLocal() as db:
        f = db.get(Flashcard, c["id"])
        lr = f.last_review if f.last_review.tzinfo else f.last_review.replace(tzinfo=timezone.utc)
        assert abs((lr - datetime.now(timezone.utc)).total_seconds()) < 60
