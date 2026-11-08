from datetime import datetime, timedelta, timezone


def _days(card):
    due = datetime.fromisoformat(card["due"].replace("Z", "+00:00"))
    due = due if due.tzinfo else due.replace(tzinfo=timezone.utc)
    return round((due - datetime.now(timezone.utc)).total_seconds() / 86400)


def test_clicar_de_novo_troca_a_nota_e_nao_soma(client, auth):
    m = client.post("/api/materias", json={"name": "Banco"}, headers=auth).json()
    c = client.post(f"/api/materias/{m['id']}/cards", json={"front": "SQL?", "back": "Linguagem."}, headers=auth).json()
    url = f"/api/cards/{c['id']}/review"
    for _ in range(5):
        r = client.post(url, json={"rating": 3}, headers=auth).json()
    assert _days(r) == 3 and r["reps"] == 1  # 5 vezes Fácil = 1 vez Fácil
    r = client.post(url, json={"rating": 1}, headers=auth).json()
    assert _days(r) == 1 and r["reps"] == 1  # Difícil troca o Fácil
    # depois de vencer, a próxima nota é revisão nova (soma)
    from app.db import SessionLocal
    from app.models import Flashcard
    with SessionLocal() as db:
        f = db.get(Flashcard, c["id"])
        f.due = datetime.now(timezone.utc) - timedelta(minutes=1)
        db.commit()
    r = client.post(url, json={"rating": 2}, headers=auth).json()
    assert r["reps"] == 2 and _days(r) == 4
    # Errei e depois Bom (o "Revisar agora mesmo") vale como revisão de verdade
    client.post(url, json={"rating": 0}, headers=auth)
    r = client.post(url, json={"rating": 2}, headers=auth).json()
    assert r["reps"] == 1 and _days(r) == 1


def test_frase_clicada_de_novo_nao_soma_e_reset(client, auth):
    t = client.post("/api/en/texts", json={"title": "L", "text": "One small step. Two big dogs."}, headers=auth).json()
    tid = t["text"]["id"]
    sid = client.get(f"/api/en/texts/{tid}", headers=auth).json()["sentences"][0]["id"]
    for _ in range(4):
        r = client.post(f"/api/en/sentences/{sid}/rate", json={"rating": 3}, headers=auth).json()
    assert r["back"] == "3 d" and r["intervals"]["3"] == "3 d"  # os botões mostram como se fosse a primeira nota
    cards = client.get(f"/api/en/texts/{tid}/cards", headers=auth).json()
    assert cards[str(sid)]["intervals"] == {"0": "10 min", "1": "1 d", "2": "1 d", "3": "3 d"}
    # correção única: todas as frases voltam para revisar hoje
    from app.db import SessionLocal
    from app.models import AppSetting
    from app import review_guard
    with SessionLocal() as db:
        db.query(AppSetting).filter(AppSetting.name == "fix.en_sent_reset_1").delete()
        db.commit()
        review_guard.run_fixes(db)
    assert client.get("/api/en/review/count", headers=auth).json()["due"] == 2  # banco de teste novo: as duas correções rodam


def test_todas_as_frases_entram_na_revisao(client, auth):
    client.post("/api/en/texts", json={"title": "A", "text": "One small step. Two big dogs."}, headers=auth)
    client.post("/api/en/texts", json={"title": "B", "text": "Three red cars."}, headers=auth)
    assert client.get("/api/en/review/count", headers=auth).json()["due"] == 0
    from app.db import SessionLocal
    from app.models import AppSetting
    from app import review_guard
    with SessionLocal() as db:
        db.query(AppSetting).filter(AppSetting.name == "fix.en_sent_all_due_1").delete()
        db.commit()
        review_guard.run_fixes(db)
        review_guard.run_fixes(db)  # só roda uma vez
    assert client.get("/api/en/review/count", headers=auth).json()["due"] == 3
