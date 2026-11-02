import json

import pytest

from app import turma_items as ti
from app import turmas as tm
from app.db import SessionLocal
from app.models import Materia, Source, TurmaItem, TurmaPost

from tests.test_turmas import mk, three

def _mkpdf(text: str) -> bytes:
    """PDF mínimo, com uma linha de texto, para os testes."""
    objs = [b"<</Type/Catalog/Pages 2 0 R>>", b"<</Type/Pages/Kids[3 0 R]/Count 1>>",
            b"<</Type/Page/Parent 2 0 R/MediaBox[0 0 300 144]/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>"]
    stream = b"BT /F1 18 Tf 10 100 Td (" + text.encode() + b") Tj ET"
    objs.append(b"<</Length %d>>\nstream\n" % len(stream) + stream + b"\nendstream")
    objs.append(b"<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>")
    out, offs = b"%PDF-1.4\n", []
    for i, o in enumerate(objs, 1):
        offs.append(len(out))
        out += b"%d 0 obj\n" % i + o + b"\nendobj\n"
    x = len(out)
    out += b"xref\n0 %d\n0000000000 65535 f \n" % (len(objs) + 1)
    for o in offs:
        out += b"%010d 00000 n \n" % o
    return out + b"trailer\n<</Root 1 0 R/Size %d>>\nstartxref\n%d\n%%%%EOF\n" % (len(objs) + 1, x)


PDF = _mkpdf("Normalizacao de bancos de dados")
PNG = b"\x89PNG\r\n\x1a\n" + b"\x00" * 40


@pytest.fixture()
def files(tmp_path, monkeypatch):
    monkeypatch.setattr(tm, "FILES", tmp_path)
    monkeypatch.setattr(ti, "FILES", tmp_path)
    return tmp_path


def up(client, h, tid, name, data, message=""):
    return client.post(f"/api/turmas/{tid}/items/file", files={"file": (name, data)}, data={"message": message}, headers=h)


def test_arquivo_vira_material_e_cartao_no_mural(client, files):
    (ha, a), (hb, b), (hc, c) = three(client)
    t = mk(client, ha, invite=[b["id"]])
    tid = t["id"]
    assert up(client, hb, tid, "aula.pdf", PDF).status_code == 403  # membro não posta material
    r = up(client, ha, tid, "Aula 6 - Normalização.pdf", PDF, "Comecem por aqui")
    assert r.status_code == 200, r.text
    it = r.json()
    assert it["type"] == "pdf" and it["title"] == "Aula 6 - Normalização.pdf" and it["meta"].startswith("PDF · ") and it["who"]["name"] == "Ana" and it["mine"] is True
    assert len(list(files.iterdir())) == 1
    # lista e detalhe (membro vê; de fora não)
    assert [x["id"] for x in client.get(f"/api/turmas/{tid}/items", headers=hb).json()["items"]] == [it["id"]]
    assert client.get(f"/api/turmas/{tid}/items", headers=hc).status_code == 404
    d = client.get(f"/api/turmas/{tid}/items/{it['id']}", headers=hb).json()
    assert d["name"] == "Aula 6 - Normalização.pdf" and d["size"] == len(PDF) and d["mine"] is False
    # cartão automático no mural, com a mensagem
    feed = client.get(f"/api/turmas/{tid}/posts", headers=hb).json()
    assert len(feed) == 1 and feed[0]["text"] == "Comecem por aqui" and feed[0]["ref"]["id"] == it["id"] and feed[0]["ref"]["type"] == "pdf"
    # abrir: link assinado que funciona sem login
    u = client.get(f"/api/turmas/{tid}/items/{it['id']}/open", headers=hb).json()
    assert u["external"] is False and u["url"].startswith("/api/turmas/file/")
    f = client.get(u["url"])
    assert f.status_code == 200 and f.content == PDF and f.headers["content-type"] == "application/pdf" and f.headers["content-disposition"].startswith("inline")
    assert client.get("/api/turmas/file/lixo").status_code == 404


def test_arquivo_confere_conteudo_tamanho_e_tipo(client, files, monkeypatch):
    (ha, a), _, _ = three(client)
    tid = mk(client, ha)["id"]
    assert up(client, ha, tid, "virus.exe", b"MZ" + b"\x00" * 50).status_code == 415
    assert up(client, ha, tid, "falso.pdf", b"isto nao e pdf").status_code == 415
    assert up(client, ha, tid, "falso.png", PDF).status_code == 415
    assert up(client, ha, tid, "falso.docx", b"PK\x03\x04nada").status_code == 415
    assert up(client, ha, tid, "vazio.pdf", b"").status_code == 422
    r = up(client, ha, tid, "foto.png", PNG)
    assert r.status_code == 200 and r.json()["type"] == "img"
    assert client.get(client.get(f"/api/turmas/{tid}/items/{r.json()['id']}/open", headers=ha).json()["url"]).headers["content-type"] == "image/png"
    monkeypatch.setattr(ti, "MAX_FILE", 10)
    assert up(client, ha, tid, "grande.pdf", PDF).status_code == 413
    assert list(files.iterdir()) and len(list(files.iterdir())) == 1  # nada ficou do arquivo recusado


def test_link_com_previa_e_cartao(client, files, monkeypatch):
    (ha, a), (hb, b), _ = three(client)
    tid = mk(client, ha, invite=[b["id"]])["id"]
    monkeypatch.setattr(ti, "_link_title", lambda u: "Formas normais em 12 minutos")
    p = client.get("/api/turmas/link/preview", params={"url": "https://www.youtube.com/watch?v=abc"}, headers=ha).json()
    assert p == {"url": "https://www.youtube.com/watch?v=abc", "domain": "youtube.com", "video": True, "title": "Formas normais em 12 minutos"}
    for bad in ("javascript:alert(1)", "ftp://x.com/a", "https://user:pw@x.com/", "texto solto", "http://localhost/x", ""):
        assert client.get("/api/turmas/link/preview", params={"url": bad}, headers=ha).status_code == 422
    it = client.post(f"/api/turmas/{tid}/items/link", json={"url": "https://www.youtube.com/watch?v=abc", "title": p["title"], "message": "Vejam"}, headers=ha).json()
    assert it["type"] == "link" and it["meta"] == "Link · youtube.com" and it["title"] == "Formas normais em 12 minutos"
    assert client.post(f"/api/turmas/{tid}/items/link", json={"url": "https://x.com/a"}, headers=hb).status_code == 403
    d = client.get(f"/api/turmas/{tid}/items/{it['id']}", headers=hb).json()
    assert d["url"] == "https://www.youtube.com/watch?v=abc" and d["video"] is True
    assert client.get(f"/api/turmas/{tid}/items/{it['id']}/open", headers=hb).json() == {"url": d["url"], "external": True}
    sem_titulo = client.post(f"/api/turmas/{tid}/items/link", json={"url": "https://exemplo.com.br/x"}, headers=ha).json()
    assert sem_titulo["title"] == "exemplo.com.br"


def test_previa_nao_visita_rede_interna():
    for host in ("127.0.0.1", "10.0.0.5", "192.168.0.1", "169.254.169.254", "localhost"):
        assert ti._public_host(host, 80) is False
    assert ti._link_title("http://127.0.0.1:80/admin") == ""
    assert ti._link_title("http://192.168.0.1/") == ""


def test_tirar_material_leva_arquivo_e_cartao(client, files):
    (ha, a), (hb, b), _ = three(client)
    tid = mk(client, ha, invite=[b["id"]])["id"]
    client.patch(f"/api/turmas/{tid}/members/{b['id']}", json={"role": "lider"}, headers=ha)
    ia = up(client, ha, tid, "a.pdf", PDF).json()["id"]
    ib = up(client, hb, tid, "b.pdf", PDF).json()["id"]
    assert client.delete(f"/api/turmas/{tid}/items/{ia}", headers=hb).status_code == 403  # líder só tira o próprio
    assert client.delete(f"/api/turmas/{tid}/items/{ib}", headers=ha).status_code == 200  # dono tira qualquer um
    assert client.delete(f"/api/turmas/{tid}/items/{ib}", headers=ha).status_code == 404
    assert len(list(files.iterdir())) == 1
    assert [p["ref"]["id"] for p in client.get(f"/api/turmas/{tid}/posts", headers=ha).json()] == [ia]
    # apagar só o cartão do mural não tira o material
    pid = client.get(f"/api/turmas/{tid}/posts", headers=ha).json()[0]["id"]
    client.delete(f"/api/turmas/{tid}/posts/{pid}", headers=ha)
    assert [x["id"] for x in client.get(f"/api/turmas/{tid}/items", headers=ha).json()["items"]] == [ia]
    # apagar a turma leva os arquivos
    client.delete(f"/api/turmas/{tid}", headers=ha)
    assert list(files.iterdir()) == []
    with SessionLocal() as db:
        assert db.query(TurmaItem).count() == 0 and db.query(TurmaPost).count() == 0


def test_estudar_pdf_com_o_engram(client, files):
    (ha, a), (hb, b), _ = three(client)
    t = mk(client, ha, name="Banco de Dados · 5º período", invite=[b["id"]])
    tid = t["id"]
    pdf = up(client, ha, tid, "Aula 6.pdf", PDF).json()["id"]
    png = up(client, ha, tid, "foto.png", PNG).json()["id"]
    assert client.post(f"/api/turmas/{tid}/items/{png}/study", headers=hb).status_code == 400  # só PDF
    r = client.post(f"/api/turmas/{tid}/items/{pdf}/study", headers=hb)
    assert r.status_code == 200, r.text
    j = r.json()
    assert j["materia"] == "Banco de Dados · 5º período" and j["created_materia"] is True and j["added"] is True
    with SessionLocal() as db:
        m = db.get(Materia, j["materia_id"])
        s = db.get(Source, j["source_id"])
        assert m.user_id == b["id"] and s.user_id == b["id"] and s.materia_id == m.id and s.title == "Aula 6" and "Normalizacao" in s.text
    again = client.post(f"/api/turmas/{tid}/items/{pdf}/study", headers=hb).json()
    assert again["created_materia"] is False and again["added"] is False and again["source_id"] == j["source_id"]
    # quem é de fora não estuda
    assert client.post(f"/api/turmas/{tid}/items/{pdf}/study", headers=three.__globals__["reg"](client, "Zeca", "zeca", "z@x.com")[0]).status_code == 404


def test_temas_agrupam_itens(client, files):
    (ha, a), (hb, b), (hc, c) = three(client)
    tid = mk(client, ha, invite=[b["id"]])["id"]
    assert client.post(f"/api/turmas/{tid}/topics", json={"name": "Provas"}, headers=hb).status_code == 403  # só líder
    assert client.post(f"/api/turmas/{tid}/topics", json={"name": "   "}, headers=ha).status_code == 422
    assert client.post(f"/api/turmas/{tid}/topics", json={"name": "x" * 81}, headers=ha).status_code == 422
    client.post(f"/api/turmas/{tid}/topics", json={"name": "Material  de   Apoio"}, headers=ha)
    topics = client.post(f"/api/turmas/{tid}/topics", json={"name": "Provas"}, headers=ha).json()
    assert [x["name"] for x in topics] == ["Material de Apoio", "Provas"]
    t1, t2 = topics[0]["id"], topics[1]["id"]
    # já nasce no tema (arquivo e link) ou sem tema
    f = client.post(f"/api/turmas/{tid}/items/file", files={"file": ("a.pdf", PDF)}, data={"topic_id": str(t1)}, headers=ha).json()
    l = client.post(f"/api/turmas/{tid}/items/link", json={"url": "https://exemplo.com.br/x", "topic_id": t2}, headers=ha).json()
    s = up(client, ha, tid, "b.pdf", PDF).json()
    assert (f["topic_id"], l["topic_id"], s["topic_id"]) == (t1, t2, None)
    data = client.get(f"/api/turmas/{tid}/items", headers=hb).json()  # membro também vê os temas
    assert [x["name"] for x in data["topics"]] == ["Material de Apoio", "Provas"] and {x["id"]: x["topic_id"] for x in data["items"]} == {f["id"]: t1, l["id"]: t2, s["id"]: None}
    assert client.post(f"/api/turmas/{tid}/items/link", json={"url": "https://exemplo.com.br/y", "topic_id": 9999}, headers=ha).status_code == 422
    # mover
    assert client.patch(f"/api/turmas/{tid}/items/{s['id']}", json={"topic_id": t2}, headers=hb).status_code == 403
    assert client.patch(f"/api/turmas/{tid}/items/{s['id']}", json={"topic_id": t2}, headers=ha).json()["topic_id"] == t2
    assert client.patch(f"/api/turmas/{tid}/items/{s['id']}", json={"topic_id": None}, headers=ha).json()["topic_id"] is None
    # tema de outra turma não vale
    other = mk(client, ha, name="Outra")["id"]
    ot = client.post(f"/api/turmas/{other}/topics", json={"name": "Alheio"}, headers=ha).json()[0]["id"]
    assert client.patch(f"/api/turmas/{tid}/items/{s['id']}", json={"topic_id": ot}, headers=ha).status_code == 422
    # renomear e apagar (os itens ficam sem tema)
    assert client.patch(f"/api/turmas/{tid}/topics/{t1}", json={"name": "Aulas"}, headers=ha).json()[0]["name"] == "Aulas"
    assert client.patch(f"/api/turmas/{tid}/topics/{ot}", json={"name": "Hack"}, headers=ha).status_code == 404
    left = client.delete(f"/api/turmas/{tid}/topics/{t1}", headers=ha).json()
    assert [x["name"] for x in left] == ["Provas"]
    assert {x["id"]: x["topic_id"] for x in client.get(f"/api/turmas/{tid}/items", headers=ha).json()["items"]}[f["id"]] is None
    # apagar a turma leva os temas
    client.delete(f"/api/turmas/{tid}", headers=ha)
    with SessionLocal() as db:
        from app.models import TurmaTopic
        assert [x.name for x in db.query(TurmaTopic).all()] == ["Alheio"]


def test_estudar_escolhendo_a_materia(client, files):
    (ha, a), (hb, b), _ = three(client)
    tid = mk(client, ha, name="Banco de Dados", invite=[b["id"]])["id"]
    pdf = up(client, ha, tid, "Aula.pdf", PDF).json()["id"]
    mine = client.post("/api/materias", json={"name": "Sistemas Operacionais"}, headers=hb).json()["id"]
    other = client.post("/api/materias", json={"name": "Da Ana"}, headers=ha).json()["id"]
    r = client.post(f"/api/turmas/{tid}/items/{pdf}/study", json={"materia_id": mine}, headers=hb).json()
    assert r["materia_id"] == mine and r["materia"] == "Sistemas Operacionais" and r["created_materia"] is False and r["added"] is True
    assert client.post(f"/api/turmas/{tid}/items/{pdf}/study", json={"materia_id": other}, headers=hb).status_code == 404  # matéria de outra pessoa
    n = client.post(f"/api/turmas/{tid}/items/{pdf}/study", json={"name": "Meu Banco"}, headers=hb).json()
    assert n["materia"] == "Meu Banco" and n["created_materia"] is True
    d = client.post(f"/api/turmas/{tid}/items/{pdf}/study", headers=hb).json()  # sem nada: matéria com o nome da turma
    assert d["materia"] == "Banco de Dados"
