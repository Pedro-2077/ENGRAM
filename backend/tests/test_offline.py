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


def test_edicao_offline_vale_a_mais_recente(client, auth):
    """Fase 3: edição feita sem internet chega com a hora do aparelho; se o cartão foi mudado depois, ela não entra."""
    c = _card(client, auth)
    antes = (datetime.now(timezone.utc) - timedelta(hours=2)).isoformat()
    # outro aparelho (com internet) mudou agora
    assert client.patch(f"/api/cards/{c['id']}", json={"front": "Mudado agora"}, headers=auth).status_code == 200
    # a edição antiga, feita sem internet há 2 h, chega depois: não entra
    h = {**auth, "X-Offline-At": antes, "X-Offline-Op": "ed-1"}
    r = client.patch(f"/api/cards/{c['id']}", json={"front": "Mudado sem internet"}, headers=h)
    assert r.status_code == 409 and "mais recente" in r.json()["detail"]
    assert client.get(f"/api/materias/{c['materia_id']}/cards", headers=auth).json()[0]["front"] == "Mudado agora"
    # a edição sem internet mais nova que a última entra
    later = (datetime.now(timezone.utc)).isoformat()
    r = client.patch(f"/api/cards/{c['id']}", json={"front": "Sem internet, mais nova"}, headers={**auth, "X-Offline-At": later, "X-Offline-Op": "ed-3"})
    assert r.status_code == 200 and r.json()["front"] == "Sem internet, mais nova"


def test_criar_offline_nao_duplica(client, auth):
    """O aparelho reenviou o mesmo "criar cartão" (a internet caiu antes da resposta): só um cartão."""
    m = client.post("/api/materias", json={"name": "BD"}, headers=auth).json()
    h = {**auth, "X-Offline-Op": "novo-1", "X-Offline-At": datetime.now(timezone.utc).isoformat()}
    a = client.post(f"/api/materias/{m['id']}/cards", json={"front": "F", "back": "V"}, headers=h)
    b = client.post(f"/api/materias/{m['id']}/cards", json={"front": "F", "back": "V"}, headers=h)
    assert a.status_code == 200 and b.status_code == 200 and b.json().get("dup")
    assert len(client.get(f"/api/materias/{m['id']}/cards", headers=auth).json()) == 1
