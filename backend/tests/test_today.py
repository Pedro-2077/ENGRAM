from datetime import datetime, timedelta, timezone

from tests.test_turma_items import PDF, files, mk, mk_tarefa, three, iso  # noqa: F401


def test_hoje_junta_materias_ingles_e_sequencia(client, auth):
    h = client.get("/api/today", headers=auth).json()
    assert h["materias"] == [] and h["mat_due"] == 0 and h["done_mat"] == 0 and h["streak"] == 0 and len(h["week"]) == 7 and h["tasks"] == []
    m = client.post("/api/materias", json={"name": "Banco de Dados", "color": 2}, headers=auth).json()
    url = f"/api/materias/{m['id']}/cards"
    c1 = client.post(url, json={"front": "O que é SQL?", "back": "Linguagem."}, headers=auth).json()
    client.post(url, json={"front": "O que é PK?", "back": "Chave."}, headers=auth)
    h = client.get("/api/today", headers=auth).json()
    assert h["mat_due"] == 2 and h["materias"][0] == {"id": m["id"], "name": "Banco de Dados", "color": 2, "cover": False, "due": 2, "cards": 2}
    client.post(f"/api/cards/{c1['id']}/review", json={"rating": 2}, headers=auth)
    h = client.get("/api/today", headers=auth).json()
    assert h["mat_due"] == 1 and h["done_mat"] == 1 and h["streak"] == 1 and h["week"][h["weekday"]] is True and h["next_due"]
    # Inglês: frase revisada conta como feita hoje e como dia de estudo
    t = client.post("/api/en/texts", json={"title": "Lição", "text": "One small step. Two big dogs."}, headers=auth).json()
    sid = client.get(f"/api/en/texts/{t['text']['id']}", headers=auth).json()["sentences"][0]["id"]
    client.post(f"/api/en/sentences/{sid}/rate", json={"rating": 0}, headers=auth)
    from app.db import SessionLocal
    from app.english import EnSentCard
    with SessionLocal() as db:
        c = db.query(EnSentCard).one()
        c.due = datetime.now(timezone.utc) - timedelta(minutes=1)
        db.commit()
    h = client.get("/api/today", headers=auth).json()
    assert h["en"]["texts"] == 1 and h["en"]["sentences_due"] == 1 and h["done_en"] == 1


def test_hoje_mostra_tarefas_pendentes(client, files):  # noqa: F811
    (ha, a), (hb, b), _ = three(client)
    tid = mk(client, ha, name="Banco de Dados", invite=[b["id"]])["id"]
    far = mk_tarefa(client, ha, tid, title="Depois", due=iso(days=5)).json()
    near = mk_tarefa(client, ha, tid, title="Lista 3", due=iso(days=1)).json()
    mk_tarefa(client, ha, tid, title="Sem prazo")
    ts = client.get("/api/today", headers=hb).json()["tasks"]
    assert [x["id"] for x in ts] == [near["id"], far["id"]] and ts[0]["turma"] == "Banco de Dados" and ts[0]["turma_id"] == tid
    assert client.get("/api/today", headers=ha).json()["tasks"] == []  # quem criou não entrega
    client.post(f"/api/turmas/{tid}/items/{near['id']}/submission", data={"text": "feito"}, headers=hb)
    assert [x["id"] for x in client.get("/api/today", headers=hb).json()["tasks"]] == [far["id"]]
