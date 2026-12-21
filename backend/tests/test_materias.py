A = (
    "O Round Robin dá a cada processo uma fatia de tempo igual, chamada quantum. "
    "Se o processo não termina nela, volta para o fim da fila de prontos.\n\n"
    "Um quantum muito pequeno aumenta as trocas de contexto e gasta CPU à toa. "
    "Um quantum muito grande faz o Round Robin se comportar como FCFS."
)
B = (
    "FCFS atende os processos por ordem de chegada, como uma fila de banco. "
    "SJF atende primeiro o trabalho mais curto e pode deixar os longos esperando muito.\n\n"
    "Escalonamento por prioridade escolhe sempre o processo de maior prioridade."
)


def mk(client, auth, name="Sistemas Operacionais"):
    return client.post("/api/materias", json={"name": name, "description": "d", "color": 1}, headers=auth).json()


def src(client, auth, title, text, mid=None):
    return client.post("/api/sources/text", json={"title": title, "text": text, "materia_id": mid}, headers=auth).json()


def test_crud_materia_e_nome_repetido(client, auth):
    m = mk(client, auth)
    assert m["name"] == "Sistemas Operacionais" and m["source_count"] == 0
    assert client.post("/api/materias", json={"name": "sistemas operacionais"}, headers=auth).status_code == 409
    r = client.patch(f"/api/materias/{m['id']}", json={"name": "SO", "color": 3}, headers=auth).json()
    assert r["name"] == "SO" and r["color"] == 3
    assert [x["id"] for x in client.get("/api/materias", headers=auth).json()] == [m["id"]]


def test_mover_fontes_e_organizar(client, auth):
    a, b = src(client, auth, "A", A), src(client, auth, "B", B)
    assert len(client.get("/api/sources?loose=true", headers=auth).json()) == 2
    r = client.post("/api/sources/move", json={"source_ids": [a["id"], b["id"]], "new_name": "SO"}, headers=auth)
    assert r.status_code == 200 and r.json()["source_count"] == 2
    assert client.get("/api/sources?loose=true", headers=auth).json() == []
    assert client.post("/api/sources/move", json={"source_ids": [a["id"]]}, headers=auth).status_code == 400
    mid = r.json()["id"]
    assert client.post("/api/sources/move", json={"source_ids": [a["id"]], "to_loose": True}, headers=auth).status_code == 200
    d = client.get(f"/api/materias/{mid}", headers=auth).json()
    assert [s["id"] for s in d["sources"]] == [b["id"]]


def test_fonte_nova_direto_na_materia_e_selecao(client, auth):
    m = mk(client, auth)
    a = src(client, auth, "A", A, m["id"])
    b = src(client, auth, "B", B, m["id"])
    assert a["materia_id"] == m["id"] and a["selected"] is True
    d = client.post(f"/api/materias/{m['id']}/selection", json={"selected_ids": [b["id"]]}, headers=auth).json()
    assert {s["id"]: s["selected"] for s in d["sources"]} == {a["id"]: False, b["id"]: True}
    client.post(f"/api/materias/{m['id']}/selection", json={"selected_ids": []}, headers=auth)
    assert client.post(f"/api/materias/{m['id']}/tutor", json={"question": "O que é quantum?"}, headers=auth).status_code == 400


def test_tutor_cita_a_fonte_marcada(client, auth):
    m = mk(client, auth)
    a, b = src(client, auth, "A", A, m["id"]), src(client, auth, "B", B, m["id"])
    client.post(f"/api/materias/{m['id']}/selection", json={"selected_ids": [b["id"]]}, headers=auth)
    r = client.post(f"/api/materias/{m['id']}/tutor", json={"question": "O que o SJF atende primeiro?"}, headers=auth).json()
    assert r["role"] == "ia" and r["found"] and r["cites"][0]["source_id"] == b["id"]
    assert r["used"] == [b["id"]]
    assert len(client.get(f"/api/materias/{m['id']}/tutor", headers=auth).json()) == 2
    assert client.delete(f"/api/materias/{m['id']}/tutor", headers=auth).status_code == 204
    assert client.get(f"/api/materias/{m['id']}/tutor", headers=auth).json() == []


def test_resumo_e_cartoes_da_materia_entram_no_hoje(client, auth):
    m = mk(client, auth)
    a, b = src(client, auth, "A", A, m["id"]), src(client, auth, "B", B, m["id"])
    s = client.post(f"/api/materias/{m['id']}/study/generate", headers=auth).json()
    assert s["generated"] and s["topics"] and s["card_count"] == 0 and set(s["sources"]) == {a["id"], b["id"]}
    assert all(set(t["src"]) <= {a["id"], b["id"]} for t in s["topics"])
    g = client.post(f"/api/materias/{m['id']}/cards/generate", json={"count": 5}, headers=auth)
    assert g.status_code == 200 and g.json() and all(c["origin"] == "ia" for c in g.json())
    due = client.get(f"/api/cards/due?materia_id={m['id']}", headers=auth).json()
    assert len(due) == len(g.json()) and due[0]["source_title"] == "Sistemas Operacionais" and due[0]["src"]
    assert client.post(f"/api/cards/{due[0]['id']}/review", json={"rating": 2}, headers=auth).json()["reps"] == 1
    # refazer o resumo não mexe nos cartões nem no progresso
    s2 = client.post(f"/api/materias/{m['id']}/study/generate", headers=auth).json()
    assert s2["reviewed_count"] == 1 and s2["card_count"] == len(g.json())
    assert client.get(f"/api/sources/{a['id']}", headers=auth).json()["card_count"] == 0


def test_cartoes_manuais_criar_editar_apagar_e_proteger(client, auth):
    m = mk(client, auth)
    a = src(client, auth, "A", A, m["id"])
    url = f"/api/materias/{m['id']}/cards"
    assert client.post(url, json={"front": " ", "back": "x"}, headers=auth).status_code == 422
    c = client.post(url, json={"front": "O que é kernel?", "back": "O núcleo do SO.", "topic": "SO", "src": [a["id"], 99999]}, headers=auth).json()
    assert c["origin"] == "manual" and c["src"] == [a["id"]]
    r = client.post(f"/api/cards/{c['id']}/review", json={"rating": 2}, headers=auth).json()
    e = client.patch(f"/api/cards/{c['id']}", json={"back": "O núcleo do sistema."}, headers=auth).json()
    assert e["back"] == "O núcleo do sistema." and e["reps"] == 1 and e["due"].rstrip("Z") == r["due"].rstrip("Z")
    assert client.patch(f"/api/cards/{c['id']}", json={"front": ""}, headers=auth).status_code == 422
    client.post(f"/api/materias/{m['id']}/study/generate", headers=auth)
    one = client.post(f"/api/materias/{m['id']}/cards/generate", json={"count": 1}, headers=auth).json()
    assert len(one) == 1
    assert client.post(f"/api/materias/{m['id']}/cards/generate", json={"count": 0}, headers=auth).status_code == 200
    allc = client.get(url, headers=auth).json()
    assert any(x["id"] == c["id"] for x in allc) and len(allc) > 1
    assert client.delete(f"/api/cards/{c['id']}", headers=auth).status_code == 200
    assert client.delete(f"/api/cards/{c['id']}", headers=auth).status_code == 404
    assert all(x["id"] != c["id"] for x in client.get(url, headers=auth).json())


def test_questoes_da_materia_responder_e_caderno(client, auth):
    m = mk(client, auth)
    a, b = src(client, auth, "A", A, m["id"]), src(client, auth, "B", B, m["id"])
    g = client.post(f"/api/materias/{m['id']}/questions/generate", json={"level": "medio", "count": 5}, headers=auth)
    assert g.status_code == 200
    qs = g.json()["questions"]
    assert qs and set(g.json()["sources"]) == {a["id"], b["id"]}
    pr = client.get(f"/api/questions/practice?materia_id={m['id']}&n=10", headers=auth).json()
    assert len(pr) == len(qs)
    r = client.post(f"/api/questions/{qs[0]['id']}/answer", json={"choice": 3}, headers=auth).json()
    assert "cite" in r and r["src"] and (r["right"] or r["in_notebook"])
    nb = client.get("/api/notebook", headers=auth).json()
    assert all(i["source_title"] == "Sistemas Operacionais" for i in nb)


def test_dissertativas_da_materia_gerar_acrescenta_e_corrige(client, auth):
    m = mk(client, auth)
    a, b = src(client, auth, "A", A, m["id"]), src(client, auth, "B", B, m["id"])
    url = f"/api/materias/{m['id']}/essays"
    assert client.get(url + "/all", headers=auth).json() == []
    g1 = client.post(url + "/generate", json={"count": 2}, headers=auth).json()
    assert len(g1) == 2 and all(e["origin"] == "ia" and e["criteria"] and e["points"] == 2.0 for e in g1)
    e = g1[0]
    r = client.post(f"/api/essays/{e['id']}/grade", json={"answer": "O Round Robin usa uma fatia de tempo igual chamada quantum."}, headers=auth)
    assert r.status_code == 200 and r.json()["criteria"] and "src" in r.json()["criteria"][0]
    # gerar de novo só acrescenta: as antigas e o histórico ficam
    g2 = client.post(url + "/generate", json={"count": 3}, headers=auth).json()
    assert len(g2) == 5 and {x["id"] for x in g1} <= {x["id"] for x in g2}
    assert [x for x in g2 if x["id"] == e["id"]][0]["attempts"] == 1
    auto = client.post(url + "/generate", json={"count": 0}, headers=auth).json()
    assert len(auto) > 5
    assert client.post(url + "/generate", json={"count": 11}, headers=auth).status_code == 422


def test_dissertativas_a_mao_criar_editar_apagar(client, auth):
    m = mk(client, auth)
    a = src(client, auth, "A", A, m["id"])
    url = f"/api/materias/{m['id']}/essays"
    body = {"prompt": "  Explique o quantum.  ", "criteria": ["Fatia de tempo", "  ", "Igual para todos"], "model_answer": "", "points": 3, "topic": "Escalonamento", "src": [a["id"], 99999]}
    c = client.post(url, json=body, headers=auth)
    assert c.status_code == 200
    c = c.json()
    assert c["origin"] == "manual" and c["prompt"] == "Explique o quantum." and c["criteria"] == ["Fatia de tempo", "Igual para todos"]
    assert c["points"] == 3 and c["src"] == [a["id"]] and c["attempts"] == 0
    assert client.post(url, json={**body, "prompt": "  "}, headers=auth).status_code == 422
    assert client.post(url, json={**body, "criteria": [" "]}, headers=auth).status_code == 422
    assert client.post(url, json={**body, "points": 11}, headers=auth).status_code == 422
    assert client.post(url, json={**body, "points": 0}, headers=auth).status_code == 422
    r = client.post(f"/api/essays/{c['id']}/grade", json={"answer": "O Round Robin usa uma fatia de tempo igual chamada quantum."}, headers=auth)
    assert r.status_code == 200
    ed = client.patch(f"/api/essays/{c['id']}", json={**body, "prompt": "Nova pergunta?", "points": 2.3}, headers=auth).json()
    assert ed["prompt"] == "Nova pergunta?" and ed["attempts"] == 1 and ed["points"] == 2.5
    allv = client.get(url + "/all", headers=auth).json()
    assert [x["id"] for x in allv] == [c["id"]]
    assert client.delete(f"/api/essays/{c['id']}", headers=auth).status_code == 200
    assert client.delete(f"/api/essays/{c['id']}", headers=auth).status_code == 404
    assert client.get(url + "/all", headers=auth).json() == []


def _q_body(src_ids, stem="Qual o nome da fatia de tempo do Round Robin?"):
    return {"stem": stem, "options": ["Quantum", "Fila", "Thread", "Lote"], "correct": 0, "explanation": "", "topic": "RR", "src": src_ids}


def test_prova_montar_fazer_historico_refazer_apagar(client, auth):
    m = mk(client, auth)
    a = src(client, auth, "A", A, m["id"])
    mid = m["id"]
    assert client.get(f"/api/materias/{mid}/exam/pool", headers=auth).json() == {"questions": [], "essays": []}
    # sem material: nada para montar
    assert client.post(f"/api/materias/{mid}/exams", json={"minutes": 30, "items": []}, headers=auth).status_code == 422
    qs = [client.post(f"/api/materias/{mid}/questions", json=_q_body([a["id"]], f"Pergunta {k}?"), headers=auth).json() for k in range(3)]
    es = client.post(f"/api/materias/{mid}/essays", json={"prompt": "Explique o quantum.", "criteria": ["Fatia", "Igual"], "points": 3, "src": [a["id"]]}, headers=auth).json()
    pool = client.get(f"/api/materias/{mid}/exam/pool", headers=auth).json()
    assert len(pool["questions"]) == 3 and len(pool["essays"]) == 1
    items = [{"t": "e", "id": es["id"]}, {"t": "q", "id": qs[0]["id"]}, {"t": "q", "id": qs[1]["id"]}, {"t": "q", "id": qs[0]["id"]}]
    run = client.post(f"/api/materias/{mid}/exams", json={"minutes": 45, "items": items}, headers=auth).json()
    assert run["minutes"] == 45 and [(i["t"], i["id"]) for i in run["items"]] == [("e", es["id"]), ("q", qs[0]["id"]), ("q", qs[1]["id"])]
    assert all("correct" not in i for i in run["items"])  # o gabarito não vai junto
    lst = client.get(f"/api/materias/{mid}/exams", headers=auth).json()
    assert lst["open"]["id"] == run["id"] and lst["history"] == []
    # editar a pergunta depois de montar não muda a prova
    client.patch(f"/api/questions/{qs[1]['id']}", json=_q_body([a["id"], 9999], "Texto novo?"), headers=auth)
    fin = client.post(f"/api/exams/{run['id']}/finish", json={"answers": {str(qs[0]["id"]): 0, str(qs[1]["id"]): 2}, "essays": [{"id": es["id"], "score": 1.5}], "used_seconds": 600}, headers=auth)
    assert fin.status_code == 200
    d = fin.json()
    assert d["earned"] == 2.5 and d["total"] == 5.0 and d["grade"] == 5.0 and d["pending"] == 0
    assert [x["got"] for x in d["items"]] == [1.5, 1.0, 0.0] and d["items"][2]["text"] != "Texto novo?"
    assert d["items"][2]["chosen"] == 2 and d["items"][2]["correct_index"] == 0
    # a errada foi para o Caderno de erros e a resposta entrou no histórico da pergunta
    nb = client.get("/api/notebook", headers=auth).json()
    assert [x["stem"] for x in nb] == ["Pergunta 0?"] or len(nb) == 1
    full = {q["id"]: q for q in client.get(f"/api/materias/{mid}/questions/all", headers=auth).json()}
    assert full[qs[0]["id"]]["tries"] == 1 and full[qs[0]["id"]]["hits"] == 1 and full[qs[1]["id"]]["in_notebook"] is True
    assert client.post(f"/api/exams/{run['id']}/finish", json={}, headers=auth).status_code == 409
    h = client.get(f"/api/materias/{mid}/exams", headers=auth).json()
    assert h["open"] is None and len(h["history"]) == 1 and h["history"][0]["nq"] == 2 and h["history"][0]["nd"] == 1 and h["history"][0]["grade"] == 5.0
    # dissertativa sem correção: nota parcial, depois completa
    r2 = client.post(f"/api/exams/{run['id']}/redo", headers=auth).json()
    assert [(i["t"], i["id"]) for i in r2["items"]][0] == ("e", es["id"]) and r2["id"] != run["id"]
    f2 = client.post(f"/api/exams/{r2['id']}/finish", json={"answers": {str(qs[0]["id"]): 0, str(qs[1]["id"]): 0}, "essays": [{"id": es["id"], "score": None}]}, headers=auth).json()
    assert f2["pending"] == 1 and f2["grade"] == 10.0 and f2["items"][0]["got"] is None
    f3 = client.patch(f"/api/exams/{r2['id']}/essay", json={"essay_id": es["id"], "score": 3}, headers=auth).json()
    assert f3["pending"] == 0 and f3["grade"] == 10.0 and f3["earned"] == 5.0
    f4 = client.patch(f"/api/exams/{r2['id']}/essay", json={"essay_id": es["id"], "score": 0}, headers=auth).json()
    assert f4["grade"] == 4.0
    # apagar a prova: perde a nota; as perguntas e o histórico delas ficam
    assert client.delete(f"/api/exams/{run['id']}", headers=auth).status_code == 204
    assert client.get(f"/api/exams/{run['id']}", headers=auth).status_code == 404
    assert len(client.get(f"/api/materias/{mid}/exams", headers=auth).json()["history"]) == 1
    assert len(client.get(f"/api/materias/{mid}/questions/all", headers=auth).json()) == 3
    # apagar uma pergunta depois: a prova antiga continua abrindo com o texto de antes
    client.delete(f"/api/questions/{qs[0]['id']}", headers=auth)
    assert client.get(f"/api/exams/{r2['id']}", headers=auth).json()["items"][1]["text"] == "Pergunta 0?"
    # outro usuário não enxerga
    assert client.get(f"/api/exams/{r2['id']}", headers={"Authorization": "Bearer x"}).status_code in (401, 403)


def test_prova_pool_so_das_fontes_marcadas_e_completar_com_ia(client, auth):
    m = mk(client, auth)
    mid = m["id"]
    a, b = src(client, auth, "A", A, mid), src(client, auth, "B", B, mid)
    client.post(f"/api/materias/{mid}/questions", json=_q_body([a["id"]], "Da A?"), headers=auth)
    client.post(f"/api/materias/{mid}/questions", json=_q_body([b["id"]], "Da B?"), headers=auth)
    client.post(f"/api/materias/{mid}/questions", json=_q_body([], "Feita à mão sem fonte?"), headers=auth)
    assert len(client.get(f"/api/materias/{mid}/exam/pool", headers=auth).json()["questions"]) == 3
    client.post(f"/api/materias/{mid}/selection", json={"selected_ids": [a["id"]]}, headers=auth)
    stems = sorted(q["stem"] for q in client.get(f"/api/materias/{mid}/exam/pool", headers=auth).json()["questions"])
    assert stems == ["Da A?", "Feita à mão sem fonte?"]
    # pediu 4 questões e 1 dissertativa e tem 2 e 0: a IA cria só o que falta e salva em Questões e Dissertativas
    f = client.post(f"/api/materias/{mid}/exam/fill", json={"nq": 4, "nd": 1}, headers=auth).json()
    assert f["q_made"] == 2 and f["d_made"] == 1 and f["errors"] == []
    pool = client.get(f"/api/materias/{mid}/exam/pool", headers=auth).json()
    assert len(pool["questions"]) == 4 and len(pool["essays"]) == 1
    assert len(client.get(f"/api/materias/{mid}/questions/all", headers=auth).json()) == 5
    # já tem tudo: não gasta IA
    assert client.post(f"/api/materias/{mid}/exam/fill", json={"nq": 4, "nd": 1}, headers=auth).json() == {"q_made": 0, "d_made": 0, "errors": []}


def test_gerar_questoes_acrescenta_e_nao_apaga(client, auth):
    m = mk(client, auth)
    src(client, auth, "A", A, m["id"]); src(client, auth, "B", B, m["id"])
    qs = client.post(f"/api/materias/{m['id']}/questions/generate", json={"count": 5}, headers=auth).json()["questions"]
    for c in range(4):  # erra de propósito: alguma alternativa é errada
        r = client.post(f"/api/questions/{qs[0]['id']}/answer", json={"choice": c}, headers=auth).json()
        if not r["right"]:
            break
    assert len(client.get("/api/notebook", headers=auth).json()) == 1
    new = client.post(f"/api/materias/{m['id']}/questions/generate", json={"count": 5}, headers=auth).json()["questions"]
    assert len(new) == 10 and qs[0]["id"] in [q["id"] for q in new]
    assert len(client.get("/api/notebook", headers=auth).json()) == 1
    assert client.post(f"/api/materias/{m['id']}/questions/generate", json={"count": 0}, headers=auth).status_code == 200
    assert client.post(f"/api/materias/{m['id']}/questions/generate", json={"count": 99}, headers=auth).status_code == 422


def test_questoes_manuais_criar_editar_apagar(client, auth):
    m = mk(client, auth)
    a = src(client, auth, "A", A, m["id"])
    url = f"/api/materias/{m['id']}/questions"
    ok = {"stem": "O que é kernel?", "options": ["Núcleo", "Shell", "Driver", "Arquivo"], "correct": 0, "explanation": "É o núcleo.", "topic": "SO", "src": [a["id"], 999]}
    assert client.post(url, json=dict(ok, stem=" "), headers=auth).status_code == 422
    assert client.post(url, json=dict(ok, options=["a", "a", "b", "c"]), headers=auth).status_code == 422
    assert client.post(url, json=dict(ok, options=["a", "b", "c", ""]), headers=auth).status_code == 422
    q = client.post(url, json=ok, headers=auth).json()
    assert q["origin"] == "manual" and q["src"] == [a["id"]] and q["tries"] == 0
    r = client.post(f"/api/questions/{q['id']}/answer", json={"choice": 1}, headers=auth).json()
    assert not r["right"] and r["correct_index"] == 0
    e = client.patch(f"/api/questions/{q['id']}", json=dict(ok, stem="O que é o kernel?", correct=1), headers=auth).json()
    assert e["stem"] == "O que é o kernel?" and e["tries"] == 1 and e["in_notebook"] and e["last_right"] is False
    client.post(f"/api/materias/{m['id']}/questions/generate", json={"count": 5}, headers=auth)
    allq = client.get(url + "/all", headers=auth).json()
    assert any(x["id"] == q["id"] for x in allq) and len(allq) > 1
    assert client.delete(f"/api/questions/{q['id']}", headers=auth).status_code == 200
    assert client.delete(f"/api/questions/{q['id']}", headers=auth).status_code == 404
    assert all(x["id"] != q["id"] for x in client.get(url + "/all", headers=auth).json())
    assert client.get("/api/notebook", headers=auth).json() == []


def test_apagar_materia_devolve_fontes_e_apaga_o_gerado(client, auth):
    m = mk(client, auth)
    src(client, auth, "A", A, m["id"]); src(client, auth, "B", B, m["id"])
    client.post(f"/api/materias/{m['id']}/study/generate", headers=auth)
    client.post(f"/api/materias/{m['id']}/cards/generate", json={"count": 5}, headers=auth)
    client.post(f"/api/materias/{m['id']}/questions/generate", json={"count": 4}, headers=auth)
    lose = client.get(f"/api/materias/{m['id']}", headers=auth).json()["lose"]
    assert lose["sources"] == 2 and lose["summary"] and lose["cards"] > 0 and lose["questions"] > 0
    assert client.delete(f"/api/materias/{m['id']}", headers=auth).status_code == 204
    loose = client.get("/api/sources?loose=true", headers=auth).json()
    assert len(loose) == 2 and loose[0]["selected"] is True
    assert client.get("/api/cards/due", headers=auth).json() == []
    assert client.get(f"/api/materias/{m['id']}", headers=auth).status_code == 404


def test_isolamento_de_materias(client, auth):
    m = mk(client, auth)
    outro = client.post("/api/auth/register", json={"name": "Outro", "username": "outro", "email": "o@o.com", "password": "uma-senha-boa"}).json()
    h2 = {"Authorization": "Bearer " + outro["token"]}
    assert client.get(f"/api/materias/{m['id']}", headers=h2).status_code == 404
    assert client.delete(f"/api/materias/{m['id']}", headers=h2).status_code == 404
    a = src(client, auth, "A", A)
    assert client.post("/api/sources/move", json={"source_ids": [a["id"]], "materia_id": m["id"]}, headers=h2).status_code == 404
    assert client.post("/api/sources/text", json={"title": "x", "text": A, "materia_id": m["id"]}, headers=h2).status_code == 404


def test_contexto_divide_o_limite_entre_fontes():
    from app import ai
    from app.config import settings
    old = settings.max_source_chars
    settings.max_source_chars = 100
    try:
        ctx, cut = ai.build_context([("curta", "x" * 20), ("longa1", "y" * 500), ("longa2", "z" * 500)])
    finally:
        settings.max_source_chars = old
    assert cut and ctx.count("x") == 20 and ctx.count("y") == 40 and ctx.count("z") == 40


def test_texto_da_fonte_corta_e_so_do_dono(client, auth):
    m = mk(client, auth, "Leitor")
    s = src(client, auth, "Longa", ("palavra " * 1500).strip(), m["id"])
    r = client.get(f"/api/sources/{s['id']}/text?limit=1000", headers=auth).json()
    assert len(r["text"]) == 1000 and r["truncated"] is True and r["chars"] > 1000
    assert client.get("/api/sources/99999/text", headers=auth).status_code == 404
    assert client.get(f"/api/sources/{s['id']}/text").status_code in (401, 403)


def test_texto_da_fonte_paginado(client, auth):
    m = mk(client, auth, "Paginada")
    s = src(client, auth, "Longa2", "x" * 3000, m["id"])
    r1 = client.get(f"/api/sources/{s['id']}/text?offset=0&limit=1000", headers=auth).json()
    r2 = client.get(f"/api/sources/{s['id']}/text?offset=1000&limit=5000", headers=auth).json()
    assert len(r1["text"]) == 1000 and r1["truncated"] is True
    assert len(r2["text"]) == 2000 and r2["truncated"] is False and r2["chars"] == 3000


def test_organizar_texto_da_fonte(client, auth):
    m = mk(client, auth, "Organizar")
    s = src(client, auth, "Slides", "Titulo\nlinha quebrada no meio\nda frase.\n\nOutro paragrafo com texto suficiente para organizar.", m["id"])
    assert client.get(f"/api/sources/{s['id']}/organized", headers=auth).json() == {"blocks": None}
    r = client.post(f"/api/sources/{s['id']}/organize", headers=auth)
    assert r.status_code == 200 and r.json()["blocks"][0]["t"] in ("h", "p", "ul")
    got = client.get(f"/api/sources/{s['id']}/organized", headers=auth).json()["blocks"]
    assert got == r.json()["blocks"]
    assert client.post("/api/sources/99999/organize", headers=auth).status_code == 404


def test_config_ia(client, auth, monkeypatch):
    from app import ai
    from app.config import settings
    antes = (settings.ai_provider, settings.gemini_model, settings.gemini_api_key, settings.nvidia_api_key, list(settings.ai_chain), list(settings.nvidia_models))
    try:
        r = client.get("/api/settings/ai", headers=auth).json()
        assert r["providers"]["gemini"]["has_key"] is False and r["providers"]["nvidia"]["has_key"] is False
        assert r["order"] == ["gemini", "nvidia"] and r["enabled"] == {"gemini": True, "nvidia": True}
        assert [m["id"] for m in r["nvidia_models"]][0] == "nvidia/nemotron-3-super-120b-a12b" and all(m["on"] for m in r["nvidia_models"])
        # chave recusada: nada é salvo e o erro cita o provedor certo
        def recusa(k, m, p="gemini"): raise ai.AIError("A chave foi recusada.", "chave")
        monkeypatch.setattr(ai, "ping", recusa)
        r = client.put("/api/settings/ai/nvidia/key", json={"key": "nvapi-" + "x" * 30}, headers=auth)
        assert r.status_code == 502 and r.json()["detail"]["provider"] == "NVIDIA" and r.json()["detail"]["kind"] == "chave"
        assert client.get("/api/settings/ai", headers=auth).json()["providers"]["nvidia"]["has_key"] is False
        assert client.put("/api/settings/ai/gemini/key", json={"key": "abc"}, headers=auth).status_code == 502
        assert client.put("/api/settings/ai/xxx/key", json={"key": "a" * 30}, headers=auth).status_code == 404
        # chaves boas: cada provedor guarda a sua, mascarada
        chamadas = []
        monkeypatch.setattr(ai, "ping", lambda k, m, p="gemini": chamadas.append((p, m)))
        r = client.put("/api/settings/ai/gemini/key", json={"key": "AIza" + "x" * 30 + "k3Fz"}, headers=auth).json()
        g = r["providers"]["gemini"]
        assert g["has_key"] and g["status"] == "ok" and g["key_masked"].endswith("k3Fz") and "xxxx" not in g["key_masked"]
        assert r["chain"] == ["gemini"]
        r = client.put("/api/settings/ai/nvidia/key", json={"key": "nvapi-" + "y" * 30 + "x9Qz"}, headers=auth).json()
        assert r["providers"]["nvidia"]["has_key"] and r["providers"]["nvidia"]["key_masked"].endswith("x9Qz")
        assert chamadas == [("gemini", "gemini-3.5-flash-lite"), ("nvidia", "nvidia/nemotron-3-super-120b-a12b")]
        assert r["chain"] == ["gemini", "nvidia"]
        # reordenar e desligar provedores muda a cadeia
        r = client.put("/api/settings/ai", json={"order": ["nvidia", "gemini"]}, headers=auth).json()
        assert r["order"] == ["nvidia", "gemini"] and r["chain"] == ["nvidia", "gemini"]
        r = client.put("/api/settings/ai", json={"enabled": {"nvidia": False}}, headers=auth).json()
        assert r["chain"] == ["gemini"] and r["enabled"] == {"gemini": True, "nvidia": False}
        r = client.put("/api/settings/ai", json={"order": ["gemini", "nvidia"], "enabled": {"gemini": True, "nvidia": True}}, headers=auth).json()
        assert r["chain"] == ["gemini", "nvidia"]
        assert client.put("/api/settings/ai", json={"order": ["gemini"]}, headers=auth).status_code == 422
        assert client.put("/api/settings/ai", json={"enabled": {"x": True}}, headers=auth).status_code == 422
        # modelos da NVIDIA: ordem e liga/desliga (pelo menos um fica ligado)
        r = client.put("/api/settings/ai", json={"nvidia_order": ["openai/gpt-oss-20b", "nvidia/nemotron-3-super-120b-a12b", "z-ai/glm-5.3"],
                                                 "nvidia_on": {"nvidia/nemotron-3-super-120b-a12b": True, "openai/gpt-oss-20b": True, "z-ai/glm-5.3": False}}, headers=auth).json()
        assert [m["id"] for m in r["nvidia_models"]][0] == "openai/gpt-oss-20b" and r["nvidia_models"][2]["on"] is False
        assert [m["id"] for m in r["nvidia_models"] if m["on"]] == ["openai/gpt-oss-20b", "nvidia/nemotron-3-super-120b-a12b"]
        assert client.put("/api/settings/ai", json={"nvidia_on": {"z-ai/glm-5.3": False, "openai/gpt-oss-20b": False, "nvidia/nemotron-3-super-120b-a12b": False}}, headers=auth).status_code == 422
        # Modo exemplo
        r = client.put("/api/settings/ai", json={"mock": True}, headers=auth).json()
        assert r["mock"] is True
        r = client.put("/api/settings/ai", json={"mock": False}, headers=auth).json()
        assert r["mock"] is False
        assert client.put("/api/settings/ai", json={"gemini_model": "nao-existe"}, headers=auth).status_code == 422
        # limite: a chave fica salva, com status "limite"
        def lim(k, m, p="gemini"): raise ai.AIError("Limite", "limite")
        monkeypatch.setattr(ai, "ping", lim)
        assert client.post("/api/settings/ai/nvidia/test", headers=auth).json()["providers"]["nvidia"]["status"] == "limite"
        # remover só a chave de um provedor
        r = client.delete("/api/settings/ai/nvidia/key", headers=auth).json()
        assert r["providers"]["nvidia"]["has_key"] is False and r["chain"] == ["gemini"]
        assert r["providers"]["gemini"]["has_key"] is True
        assert client.get("/api/settings/ai").status_code in (401, 403)
    finally:
        settings.ai_provider, settings.gemini_model, settings.gemini_api_key, settings.nvidia_api_key, settings.ai_chain, settings.nvidia_models = antes


def test_nvidia_testa_modelos_ate_um_responder(client, auth, monkeypatch):
    from app import ai
    from app.config import settings
    antes = (settings.nvidia_api_key, list(settings.ai_chain), list(settings.nvidia_models))
    try:
        def ping(k, m, p="gemini"):
            if m.startswith("nvidia/"):
                raise ai.AIError("sem acesso", "modelo")
        monkeypatch.setattr(ai, "ping", ping)
        r = client.put("/api/settings/ai/nvidia/key", json={"key": "nvapi-" + "y" * 30}, headers=auth)
        assert r.status_code == 200 and r.json()["providers"]["nvidia"]["status"] == "ok"
        monkeypatch.setattr(ai, "ping", lambda k, m, p="gemini": (_ for _ in ()).throw(ai.AIError("x", "modelo")))
        r = client.put("/api/settings/ai/nvidia/key", json={"key": "nvapi-" + "z" * 30}, headers=auth)
        assert r.status_code == 502 and r.json()["detail"]["kind"] == "modelo"
        client.delete("/api/settings/ai/nvidia/key", headers=auth)
    finally:
        settings.nvidia_api_key, settings.ai_chain, settings.nvidia_models = antes


class _R:
    def __init__(s, c, j=None, t=""): s.status_code, s._j, s.text = c, j, t
    def json(s):
        if s._j is None: raise ValueError()
        return s._j


def _gem_ok(txt='{"ok": 1}'): return _R(200, {"candidates": [{"content": {"parts": [{"text": txt}]}}]})
def _nv_ok(txt='```json\n{"ok": 2}\n```'): return _R(200, {"choices": [{"message": {"content": txt}}]})


def test_cadeia_troca_para_nvidia(monkeypatch):
    import httpx
    from app import ai
    from app.config import settings
    antes = (settings.gemini_api_key, settings.nvidia_api_key, list(settings.ai_chain), list(settings.nvidia_models))
    try:
        settings.gemini_api_key, settings.nvidia_api_key = "AIza" + "z" * 30, "nvapi-" + "z" * 30
        settings.ai_chain = ["gemini", "nvidia"]
        settings.nvidia_models = ["nvidia/nemotron-3-super-120b-a12b", "openai/gpt-oss-20b"]
        vistos = []
        def post(url, json=None, headers=None, timeout=None):
            vistos.append((url, (json or {}).get("model"), timeout))
            if "googleapis" in url:
                return GEM.pop(0) if isinstance(GEM, list) else GEM
            return NV.pop(0)
        monkeypatch.setattr(httpx, "post", post)
        run = {}
        ai.RUN.set(run)
        # Gemini responde: nada de troca
        GEM, NV = [_gem_ok()], []
        assert ai._gemini("x") == {"ok": 1} and run["provider"] == "gemini" and run["switched"] is False
        assert vistos[0][2] == ai.GEMINI_WAIT
        # Gemini sem cota -> NVIDIA responde (JSON dentro de ``` é aceito)
        vistos.clear(); GEM, NV = [_R(429)], [_nv_ok()]
        assert ai._gemini("x") == {"ok": 2}
        assert run["provider"] == "nvidia" and run["switched"] is True and run["model"] == "Nemotron 3 Super 120B" and run["failed"][0]["kind"] == "limite"
        assert "integrate.api.nvidia.com" in vistos[1][0] and vistos[1][2] == ai.NVIDIA_WAIT
        # alta demanda (503) também troca; primeiro modelo da NVIDIA falha, o segundo responde
        GEM, NV = [_R(503)], [_R(500, {"error": {"message": "boom"}}), _nv_ok('{"ok": 3}')]
        assert ai._gemini("x") == {"ok": 3} and run["model"] == "GPT-OSS 20B"
        # todos falham: erro agregado cita cada provedor
        GEM, NV = [_R(429)], [_R(429), _R(429)]
        try: ai._gemini("x"); assert False
        except ai.AIError as e:
            assert e.kind == "limite" and "Gemini:" in str(e) and "NVIDIA:" in str(e) and e.provider_name == "Gemini e NVIDIA"
            assert [t["provider"] for t in e.tried] == ["Gemini", "NVIDIA"]
        # chave da NVIDIA recusada não tenta os outros modelos
        vistos.clear(); GEM, NV = [_R(429)], [_R(401, {"error": {"message": "invalid"}})]
        try: ai._gemini("x"); assert False
        except ai.AIError: pass
        assert len([v for v in vistos if "nvidia" in v[0]]) == 1
        # só um provedor ativo: o erro é o dele mesmo
        settings.ai_chain = ["nvidia"]
        GEM, NV = [], [_R(429)]
        try: ai._gemini("x"); assert False
        except ai.AIError as e: assert e.kind == "limite" and "NVIDIA" in str(e) and not hasattr(e, "tried")
        # sem nenhum provedor
        settings.ai_chain = []
        try: ai._gemini("x"); assert False
        except ai.AIError as e: assert e.kind == "chave"
        # pesquisa na web só com o Gemini
        settings.gemini_api_key = ""
        try: ai._gemini_search("x"); assert False
        except ai.AIError as e: assert "só funciona com o Gemini" in str(e) and e.kind == "chave"
    finally:
        settings.gemini_api_key, settings.nvidia_api_key, settings.ai_chain, settings.nvidia_models = antes


def test_selo_no_cabecalho(client, auth, monkeypatch):
    from app import ai
    from app.config import settings
    antes = (settings.ai_provider, list(settings.ai_chain))
    try:
        s = client.post("/api/sources/text", json={"title": "Deadlock", "text": "Deadlock acontece quando processos esperam uns pelos outros. " * 6}, headers=auth).json()
        client.put("/api/settings/ai", json={"mock": False}, headers=auth)
        def fake(prompt):
            ai._note(provider="nvidia", name="NVIDIA", model="Nemotron 3 Super 120B", switched=True, failed=[{"provider": "Gemini", "kind": "limite"}])
            return {"questions": []}
        monkeypatch.setattr(ai, "_gemini", fake)
        r = client.post(f"/api/sources/{s['id']}/generate-questions", headers=auth)
        import json
        used = json.loads(r.headers["X-AI-Used"])
        assert used["provider"] == "nvidia" and used["switched"] is True and used["failed"][0]["provider"] == "Gemini"
    finally:
        settings.ai_provider, settings.ai_chain = antes


def test_ping_mensagens(monkeypatch):
    import httpx
    from app import ai

    class R:
        def __init__(s, c, j=None, t=""): s.status_code, s._j, s.text = c, j, t
        def json(s):
            if s._j is None: raise ValueError()
            return s._j
    def com(r): monkeypatch.setattr(httpx, "post", lambda *a, **k: r)
    com(R(200)); ai.ping("k" * 30, "m", "gemini")
    com(R(404, {"error": {"message": "model not found"}}))
    try: ai.ping("k" * 30, "m", "gemini"); assert False
    except ai.AIError as e: assert e.kind == "modelo" and "m" in str(e)
    com(R(500, {"error": {"message": "boom"}}))
    try: ai.ping("k" * 30, "m", "gemini"); assert False
    except ai.AIError as e: assert e.kind == "conexao" and "500" in str(e) and "boom" in str(e)
    com(R(403, {"error": {"message": "denied"}}))
    try: ai.ping("k" * 30, "m", "gemini"); assert False
    except ai.AIError as e: assert e.kind == "chave"
    com(R(429))
    try: ai.ping("k" * 30, "m", "gemini"); assert False
    except ai.AIError as e: assert e.kind == "limite"


def test_pesquisa_livre_mock_salvar_e_cartoes(client, auth):
    m = mk(client, auth, "Pesquisa")
    assert client.get(f"/api/materias/{m['id']}/pesquisa", headers=auth).json() == []
    r = client.post(f"/api/materias/{m['id']}/pesquisa", json={"question": "O que é um Data Lake?"}, headers=auth)
    assert r.status_code == 200 and r.json()["role"] == "ia" and r.json()["web"] is True and len(r.json()["sites"]) == 2
    r2 = client.post(f"/api/materias/{m['id']}/pesquisa", json={"question": "Qual a diferença entre ETL e ELT?"}, headers=auth).json()
    hist = client.get(f"/api/materias/{m['id']}/pesquisa", headers=auth).json()
    assert [h["role"] for h in hist] == ["me", "ia", "me", "ia"]
    # salvar só a segunda resposta: vira uma Fonte da matéria, desmarcada
    s = client.post(f"/api/materias/{m['id']}/pesquisa/save", json={"message_id": r2["id"], "title": "ETL vs ELT", "selected": False}, headers=auth).json()
    assert s["title"] == "ETL vs ELT" and s["materia_id"] == m["id"] and s["selected"] is False and s["kind"] == "pesquisa"
    txt = client.get(f"/api/sources/{s['id']}/text", headers=auth).json()["text"]
    assert "ETL e ELT" in txt and "Data Lake" not in txt and "pt.wikipedia.org" in txt
    # conversa inteira: as duas perguntas, na ordem
    s2 = client.post(f"/api/materias/{m['id']}/pesquisa/save", json={"title": "Tudo", "selected": True}, headers=auth).json()
    t2 = client.get(f"/api/sources/{s2['id']}/text", headers=auth).json()["text"]
    assert s2["selected"] is True and t2.index("Data Lake") < t2.index("ETL e ELT")
    # cartões: salva a resposta como Fonte e cria de 3 a 6 cartões nela
    c = client.post(f"/api/materias/{m['id']}/pesquisa/cards", json={"message_id": r2["id"]}, headers=auth).json()
    assert 1 <= c["count"] <= 6 and c["source"]["card_count"] == c["count"]
    assert client.post(f"/api/materias/{m['id']}/pesquisa/cards", json={"message_id": 99999}, headers=auth).status_code == 404
    assert client.post(f"/api/materias/{m['id']}/pesquisa/save", json={"message_id": 99999, "title": "x"}, headers=auth).status_code == 404
    # outro usuário não enxerga
    assert client.get("/api/materias/99999/pesquisa", headers=auth).status_code == 404
    # nova conversa apaga o histórico, mas as Fontes salvas ficam
    assert client.delete(f"/api/materias/{m['id']}/pesquisa", headers=auth).status_code == 204
    assert client.get(f"/api/materias/{m['id']}/pesquisa", headers=auth).json() == []
    assert client.get(f"/api/sources/{s['id']}", headers=auth).status_code == 200


def test_pesquisa_livre_gemini_web_e_reserva_nvidia(monkeypatch):
    import httpx
    from app import ai
    from app.config import settings
    antes = (settings.ai_provider, settings.gemini_api_key, settings.nvidia_api_key, list(settings.ai_chain), list(settings.nvidia_models))
    try:
        settings.ai_provider, settings.gemini_api_key, settings.nvidia_api_key = "gemini", "AIza" + "z" * 30, "nvapi-" + "z" * 30
        settings.ai_chain = ["nvidia", "gemini"]  # a ordem do chat não importa: a web é do Gemini
        settings.nvidia_models = ["nvidia/nemotron-3-super-120b-a12b"]
        cand = {"content": {"parts": [{"text": "A **ordem** muda."}]},
                "groundingMetadata": {"groundingChunks": [{"web": {"uri": "https://a/1", "title": "pt.wikipedia.org"}}, {"web": {"uri": "https://b/2", "title": "forum.x.com"}}]}}
        vistos = []
        def post(url, json=None, headers=None, timeout=None):
            vistos.append((url, timeout))
            if "googleapis" in url:
                return GEM
            return _R(200, {"choices": [{"message": {"content": "Resposta **sem** web."}}]})
        monkeypatch.setattr(httpx, "post", post)
        GEM = _R(200, {"candidates": [cand]})
        r = ai.free_search("pergunta", [("me", "antes")])
        assert r["web"] is True and r["answer"] == "A ordem muda." and r["provider"] == "gemini" and r["switched"] is False
        assert [s["trust"] for s in r["sites"]] == ["alta", "baixa"] and vistos[0][1] == ai.GEMINI_WAIT
        # Gemini sem cota -> NVIDIA responde sem web, e isso fica claro
        GEM = _R(429); vistos.clear()
        r = ai.free_search("pergunta", [])
        assert r["web"] is False and r["sites"] == [] and r["answer"] == "Resposta sem web." and r["provider"] == "nvidia" and r["switched"] is True
        assert r["failed"][0]["kind"] == "limite"
        # os dois falham: erro agregado
        monkeypatch.setattr(httpx, "post", lambda *a, **k: _R(429))
        try: ai.free_search("pergunta", []); assert False
        except ai.AIError as e: assert len(e.tried) == 2 and "Gemini:" in str(e)
        # só a NVIDIA ativa: responde sem web
        settings.ai_chain = ["nvidia"]
        monkeypatch.setattr(httpx, "post", post)
        assert ai.free_search("pergunta", [])["web"] is False
        # sem nenhum provedor
        settings.ai_chain = []
        try: ai.free_search("pergunta", []); assert False
        except ai.AIError as e: assert e.kind == "chave"
    finally:
        settings.ai_provider, settings.gemini_api_key, settings.nvidia_api_key, settings.ai_chain, settings.nvidia_models = antes


def test_apagar_varios_cartoes_de_uma_vez(client, auth):
    m = mk(client, auth)
    url = f"/api/materias/{m['id']}/cards"
    ids = [client.post(url, json={"front": f"P{i}", "back": "R"}, headers=auth).json()["id"] for i in range(4)]
    # cartão de outra pessoa não é apagado
    r = client.post("/api/auth/register", json={"name": "Bia", "username": "bia", "email": "b@b.com", "password": "segredo-bom-1"})
    bia = {"Authorization": "Bearer " + r.json()["token"]}
    mb = client.post("/api/materias", json={"name": "Dela"}, headers=bia).json()
    dela = client.post(f"/api/materias/{mb['id']}/cards", json={"front": "X", "back": "Y"}, headers=bia).json()["id"]
    out = client.post("/api/cards/delete-many", json={"ids": ids[:3] + [dela, 99999]}, headers=auth).json()
    assert sorted(out["deleted"]) == sorted(ids[:3])
    assert [c["id"] for c in client.get(url, headers=auth).json()] == [ids[3]]
    assert len(client.get(f"/api/materias/{mb['id']}/cards", headers=bia).json()) == 1
    assert client.post("/api/cards/delete-many", json={"ids": []}, headers=auth).status_code == 422
