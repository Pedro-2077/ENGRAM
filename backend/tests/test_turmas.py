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
    for other in (b, c):  # a Ana é amiga dos dois: quem ela convida entra direto
        client.post("/api/friends", json={"code": other["friend_code"]}, headers=ha)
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


def test_mural_avisos_e_comentarios(client):
    (ha, a), (hb, b), (hc, c) = three(client)
    t = mk(client, ha, invite=[b["id"]])
    tid = t["id"]
    assert client.get(f"/api/turmas/{tid}/posts", headers=ha).json() == []
    assert client.get(f"/api/turmas/{tid}/posts", headers=hc).status_code == 404  # de fora não vê
    # só líder posta
    assert client.post(f"/api/turmas/{tid}/posts", json={"text": "oi"}, headers=hb).status_code == 403
    assert client.post(f"/api/turmas/{tid}/posts", json={"text": "   "}, headers=ha).status_code == 422
    assert client.post(f"/api/turmas/{tid}/posts", json={"text": "x" * 2001}, headers=ha).status_code == 422
    client.post(f"/api/turmas/{tid}/posts", json={"text": "Prova na sexta"}, headers=ha)
    feed = client.post(f"/api/turmas/{tid}/posts", json={"text": "  Levem calculadora  "}, headers=ha).json()
    assert [p["text"] for p in feed] == ["Levem calculadora", "Prova na sexta"]  # o mais novo primeiro
    assert feed[0]["who"]["role"] == "dono" and feed[0]["who"]["name"] == "Ana" and feed[0]["mine"] is True and feed[0]["comments"] == []
    pid = feed[1]["id"]
    # membro vê, mas não é autor; todos comentam
    f = client.get(f"/api/turmas/{tid}/posts", headers=hb).json()
    assert f[0]["mine"] is False
    f = client.post(f"/api/turmas/{tid}/posts/{pid}/comments", json={"text": "Entra o capítulo 3?"}, headers=hb).json()
    cm = [p for p in f if p["id"] == pid][0]["comments"]
    assert len(cm) == 1 and cm[0]["who"]["name"] == "Bruno" and cm[0]["who"]["role"] == "membro" and cm[0]["mine"] is True
    f = client.post(f"/api/turmas/{tid}/posts/{pid}/comments", json={"text": "Entra sim"}, headers=ha).json()
    assert [k["text"] for k in [p for p in f if p["id"] == pid][0]["comments"]] == ["Entra o capítulo 3?", "Entra sim"]
    assert client.post(f"/api/turmas/{tid}/posts/{pid}/comments", json={"text": ""}, headers=hb).status_code == 422
    assert client.post(f"/api/turmas/{tid}/posts/{pid}/comments", json={"text": "oi"}, headers=hc).status_code == 404
    assert client.post(f"/api/turmas/{tid}/posts/999/comments", json={"text": "oi"}, headers=hb).status_code == 404
    # apagar comentário: o autor ou um líder
    cid = cm[0]["id"]
    assert client.delete(f"/api/turmas/{tid}/posts/{pid}/comments/{cid}", headers=hc).status_code == 404
    ids = [k["id"] for k in [p for p in f if p["id"] == pid][0]["comments"]]
    assert client.delete(f"/api/turmas/{tid}/posts/{pid}/comments/{ids[1]}", headers=hb).status_code == 403  # comentário da Ana
    assert client.delete(f"/api/turmas/{tid}/posts/{pid}/comments/{ids[0]}", headers=hb).status_code == 200
    # apagar aviso: membro não; dono sim, e os comentários vão junto
    assert client.delete(f"/api/turmas/{tid}/posts/{pid}", headers=hb).status_code == 403
    f = client.delete(f"/api/turmas/{tid}/posts/{pid}", headers=ha).json()
    assert [p["text"] for p in f] == ["Levem calculadora"]
    with SessionLocal() as db:
        from app.models import TurmaComment, TurmaPost
        assert db.query(TurmaComment).count() == 0 and db.query(TurmaPost).count() == 1
    # líder só apaga o próprio aviso; o dono apaga qualquer um
    client.patch(f"/api/turmas/{tid}/members/{b['id']}", json={"role": "lider"}, headers=ha)
    pb = client.post(f"/api/turmas/{tid}/posts", json={"text": "Do Bruno"}, headers=hb).json()[0]["id"]
    pa = [p for p in client.get(f"/api/turmas/{tid}/posts", headers=ha).json() if p["text"] == "Levem calculadora"][0]["id"]
    assert client.delete(f"/api/turmas/{tid}/posts/{pa}", headers=hb).status_code == 403
    assert client.delete(f"/api/turmas/{tid}/posts/{pb}", headers=ha).status_code == 200


def test_mural_some_com_a_turma_e_com_a_conta(client):
    from app.media import drop_user
    from app.models import TurmaComment, TurmaPost
    (ha, a), (hb, b), (hc, c) = three(client)
    t = mk(client, ha, invite=[b["id"]])
    pid = client.post(f"/api/turmas/{t['id']}/posts", json={"text": "Aviso"}, headers=ha).json()[0]["id"]
    client.post(f"/api/turmas/{t['id']}/posts/{pid}/comments", json={"text": "ok"}, headers=hb)
    t2 = mk(client, ha, name="Outra", invite=[b["id"]])
    client.post(f"/api/turmas/{t2['id']}/posts", json={"text": "Outro aviso"}, headers=ha)
    # Bruno apaga a conta: some só o comentário dele
    with SessionLocal() as db:
        drop_user(db, b["id"])
        db.delete(db.get(User, b["id"]))
        db.commit()
        assert db.query(TurmaComment).count() == 0 and db.query(TurmaPost).count() == 2
    assert [p["comments"] for p in client.get(f"/api/turmas/{t['id']}/posts", headers=ha).json()] == [[]]
    # apagar a turma leva os avisos junto
    assert client.delete(f"/api/turmas/{t['id']}", headers=ha).status_code == 200
    with SessionLocal() as db:
        assert [p.text for p in db.query(TurmaPost).all()] == ["Outro aviso"]


def test_cartao_mostra_o_ultimo_aviso(client):
    (ha, a), (hb, b), _ = three(client)
    t = mk(client, ha, invite=[b["id"]])
    assert client.get("/api/turmas", headers=hb).json()[0]["last"] == ""
    client.post(f"/api/turmas/{t['id']}/posts", json={"text": "Primeiro"}, headers=ha)
    client.post(f"/api/turmas/{t['id']}/posts", json={"text": "Prova na\n sexta   às 19h"}, headers=ha)
    assert client.get("/api/turmas", headers=hb).json()[0]["last"] == "Ana: Prova na sexta às 19h"


def test_convite_de_quem_nao_e_amigo_vira_pedido(client):
    (ha, a), (hb, b), (hc, c) = three(client)
    hd, d = reg(client, "Diego", "diego", "d@x.com")  # não é amigo da Ana
    t = mk(client, ha, invite=[b["id"], d["id"]])
    tid = t["id"]
    assert t["invited"] == 1 and t["sent"] == 1 and t["n"] == 2  # só o amigo entrou
    assert [p["name"] for p in t["invites"]] == ["Diego"] and [p["name"] for p in t["members"]] == ["Bruno"]
    # quem recebeu vê o cartão de convite com o nome de quem convidou, mas ainda não entra
    card = client.get("/api/turmas", headers=hd).json()[0]
    assert card["status"] == "convidado" and card["by"] == "Ana" and card["last"] == "" and card["n"] == 2
    assert client.get(f"/api/turmas/{tid}", headers=hd).status_code == 403
    assert client.get(f"/api/turmas/{tid}/posts", headers=hd).status_code == 403
    # membro comum não vê convites enviados; convidar de novo não duplica
    assert client.get(f"/api/turmas/{tid}", headers=hb).json()["invites"] == []
    d2 = client.post(f"/api/turmas/{tid}/members", json={"user_ids": [d["id"], c["id"]]}, headers=ha).json()
    assert d2["invited"] == 1 and d2["sent"] == 0 and len(d2["invites"]) == 1
    # aceitar
    assert client.post(f"/api/turmas/{tid}/convite/aceitar", headers=hc).status_code == 404  # Carla já entrou como amiga
    assert client.post(f"/api/turmas/{tid}/convite/aceitar", headers=hd).status_code == 200
    assert client.get(f"/api/turmas/{tid}", headers=hd).json()["role"] == "membro"
    assert client.get(f"/api/turmas/{tid}", headers=ha).json()["invites"] == []
    assert client.post(f"/api/turmas/{tid}/convite/aceitar", headers=hd).status_code == 404  # só vale uma vez


def test_recusar_convite_e_cancelar_pelo_lider(client):
    (ha, a), (hb, b), _ = three(client)
    hd, d = reg(client, "Diego", "diego", "d@x.com")
    he, e = reg(client, "Elisa", "elisa", "e@x.com")
    tid = mk(client, ha)["id"]
    client.post(f"/api/turmas/{tid}/members", json={"user_ids": [d["id"], e["id"]]}, headers=ha)
    assert client.post(f"/api/turmas/{tid}/convite/recusar", headers=hd).status_code == 200
    assert client.get("/api/turmas", headers=hd).json() == []
    # o líder cancela o convite da Elisa
    assert client.delete(f"/api/turmas/{tid}/members/{e['id']}", headers=ha).json()["invites"] == []
    assert client.get("/api/turmas", headers=he).json() == []
    # convite de volta de quem já tinha pedido para entrar: entra na hora
    inv = client.get(f"/api/turmas/{tid}/invite", headers=ha).json()
    client.post("/api/turmas/join", json={"code": inv["code"]}, headers=he)
    assert client.get("/api/turmas", headers=he).json()[0]["status"] == "pendente"
    r = client.post(f"/api/turmas/{tid}/members", json={"user_ids": [e["id"]]}, headers=ha).json()
    assert r["invited"] == 1 and r["sent"] == 0 and r["requests"] == []
    assert client.get("/api/turmas", headers=he).json()[0]["status"] == "ativo"


def test_convidado_que_usa_o_codigo_aceita_o_convite(client):
    (ha, a), _, _ = three(client)
    hd, d = reg(client, "Diego", "diego", "d@x.com")
    tid = mk(client, ha)["id"]
    client.post(f"/api/turmas/{tid}/members", json={"user_ids": [d["id"]]}, headers=ha)
    inv = client.get(f"/api/turmas/{tid}/invite", headers=ha).json()
    assert client.get("/api/turmas/lookup?code=" + inv["code"], headers=hd).json()["state"] == "convidado"
    assert client.post("/api/turmas/join", json={"code": inv["code"]}, headers=hd).json() == {"id": tid, "status": "ativo"}
