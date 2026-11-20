from datetime import datetime, timedelta, timezone

from app import srs
from app.models import Flashcard

TEXTO = (
    "Deadlock é quando cada processo segura um recurso e espera pelo recurso do outro. "
    "São quatro condições juntas: exclusão mútua, posse e espera, não preempção e espera circular.\n\n"
    "Para prevenir, basta quebrar uma condição. Permitir preempção ajuda a evitar o impasse entre processos."
)


def test_auth_fluxo(client):
    assert client.get("/api/sources").status_code == 401
    reg = {"name": "Xis", "username": "xis", "email": "x@y.com", "password": "uma-senha-boa"}
    r = client.post("/api/auth/register", json=reg)
    assert r.status_code == 200 and r.json()["user"]["username"] == "xis" and r.json()["user"]["friend_code"].startswith("ENG-")
    # e-mail repetido ou @ repetido: mesma resposta neutra (não revela quem já tem conta)
    a = client.post("/api/auth/register", json={**reg, "email": "X@y.com", "username": "outro"})
    b = client.post("/api/auth/register", json={**reg, "email": "novo@y.com"})
    assert a.status_code == b.status_code == 409 and a.json() == b.json()
    # entra por e-mail ou por @usuário; a mensagem de erro não diz qual dos dois falhou
    assert client.post("/api/auth/login", json={"login": "x@y.com", "password": "errada1"}).status_code == 401
    assert client.post("/api/auth/login", json={"login": "x@y.com", "password": "uma-senha-boa"}).status_code == 200
    assert client.post("/api/auth/login", json={"login": "@XIS", "password": "uma-senha-boa"}).status_code == 200
    assert client.post("/api/auth/login", json={"login": "xis", "password": "uma-senha-boa"}).status_code == 200
    e1 = client.post("/api/auth/login", json={"login": "naoexiste", "password": "uma-senha-boa"})
    e2 = client.post("/api/auth/login", json={"login": "xis", "password": "errada1"})
    assert e1.status_code == e2.status_code == 401 and e1.json() == e2.json()
    assert client.post("/api/auth/register", json={**reg, "email": "ruim"}).status_code == 422


def test_fonte_gera_material_e_estuda(client, auth):
    s = client.post("/api/sources/text", json={"title": "Deadlock", "text": TEXTO}, headers=auth).json()
    assert s["status"] == "novo" and s["card_count"] == 0
    g = client.post(f"/api/sources/{s['id']}/generate", headers=auth)
    assert g.status_code == 200
    body = g.json()
    assert body["status"] == "pronto" and body["card_count"] > 0 and body["summary"]
    due = client.get("/api/cards/due", headers=auth).json()
    assert len(due) == body["card_count"]
    assert set(due[0]["intervals"]) == {"0", "1", "2", "3"}
    cid = due[0]["id"]
    r = client.post(f"/api/cards/{cid}/review", json={"rating": 2}, headers=auth).json()
    assert r["reps"] == 1
    assert len(client.get("/api/cards/due", headers=auth).json()) == body["card_count"] - 1
    st = client.get("/api/stats", headers=auth).json()
    assert st["reviewed_today"] == 1 and st["sources"] == 1
    # regerar substitui os cartões
    again = client.post(f"/api/sources/{s['id']}/generate", headers=auth).json()
    assert again["card_count"] == body["card_count"]


def test_upload_txt_e_pdf_invalido(client, auth):
    r = client.post("/api/sources/upload", files={"file": ("aula.txt", TEXTO.encode(), "text/plain")}, headers=auth)
    assert r.status_code == 200 and r.json()["kind"] == "arquivo" and r.json()["title"] == "aula"
    assert client.post("/api/sources/upload", files={"file": ("a.exe", b"abc", "application/x")}, headers=auth).status_code == 400
    assert client.post("/api/sources/upload", files={"file": ("a.pdf", b"nao e pdf", "application/pdf")}, headers=auth).status_code == 400


def test_isolamento_entre_usuarios(client, auth):
    s = client.post("/api/sources/text", json={"title": "A", "text": TEXTO}, headers=auth).json()
    outro = client.post("/api/auth/register", json={"name": "Outro", "username": "outro", "email": "o@o.com", "password": "uma-senha-boa"}).json()
    h2 = {"Authorization": "Bearer " + outro["token"]}
    assert client.get(f"/api/sources/{s['id']}", headers=h2).status_code == 404
    assert client.delete(f"/api/sources/{s['id']}", headers=h2).status_code == 404
    assert client.get("/api/sources", headers=h2).json() == []


def test_texto_curto_vira_erro(client, auth):
    s = client.post("/api/sources/text", json={"title": "Curto", "text": "oi"}, headers=auth).json()
    r = client.post(f"/api/sources/{s['id']}/generate", headers=auth)
    assert r.status_code == 502
    assert client.get(f"/api/sources/{s['id']}", headers=auth).json()["status"] == "erro"


def test_srs_intervalos():
    now = datetime(2026, 1, 1, tzinfo=timezone.utc)
    c = Flashcard(ease=2.5, interval_days=0, reps=0, lapses=0)
    srs.apply_review(c, 2, now)
    assert c.interval_days == 1 and c.due == now + timedelta(days=1)
    srs.apply_review(c, 2, now)
    assert c.interval_days == 4
    srs.apply_review(c, 3, now)
    assert c.interval_days > 4 and c.ease > 2.5
    srs.apply_review(c, 0, now)
    assert c.reps == 0 and c.lapses == 1 and c.due == now + timedelta(minutes=10) and c.ease < 2.7
    c2 = Flashcard(ease=1.3, interval_days=0, reps=0, lapses=0)
    srs.apply_review(c2, 0, now)
    assert c2.ease == 1.3


def test_gemini_parse_e_erros(monkeypatch):
    import json as _json
    from app import ai
    from app.config import settings

    monkeypatch.setattr(settings, "ai_provider", "gemini")
    monkeypatch.setattr(settings, "gemini_api_key", "")
    try:
        ai.generate_study_material("T", "x" * 200)
        assert False
    except ai.AIError as e:
        assert "chave" in str(e).lower()

    monkeypatch.setattr(settings, "gemini_api_key", "k")
    monkeypatch.setattr(settings, "ai_chain", ["gemini"])

    class R:
        def __init__(self, code, payload=None, text=""):
            self.status_code, self._p, self.text = code, payload, text

        def json(self):
            return self._p

    good = {"summary": [{"topic": "Deadlock", "lines": ["a", "b"], "remember": "r", "trap": ""}],
            "flashcards": [{"topic": "Deadlock", "front": "O que é?", "back": "Impasse"}, {"front": "", "back": "x"}]}
    wrapped = "```json\n" + _json.dumps(good) + "\n```"
    resp = {"candidates": [{"content": {"parts": [{"text": wrapped}]}}]}
    monkeypatch.setattr(ai.httpx, "post", lambda *a, **k: R(200, resp))
    out = ai.generate_study_material("T", "x" * 200)
    assert len(out["flashcards"]) == 1 and out["summary"][0]["topic"] == "Deadlock"

    monkeypatch.setattr(ai.httpx, "post", lambda *a, **k: R(429))
    try:
        ai.generate_study_material("T", "x" * 200)
        assert False
    except ai.AIError as e:
        assert "limite" in str(e).lower()


def _fonte_com_questoes(client, auth):
    s = client.post("/api/sources/text", json={"title": "SO", "text": TEXTO * 2}, headers=auth).json()
    r = client.post(f"/api/sources/{s['id']}/generate-questions", headers=auth)
    assert r.status_code == 200 and r.json()["count"] >= 3
    return s


def test_questoes_pratica_e_caderno(client, auth):
    s = _fonte_com_questoes(client, auth)
    qs = client.get("/api/questions/practice?n=50", headers=auth).json()
    assert len(qs) >= 3 and all(len(q["options"]) == 4 for q in qs)
    assert "correct" not in qs[0] and "correct_index" not in qs[0]
    q = qs[0]
    # descobre a certa errando de propósito
    r = client.post(f"/api/questions/{q['id']}/answer", json={"choice": 0}, headers=auth).json()
    wrong = 1 if r["correct_index"] == 0 else 0
    if r["right"]:
        r = client.post(f"/api/questions/{q['id']}/answer", json={"choice": wrong}, headers=auth).json()
    assert r["right"] is False and r["in_notebook"] is True
    nb = client.get("/api/notebook", headers=auth).json()
    assert len(nb) == 1 and nb[0]["id"] == q["id"] and nb[0]["last_chosen"] != nb[0]["correct_index"]
    assert client.get("/api/stats", headers=auth).json()["notebook_pending"] == 1
    # acertar no modo caderno domina
    ok = client.post(f"/api/questions/{q['id']}/answer", json={"choice": r["correct_index"], "mode": "caderno"}, headers=auth).json()
    assert ok["right"] and ok["mastered"] and not ok["in_notebook"]
    assert client.get("/api/notebook", headers=auth).json() == []
    assert len(client.get("/api/notebook?status=done", headers=auth).json()) == 1
    # desfazer
    back = client.post(f"/api/questions/{q['id']}/master?undo=true", headers=auth).json()
    assert back["in_notebook"] and not back["mastered"]
    assert s["id"]


def test_prova_nota_e_caderno(client, auth):
    _fonte_com_questoes(client, auth)
    qs = client.get("/api/exams/new?n=100", headers=auth).json()
    answers = [{"question_id": q["id"], "choice": -1} for q in qs]
    res = client.post("/api/exams/submit", json={"answers": answers}, headers=auth).json()
    assert res["total"] == len(qs) and res["correct"] == 0 and res["pct"] == 0
    assert len(client.get("/api/notebook", headers=auth).json()) == len(qs)
    # agora acerta tudo usando o gabarito devolvido
    gab = [{"question_id": i["question_id"], "choice": i["correct_index"]} for i in res["items"]]
    res2 = client.post("/api/exams/submit", json={"answers": gab}, headers=auth).json()
    assert res2["pct"] == 100 and sum(t["ok"] for t in res2["by_topic"]) == len(qs)


def test_alternativas_embaralhadas_e_isolamento(client, auth):
    from app import ai
    texto = " ".join(f"Frase numero {i} sobre o assunto principal da aula de hoje." for i in range(30))
    letras = set()
    for _ in range(12):
        letras |= {q["correct"] for q in ai.generate_questions("T", texto)}
    assert len(letras) >= 3  # a certa não fica presa numa letra
    assert ai._clean_questions([{"stem": "x", "options": ["a", "a", "b", "c"], "correct": 0}]) == []
    assert ai._clean_questions([{"stem": "x", "options": ["a", "b", "c", "d"], "correct": 9}]) == []
    s = _fonte_com_questoes(client, auth)
    outro = client.post("/api/auth/register", json={"name": "Outro", "username": "outro", "email": "o@o.com", "password": "uma-senha-boa"}).json()
    h2 = {"Authorization": "Bearer " + outro["token"]}
    assert client.post(f"/api/sources/{s['id']}/generate-questions", headers=h2).status_code == 404
    qid = client.get("/api/questions/practice", headers=auth).json()[0]["id"]
    assert client.post(f"/api/questions/{qid}/answer", json={"choice": 0}, headers=h2).status_code == 404
    assert client.get("/api/exams/new", headers=h2).status_code == 404


def test_dissertativa_correcao_e_flashcard(client, auth):
    s = client.post("/api/sources/text", json={"title": "Deadlock", "text": TEXTO}, headers=auth).json()
    assert client.post(f"/api/sources/{s['id']}/generate-essays", headers=auth).json()["count"] >= 1
    es = client.get("/api/essays", headers=auth).json()
    assert es and es[0]["attempts"] == 0 and "model_answer" not in es[0]
    eid = es[0]["id"]
    assert client.post(f"/api/essays/{eid}/grade", json={"answer": "curto"}, headers=auth).status_code == 422
    r = client.post(f"/api/essays/{eid}/grade", json={"answer": "Resposta que não tem nada a ver com o assunto."}, headers=auth).json()
    assert 0 <= r["score"] <= r["points"] and r["model_answer"] and r["criteria"] and r["can_flashcard"]
    c = client.post(f"/api/essay-attempts/{r['attempt_id']}/flashcard", headers=auth)
    assert c.status_code == 200 and c.json()["back"]
    assert client.post(f"/api/essay-attempts/{r['attempt_id']}/flashcard", headers=auth).status_code == 409
    full = client.post(f"/api/essays/{eid}/grade", json={"answer": " ".join(es[0]["prompt"].split()) + " " + TEXTO}, headers=auth).json()
    assert full["score"] >= r["score"]
    assert client.get("/api/essays", headers=auth).json()[0]["attempts"] == 2
    assert client.get(f"/api/sources/{s['id']}", headers=auth).json()["essay_count"] >= 1


def test_tutor_cita_a_fonte_e_isolamento(client, auth):
    s = client.post("/api/sources/text", json={"title": "Deadlock", "text": TEXTO}, headers=auth).json()
    r = client.post(f"/api/sources/{s['id']}/tutor", json={"question": "O que é deadlock?"}, headers=auth).json()
    assert r["answer"] and r["src"] and r["src"].lower() in " ".join(TEXTO.split()).lower()
    client.post("/api/auth/register", json={"name": "Outro", "username": "outro", "email": "o@y.com", "password": "uma-senha-boa"})
    tok = client.post("/api/auth/login", json={"login": "o@y.com", "password": "uma-senha-boa"}).json()["token"]
    other = {"Authorization": f"Bearer {tok}"}
    assert client.post(f"/api/sources/{s['id']}/tutor", json={"question": "oi?"}, headers=other).status_code == 404


def test_pesquisa_de_tema_e_salvar(client, auth):
    r = client.post("/api/research", json={"topic": "Deadlock em sistemas"}, headers=auth)
    assert r.status_code == 200
    items = r.json()
    assert len(items) == 3 and items[0]["trust"] == "alta"
    assert [i["on"] for i in items] == [True, True, False]  # fórum começa desligado
    ok = [{"title": i["title"], "url": i["url"], "text": i["text"]} for i in items if i["on"]]
    s = client.post("/api/research/save", json={"topic": "Deadlock em sistemas", "items": ok}, headers=auth)
    assert s.status_code == 200 and s.json()["kind"] == "pesquisa" and s.json()["title"].startswith("Pesquisa:")
    assert client.post("/api/research/save", json={"topic": "x y z", "items": []}, headers=auth).status_code == 422
    assert client.post("/api/research", json={"topic": "ab"}, headers=auth).status_code == 422
    assert client.post("/api/research", json={"topic": "Deadlock"}).status_code == 401


def test_pesquisa_gemini_agrupa_por_fonte(monkeypatch):
    from app import ai
    from app.config import settings
    monkeypatch.setattr(settings, "ai_provider", "gemini")  # o padrão, não o "por pessoa"
    cand = {"groundingMetadata": {
        "groundingChunks": [{"web": {"uri": "https://a/1", "title": "pt.wikipedia.org"}}, {"web": {"uri": "https://b/2", "title": "forum.x.com"}}],
        "groundingSupports": [{"segment": {"text": "Frase A."}, "groundingChunkIndices": [0]},
                              {"segment": {"text": "Frase B."}, "groundingChunkIndices": [0, 1]}]}}
    monkeypatch.setattr(ai, "_gemini_search", lambda p: cand)
    out = ai.research_topic("tema qualquer")
    assert out[0]["trust"] == "alta" and out[0]["text"] == "Frase A. Frase B."
    assert out[1]["trust"] == "baixa" and out[1]["on"] is False
    monkeypatch.setattr(ai, "_gemini_search", lambda p: {})
    import pytest
    with pytest.raises(ai.AIError):
        ai.research_topic("tema qualquer")


def test_ai_provider_error_is_structured(client, auth, monkeypatch):
    s = client.post("/api/sources/text", json={"title": "Deadlock", "text": TEXTO}, headers=auth).json()
    assert client.put("/api/settings/ai", json={"mock": False}, headers=auth).status_code == 200  # sem chave nesta conta
    r = client.post(f"/api/sources/{s['id']}/generate-questions", headers=auth)
    assert r.status_code == 502
    d = r.json()["detail"]
    assert d["ai"] is True and d["kind"] == "chave" and d["provider"] == "Gemini"


def test_texto_com_byte_nulo_e_limpo(client, auth):
    """PDFs às vezes deixam o byte NUL no texto; o Postgres recusa. O texto deve ser salvo sem ele."""
    sujo = "PARTE 1 \x00 REVISÃO DE SISTEMAS OPERACIONAIS. " + TEXTO
    r = client.post("/api/sources/upload", files={"file": ("aula.txt", sujo.encode(), "text/plain")}, headers=auth)
    assert r.status_code == 200
    d = client.get(f"/api/sources/{r.json()['id']}", headers=auth).json()
    assert d["chars"] == len(sujo.replace("\x00", "").strip())
    r2 = client.post("/api/sources/text", json={"title": "T\x00x", "text": sujo}, headers=auth)
    assert r2.status_code == 200 and "\x00" not in r2.json()["title"]


def test_health_aceita_head_do_despertador(client):
    assert client.get("/api/health").status_code == 200
    assert client.head("/api/health").status_code == 200
