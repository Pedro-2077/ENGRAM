from datetime import datetime, timedelta, timezone

from app import turmas as tm
from app.db import SessionLocal
from app.models import Turma, TurmaMember, User


def reg(client, name, un, email):
    r = client.post("/api/auth/register", json={"name": name, "username": un, "email": email, "password": "segredo-bem-longo"})
    assert r.status_code == 200, r.text
    return {"Authorization": "Bearer " + r.json()["token"]}, r.json()["user"]


def mk(client, h, name="Banco de Dados · 5º período", **kw):
    r = client.post("/api/turmas", json={"name": name, "kind": "materia", "color": 2, "pat": 3, **kw}, headers=h)
    assert r.status_code == 200, r.text
    return r.json()


def three(client):
    tm._hits.clear()
    ha, a = reg(client, "Ana", "ana", "a@x.com")
    hb, b = reg(client, "Bruno", "bruno", "b@x.com")
    hc, c = reg(client, "Carla", "carla", "c@x.com")
    return (ha, a), (hb, b), (hc, c)


def test_criar_lista_e_convidar_amigos(client):
    (ha, a), (hb, b), (hc, c) = three(client)
    t = mk(client, ha, invite=[b["id"]])
    assert t["role"] == "dono" and t["invited"] == 1 and t["n"] == 2 and t["pat"] == 3 and t["color"] == 2
    assert [p["name"] for p in t["leaders"]] == ["Ana"] and [p["name"] for p in t["members"]] == ["Bruno"]
    lista = client.get("/api/turmas", headers=hb).json()
    assert len(lista) == 1 and lista[0]["role"] == "membro" and lista[0]["status"] == "ativo" and lista[0]["leader"]["name"] == "Ana"
    assert client.get("/api/turmas", headers=hc).json() == []
    assert client.get(f"/api/turmas/{t['id']}", headers=hc).status_code == 404  # de fora não vê nada
    assert client.post("/api/turmas", json={"name": "  ", "kind": "materia"}, headers=ha).status_code == 422
    assert client.post("/api/turmas", json={"name": "X", "kind": "faculdade"}, headers=ha).status_code == 422
    assert client.post("/api/turmas", json={"name": "X", "kind": "curso", "color": 9}, headers=ha).status_code == 422


def test_busca_so_por_usuario_exato(client):
    (ha, a), (hb, b), _ = three(client)
    r = client.get("/api/turmas/search?q=@bruno", headers=ha).json()["user"]
    assert r["id"] == b["id"] and r["username"] == "bruno" and "email" not in r
    assert client.get("/api/turmas/search?q=bruno", headers=ha).json()["user"]["id"] == b["id"]
    assert client.get("/api/turmas/search?q=@bru", headers=ha).json()["user"] is None  # nada de parcial
    assert client.get("/api/turmas/search?q=@ana", headers=ha).json()["user"] is None  # nem você mesmo
    assert client.get(f"/api/turmas/search?q={b['friend_code']}", headers=ha).json()["user"]["id"] == b["id"]
    assert client.get("/api/turmas/search?q=", headers=ha).json()["user"] is None


def test_codigo_ao_vivo_e_pedido_de_entrada(client):
    (ha, a), (hb, b), (hc, c) = three(client)
    t = mk(client, ha)
    inv = client.get(f"/api/turmas/{t['id']}/invite", headers=ha).json()
    assert len(inv["code"]) == 7 and inv["code"][3] == "-" and 0 < inv["left"] <= 300 and inv["approve"] is True
    assert client.get(f"/api/turmas/{t['id']}/invite", headers=ha).json()["code"] == inv["code"]  # estável até vencer
    assert client.get(f"/api/turmas/{t['id']}/invite", headers=hb).status_code == 404  # quem é de fora não vê
    p = client.get("/api/turmas/lookup?code=" + inv["code"].lower().replace("-", " "), headers=hb).json()
    assert p["name"] == t["name"] and p["approve"] is True and p["leader"] == "Ana" and p["state"] == ""
    r = client.post("/api/turmas/join", json={"code": inv["code"]}, headers=hb).json()
    assert r == {"id": t["id"], "status": "pendente"}
    assert client.get(f"/api/turmas/{t['id']}", headers=hb).status_code == 403  # espera aprovação
    assert client.get("/api/turmas", headers=hb).json()[0]["status"] == "pendente"
    assert client.post("/api/turmas/join", json={"code": inv["code"]}, headers=hb).json()["status"] == "pendente"  # sem duplicar
    d = client.get(f"/api/turmas/{t['id']}", headers=ha).json()
    assert [p["id"] for p in d["requests"]] == [b["id"]] and d["n"] == 1
    d = client.post(f"/api/turmas/{t['id']}/requests/{b['id']}/accept", headers=ha).json()
    assert d["requests"] == [] and d["n"] == 2 and [p["name"] for p in d["members"]] == ["Bruno"]
    assert client.get(f"/api/turmas/{t['id']}", headers=hb).json()["requests"] == []  # membro não vê pedidos
    # recusar
    client.post("/api/turmas/join", json={"code": inv["code"]}, headers=hc)
    d = client.post(f"/api/turmas/{t['id']}/requests/{c['id']}/reject", headers=ha).json()
    assert d["requests"] == [] and d["n"] == 2
    assert client.get("/api/turmas", headers=hc).json() == []
    assert client.post(f"/api/turmas/{t['id']}/requests/{c['id']}/accept", headers=ha).status_code == 404
    assert client.post(f"/api/turmas/{t['id']}/requests/{b['id']}/accept", headers=hb).status_code == 403


def test_sem_aprovacao_entra_direto_e_codigo_vence(client):
    (ha, a), (hb, b), _ = three(client)
    t = mk(client, ha)
    assert client.patch(f"/api/turmas/{t['id']}", json={"approve": False}, headers=ha).json()["approve"] is False
    inv = client.get(f"/api/turmas/{t['id']}/invite", headers=ha).json()
    assert client.post("/api/turmas/join", json={"code": inv["code"]}, headers=hb).json()["status"] == "ativo"
    # código vencido não vale e, no próximo pedido do líder, vem outro
    with SessionLocal() as db:
        x = db.get(Turma, t["id"])
        x.code_until = datetime.now(timezone.utc) - timedelta(seconds=1)
        db.commit()
    assert client.get("/api/turmas/lookup?code=" + inv["code"], headers=ha).status_code == 404
    novo = client.get(f"/api/turmas/{t['id']}/invite", headers=ha).json()
    assert novo["code"] != inv["code"] and novo["left"] > 290
    assert client.get("/api/turmas/lookup?code=" + novo["code"], headers=ha).json()["state"] == "ativo"
    assert client.get("/api/turmas/lookup?code=AB", headers=ha).status_code == 404


def test_tentativas_erradas_travam(client):
    (ha, a), (hb, b), _ = three(client)
    for _ in range(10):
        assert client.get("/api/turmas/lookup?code=ZZZZZZ", headers=hb).status_code == 404
    assert client.get("/api/turmas/lookup?code=ZZZZZZ", headers=hb).status_code == 429
    assert client.get("/api/turmas/lookup?code=ZZZZZZ", headers=ha).status_code == 404  # outra pessoa não é afetada


def test_link_fixo_trocar_e_desligar(client):
    (ha, a), (hb, b), (hc, c) = three(client)
    t = mk(client, ha)
    inv = client.get(f"/api/turmas/{t['id']}/invite", headers=ha).json()
    tok = inv["link"]
    assert inv["link_on"] is True and len(tok) >= 10
    assert client.get("/api/turmas/lookup?token=" + tok, headers=hb).json()["name"] == t["name"]
    nv = client.post(f"/api/turmas/{t['id']}/invite/link", json={"action": "rotate"}, headers=ha).json()
    assert nv["link"] != tok
    assert client.get("/api/turmas/lookup?token=" + tok, headers=hb).status_code == 404  # o antigo parou
    off = client.post(f"/api/turmas/{t['id']}/invite/link", json={"action": "off"}, headers=ha).json()
    assert off["link_on"] is False and off["link"] == nv["link"]
    assert client.get("/api/turmas/lookup?token=" + nv["link"], headers=hb).status_code == 404
    assert client.post(f"/api/turmas/{t['id']}/invite/link", json={"action": "on"}, headers=ha).json()["link_on"] is True
    assert client.post("/api/turmas/join", json={"token": nv["link"]}, headers=hc).json()["status"] == "pendente"
    assert client.post(f"/api/turmas/{t['id']}/invite/link", json={"action": "x"}, headers=ha).status_code == 422


def test_papeis_e_remocao(client):
    (ha, a), (hb, b), (hc, c) = three(client)
    t = mk(client, ha, invite=[b["id"], c["id"]])
    tid = t["id"]
    # membro não gerencia
    assert client.patch(f"/api/turmas/{tid}/members/{c['id']}", json={"role": "lider"}, headers=hb).status_code == 403
    d = client.patch(f"/api/turmas/{tid}/members/{b['id']}", json={"role": "lider"}, headers=ha).json()
    assert [p["name"] for p in d["leaders"]] == ["Ana", "Bruno"] and [p["name"] for p in d["members"]] == ["Carla"]
    # líder cuida de membros, mas não mexe em outro líder nem no dono
    assert client.patch(f"/api/turmas/{tid}/members/{a['id']}", json={"role": "membro"}, headers=hb).status_code == 403
    assert client.delete(f"/api/turmas/{tid}/members/{a['id']}", headers=hb).status_code == 403
    d = client.patch(f"/api/turmas/{tid}/members/{c['id']}", json={"role": "lider"}, headers=hb).json()
    assert len(d["leaders"]) == 3
    assert client.delete(f"/api/turmas/{tid}/members/{c['id']}", headers=hb).status_code == 403  # Carla já é líder
    assert client.patch(f"/api/turmas/{tid}/members/{c['id']}", json={"role": "membro"}, headers=ha).status_code == 200
    # dono não pode ser removido, nem rebaixado
    assert client.delete(f"/api/turmas/{tid}/members/{a['id']}", headers=ha).status_code == 403
    d = client.delete(f"/api/turmas/{tid}/members/{c['id']}", headers=hb).json()
    assert d["n"] == 2 and d["members"] == []
    assert client.get(f"/api/turmas/{tid}", headers=hc).status_code == 404
    assert client.patch(f"/api/turmas/{tid}/members/{b['id']}", json={"role": "dono"}, headers=ha).status_code == 422
    # só o dono muda nome e capa; líder liga/desliga aprovação
    assert client.patch(f"/api/turmas/{tid}", json={"name": "Outro"}, headers=hb).status_code == 403
    assert client.patch(f"/api/turmas/{tid}", json={"approve": False}, headers=hb).status_code == 200
    d = client.patch(f"/api/turmas/{tid}", json={"name": " Renomeada ", "color": 4, "pat": 1}, headers=ha).json()
    assert d["name"] == "Renomeada" and d["color"] == 4 and d["pat"] == 1


def test_convidar_depois_sair_posse_e_apagar(client):
    (ha, a), (hb, b), (hc, c) = three(client)
    t = mk(client, ha)
    tid = t["id"]
    d = client.post(f"/api/turmas/{tid}/members", json={"user_ids": [b["id"], b["id"], a["id"], 9999]}, headers=ha).json()
    assert d["invited"] == 1 and d["n"] == 2
    assert client.post(f"/api/turmas/{tid}/members", json={"user_ids": [c["id"]]}, headers=hb).status_code == 403
    # dono não sai; membro sai
    assert client.post(f"/api/turmas/{tid}/leave", headers=ha).status_code == 400
    assert client.post(f"/api/turmas/{tid}/leave", headers=hb).status_code == 200
    assert client.get("/api/turmas", headers=hb).json() == []
    client.post(f"/api/turmas/{tid}/members", json={"user_ids": [b["id"]]}, headers=ha)
    # posse
    assert client.post(f"/api/turmas/{tid}/owner", json={"user_id": b["id"]}, headers=hb).status_code == 403
    d = client.post(f"/api/turmas/{tid}/owner", json={"user_id": b["id"]}, headers=ha).json()
    assert d["role"] == "lider" and [p["name"] for p in d["leaders"]] == ["Bruno", "Ana"]
    assert client.delete(f"/api/turmas/{tid}", headers=ha).status_code == 403  # Ana já não é dona
    assert client.delete(f"/api/turmas/{tid}", headers=hb).status_code == 200
    assert client.get("/api/turmas", headers=ha).json() == []
    with SessionLocal() as db:
        assert db.query(TurmaMember).count() == 0 and db.query(Turma).count() == 0


def test_conta_apagada_passa_a_posse(client):
    from app.media import drop_user
    (ha, a), (hb, b), (hc, c) = three(client)
    t = mk(client, ha, invite=[b["id"], c["id"]])
    client.patch(f"/api/turmas/{t['id']}/members/{c['id']}", json={"role": "lider"}, headers=ha)
    solo = mk(client, ha, name="Sozinha")
    with SessionLocal() as db:
        drop_user(db, a["id"])
        db.delete(db.get(User, a["id"]))
        db.commit()
        assert db.get(TurmaMember, (t["id"], c["id"])).role == "dono"  # o líder herda
        assert db.get(TurmaMember, (t["id"], b["id"])).role == "membro"
        assert db.get(Turma, solo["id"]) is None  # sem ninguém, a turma some
    assert client.get(f"/api/turmas/{t['id']}", headers=hc).json()["role"] == "dono"
