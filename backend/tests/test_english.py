from app.english import parse, parse_marked

COURSE = """CIMV 5.0 | Jack Hannaford                         1

        Jack Hannaford | Part 06
Texto linha a linha

When the farmer came back,
Quando o fazendeiro voltou,

his wife told him all about how a messenger had come from Heaven.
a esposa dele contou para ele tudo sobre como um mensageiro tinha vindo
do céu.

“You are a foolish woman!” shouted the farmer.
“Você é uma mulher tola!”, gritou o fazendeiro.

The husband did not agree with what she said,
O marido não concordou com o que ela disse,

            © 2019 | Curso de Inglês

before he got too far away.
antes que ele chegasse/ficasse muito longe.

Texto para treinamento:

When the farmer came back, his wife told him all
about how a messenger had come from Heaven. “You are a foolish woman!”
shouted the farmer. The husband did not agree with what she said,
before he got too far away.
"""


def test_parse_bilingual_course_text():
    pairs = parse(COURSE)
    assert len(pairs) == 5 and all(pt for _, pt in pairs)
    assert pairs[0] == ("When the farmer came back,", "Quando o fazendeiro voltou,")
    assert pairs[1][1].endswith("do céu.")
    assert pairs[-1] == ("before he got too far away.", "antes que ele chegasse/ficasse muito longe.")
    assert not any("CIMV" in e or "Curso" in e for e, _ in pairs)


def test_parse_plain_text_splits_sentences():
    p = parse("Once upon a time, a farmer lived in a village. He was poor! Was he happy? Yes.")
    assert [e for e, _ in p] == ["Once upon a time, a farmer lived in a village.", "He was poor!", "Was he happy?", "Yes."]
    assert all(pt == "" for _, pt in p)


def test_text_translate_word_and_review(client, auth):
    r = client.post("/api/en/texts", json={"title": "Story", "text": "A farmer lived in a village. His wife was kind. They had a horse."}, headers=auth)
    assert r.status_code == 200, r.text
    t = r.json()["text"]
    assert t["n"] == 3 and r.json()["found"] == 0
    det = client.get(f"/api/en/texts/{t['id']}", headers=auth).json()
    s0 = det["sentences"][0]
    assert s0["pt"] == "" and s0["pt_src"] == ""
    tr = client.post(f"/api/en/texts/{t['id']}/translate", json={"idx": 1}, headers=auth).json()
    assert len(tr) == 3 and all(x["pt_src"] == "ia" and x["pt"] for x in tr)
    ed = client.patch(f"/api/en/sentences/{s0['id']}", json={"pt": "Um fazendeiro morava numa vila."}, headers=auth).json()
    assert ed["pt_src"] == "voce"
    w = client.post(f"/api/en/sentences/{s0['id']}/word", json={"word": "Farmer"}, headers=auth).json()
    assert w["meaning"] and w["saved"] is False
    sv = client.post(f"/api/en/sentences/{s0['id']}/save-word", json={"word": "farmer"}, headers=auth).json()
    assert sv["existed"] is False and sv["card"]["deck"] == "en" and sv["card"]["topic"].startswith("A farmer")
    again = client.post(f"/api/en/sentences/{s0['id']}/save-word", json={"word": "farmer"}, headers=auth).json()
    assert again["existed"] is True
    man = client.post("/api/en/words", json={"front_html": "brave", "back_html": "corajoso", "topic": "A brave man."}, headers=auth)
    assert man.status_code == 200 and man.json()["origin"] == "manual"
    words = client.get("/api/en/words", headers=auth).json()
    assert len(words) == 2
    due = client.get("/api/cards/due?deck=en", headers=auth).json()
    assert {c["front"] for c in due} == {"farmer", "brave"} and due[0]["mat_name"] == "Inglês"
    assert client.get("/api/en/summary", headers=auth).json() == {"texts": 1, "words": 2, "due": 2}
    client.patch(f"/api/en/texts/{t['id']}", json={"pos": 2}, headers=auth)
    assert client.get("/api/en/texts", headers=auth).json()[0]["pos"] == 2
    assert client.delete(f"/api/en/texts/{t['id']}", headers=auth).status_code == 204
    assert len(client.get("/api/en/words", headers=auth).json()) == 2  # as palavras ficam


def test_from_sources_and_isolation(client, auth):
    mid = client.post("/api/materias", json={"name": "Inglês", "description": "", "color": 0, "cover": ""}, headers=auth).json()["id"]
    sid = client.post("/api/sources/text", json={"title": "Jack 001", "text": "The farmer went to the market. He was happy with the day.", "materia_id": mid}, headers=auth).json()["id"]
    lst = client.get("/api/en/sources", headers=auth).json()
    assert lst[0]["materia"] == "Inglês" and lst[0]["sources"][0]["english"] is True
    made = client.post("/api/en/texts/from-sources", json={"ids": [sid]}, headers=auth).json()
    assert made[0]["materia"] == "Inglês" and made[0]["kind"] == "fonte"
    assert client.post("/api/en/texts/from-sources", json={"ids": [sid]}, headers=auth).status_code == 400
    other = client.post("/api/auth/register", json={"name": "Bia", "username": "bia", "email": "b@b.com", "password": "segredo-bom-1"}).json()["token"]
    assert client.get(f"/api/en/texts/{made[0]['id']}", headers={"Authorization": "Bearer " + other}).status_code == 404


NUMBERED = """READING PRACTICE / INGLÊS
A Small Act of Kindness

01     Every morning, Emma walks to a small park near her house. She likes the quiet streets
       and the sound of the birds.

02     "Can I sit with you?" Emma asks. "Of course!" he answers. His name is George.

   DICA DE ESTUDO
   Leia primeiro sem olhar a tradução.

TRADUÇÃO / PORTUGUÊS

01     Todas as manhãs, Emma caminha até um pequeno parque perto de sua casa. Ela
       gosta das ruas tranquilas e do som dos pássaros.

02     "Posso me sentar com você?", Emma pergunta. "Claro!", ele responde. Seu nome é George.
"""


def test_parse_numbered_paragraphs():
    p = parse(NUMBERED)
    assert len(p) == 5 and all(pt for _, pt in p)
    assert p[1] == ("She likes the quiet streets and the sound of the birds.", "Ela gosta das ruas tranquilas e do som dos pássaros.")
    assert p[2] == ('"Can I sit with you?" Emma asks.', '"Posso me sentar com você?", Emma pergunta.')
    assert not any("DICA" in e or "READING" in e for e, _ in p)


def test_organize_keeps_only_text_from_document(client, auth, monkeypatch):
    from app import ai, english
    doc = "Lesson 1\nThe man walked home. O homem andou para casa.\nHe was tired. Ele estava cansado.\nDica: leia em voz alta."
    monkeypatch.setattr(english, "settings", __import__("types").SimpleNamespace(ai_provider="gemini"))
    monkeypatch.setattr(ai, "_gemini", lambda prompt: {"pairs": [
        {"en": "The man walked home.", "pt": "O homem andou para casa."},
        {"en": "He was tired.", "pt": "Ele estava exausto."},  # tradução inventada: vira ""
        {"en": "She was happy.", "pt": "Ela estava feliz."},  # frase inventada: sai
    ]})
    r = client.post("/api/en/organize", json={"text": doc}, headers=auth)
    assert r.status_code == 200, r.text
    d = r.json()
    assert d["pairs"] == [["The man walked home.", "O homem andou para casa."], ["He was tired.", ""]]
    assert d["n"] == 2 and d["found"] == 1
    # criar com os pares: o servidor confere de novo
    c = client.post("/api/en/texts", json={"title": "L1", "text": doc, "kind": "pdf", "pairs": d["pairs"] + [["Invented line.", "x"]]}, headers=auth).json()
    assert c["text"]["n"] == 2 and c["found"] == 1


def test_suspicious_mixed_document():
    from app.english import parse, summary_of
    t = "The man walked home today. O homem andou para casa hoje.\nHe was very tired. Ele estava muito cansado.\nShe said hello to him. Ela disse olá para ele."
    assert summary_of(parse(t), t)["suspicious"] is True


PARAS = """PRÁTICA DE LEITURA | INGLÊS | PARTE 1 DE 2
A Place for a Story

Leia a história em inglês e depois confira a tradução em português.

       On Friday afternoon, Daniel arrived in a small town near the mountains. He was there to
       spend the weekend with his aunt Rosa.

       They walked to her house along a narrow street. Daniel noticed colorful doors.

PRÁTICA DE LEITURA | PORTUGUÊS | PARTE 2 DE 2
A Place for a Story

Leia a história em inglês e depois confira a tradução em português.

       Na sexta-feira à tarde, Daniel chegou a uma pequena cidade perto das montanhas. Ele estava lá para
       passar o fim de semana com sua tia Rosa.

       Eles caminharam até a casa dela por uma rua estreita. Daniel reparou nas portas coloridas.
"""


def test_parse_paragraphs_english_then_portuguese():
    p = parse(PARAS)
    assert len(p) == 4 and all(pt for _, pt in p)
    assert p[0] == ("On Friday afternoon, Daniel arrived in a small town near the mountains.", "Na sexta-feira à tarde, Daniel chegou a uma pequena cidade perto das montanhas.")
    assert not any("Leia" in e or "Story" == e for e, _ in p)


def test_edit_audio_merge_split_delete(client, auth):
    import io
    t = client.post("/api/en/texts", json={"title": "S", "text": "He has a bag of bread. Emma stops. They talk."}, headers=auth).json()["text"]
    ss = client.get(f"/api/en/texts/{t['id']}", headers=auth).json()["sentences"]
    assert len(ss) == 3
    wav = b"RIFF\x24\x00\x00\x00WAVEfmt " + b"\x00" * 40
    up = client.post("/api/media", data={"kind": "aud"}, files={"file": ("a.wav", io.BytesIO(wav), "audio/wav")}, headers=auth)
    assert up.status_code == 200, up.text
    aid = up.json()["id"]
    e = client.patch(f"/api/en/sentences/{ss[0]['id']}", json={"en": "He has a  bag of bread.", "pt": "Ele tem um saco de pão.", "aud": aid}, headers=auth).json()
    assert e["en"] == "He has a bag of bread." and e["pt_src"] == "voce" and e["aud_id"] == aid and "?k=" in e["aud"]
    assert client.get(e["aud"]).status_code == 200
    client.patch(f"/api/en/sentences/{ss[1]['id']}", json={"pt": "Emma para."}, headers=auth)
    m = client.post(f"/api/en/sentences/{ss[0]['id']}/merge", headers=auth).json()
    assert len(m["sentences"]) == 2 and m["sentences"][0]["en"] == "He has a bag of bread. Emma stops." and m["sentences"][0]["aud"]
    sp = client.post(f"/api/en/sentences/{ss[0]['id']}/split", json={"en_at": 6, "pt_at": 6}, headers=auth).json()
    assert [x["en"] for x in sp["sentences"]] == ["He has a bag of bread.", "Emma stops.", "They talk."]
    assert sp["sentences"][0]["aud"] == "" and client.get(up.json()["url"]).status_code == 200  # áudio saiu, mas fica guardado para o Desfazer
    d = client.delete(f"/api/en/sentences/{sp['sentences'][1]['id']}", headers=auth).json()
    assert [x["idx"] for x in d["sentences"]] == [0, 1] and d["text"]["n"] == 2


def test_map_terms_and_times(client, auth):
    import io
    t = client.post("/api/en/texts", json={"title": "M", "text": "Every morning Emma walks."}, headers=auth).json()["text"]
    s = client.get(f"/api/en/texts/{t['id']}", headers=auth).json()["sentences"][0]
    client.patch(f"/api/en/sentences/{s['id']}", json={"pt": "Todas as manhãs Emma caminha."}, headers=auth)
    m = client.put(f"/api/en/sentences/{s['id']}/map", json={"terms": [{"e": [0, 1], "p": [0, 1, 2]}, {"e": [1, 3], "p": [4]}, {"e": [9], "p": [0]}], "times": [0.1, 0.5]}, headers=auth).json()
    assert m["terms"] == [{"e": [0, 1], "p": [0, 1, 2]}, {"e": [3], "p": [4]}]
    assert m["times"] == []  # sem áudio próprio não guarda tempos
    wav = b"RIFF\x24\x00\x00\x00WAVEfmt " + b"\x00" * 40
    aid = client.post("/api/media", data={"kind": "aud"}, files={"file": ("a.wav", io.BytesIO(wav), "audio/wav")}, headers=auth).json()["id"]
    client.patch(f"/api/en/sentences/{s['id']}", json={"aud": aid}, headers=auth)
    m = client.put(f"/api/en/sentences/{s['id']}/map", json={"terms": m["terms"], "times": [0.1, 0.5, 0.9]}, headers=auth).json()
    assert m["times"] == [0.1, 0.5, 0.9, None] and len(m["terms"]) == 2
    sg = client.post(f"/api/en/sentences/{s['id']}/suggest-map", headers=auth).json()
    assert sg["terms"] and all(x["e"] and x["p"] for x in sg["terms"])
    e = client.patch(f"/api/en/sentences/{s['id']}", json={"pt": "Toda manhã Emma anda."}, headers=auth).json()
    assert e["terms"] == [] and e["times"] == [0.1, 0.5, 0.9, None]  # tradução mudou: termos saem, tempos ficam
    e = client.patch(f"/api/en/sentences/{s['id']}", json={"en": "Every day Emma walks."}, headers=auth).json()
    assert e["times"] == []


def test_align_ai(client, auth):
    import io
    from app.english import clean_times
    assert clean_times([0.1, "x", 0.05, 0.6, 99], 5, 2.0) == [0.1, None, None, 0.6, None]
    t = client.post("/api/en/texts", json={"title": "A", "text": "Every morning Emma walks."}, headers=auth).json()["text"]
    s = client.get(f"/api/en/texts/{t['id']}", headers=auth).json()["sentences"][0]
    assert client.post(f"/api/en/sentences/{s['id']}/align-ai", headers=auth).status_code == 400  # sem áudio próprio
    wav = b"RIFF\x24\x00\x00\x00WAVEfmt " + b"\x00" * 40
    aid = client.post("/api/media", data={"kind": "aud"}, files={"file": ("a.wav", io.BytesIO(wav), "audio/wav")}, headers=auth).json()["id"]
    client.patch(f"/api/en/sentences/{s['id']}", json={"aud": aid}, headers=auth)
    r = client.post(f"/api/en/sentences/{s['id']}/align-ai", headers=auth).json()
    assert r["times"] == [0.1, 0.4, 0.7, 1.0]


def test_prepare_block_and_dictionary(client, auth):
    t = client.post("/api/en/texts", json={"title": "A", "text": "Every morning Emma walks to the park. She likes the birds. Emma walks home."}, headers=auth).json()["text"]
    ss = client.get(f"/api/en/texts/{t['id']}", headers=auth).json()["sentences"]
    assert not ss[0]["prep"] and not ss[0]["pt"]
    out = client.post(f"/api/en/texts/{t['id']}/prepare", json={"idx": 0}, headers=auth).json()
    assert all(s["prep"] for s in out) and all(s["pt"].startswith("(tradução)") for s in out)
    w = client.post(f"/api/en/sentences/{ss[0]['id']}/word", json={"word": "park."}, headers=auth).json()
    assert w["meaning"] == "(significado de park)" and w["context"] and not w["dict"]
    b = client.post(f"/api/en/sentences/{ss[0]['id']}/word", json={"word": "the"}, headers=auth).json()
    assert b["meaning"] == "(the)" and b["context"] == ""
    # já preparado: não muda nada
    again = client.post(f"/api/en/texts/{t['id']}/prepare", json={"idx": 1}, headers=auth).json()
    assert [s["pt"] for s in again] == [s["pt"] for s in out]
    # outro texto: a palavra vem do dicionário, sem IA, e dá para explicar nesta frase
    t2 = client.post("/api/en/texts", json={"title": "B", "text": "They park near the birds."}, headers=auth).json()["text"]
    s2 = client.get(f"/api/en/texts/{t2['id']}", headers=auth).json()["sentences"][0]
    d = client.post(f"/api/en/sentences/{s2['id']}/word", json={"word": "birds"}, headers=auth).json()
    assert d["dict"] and d["meaning"] == "(significado de birds)" and d["context"] == ""
    x = client.post(f"/api/en/sentences/{s2['id']}/explain", json={"word": "birds"}, headers=auth).json()
    assert x["context"] and not x["dict"]
    # palavra explicada pelo dicionário pode ser guardada em Palavras
    assert client.post(f"/api/en/sentences/{s2['id']}/save-word", json={"word": "birds"}, headers=auth).status_code == 200
    # editar o inglês desfaz o preparo da frase
    e = client.patch(f"/api/en/sentences/{ss[0]['id']}", json={"en": "Every day Emma walks."}, headers=auth).json()
    assert not e["prep"]


def test_prep_word_parsing():
    from app.english import _bad, _pw
    assert _pw(["pale", "/peɪl/", "ADJETIVO", "claro", "Cor de baixa intensidade."])["d"] == "pale"  # IA pulou a forma de dicionário
    assert _pw(["pale", "/peɪl/", "ADJETIVO", "claro", "Cor clara."])["t"] == "claro"
    assert _pw({"p": "the", "t": "o"}) == {"p": "the", "d": "", "i": "", "c": "", "t": "o", "x": ""}
    assert _bad({"word": "/peɪl/"}) and not _bad({"word": "pale"})


def test_undo_merge_split_delete(client, auth):
    t = client.post("/api/en/texts", json={"title": "U", "text": "One two three. Four five six. Seven eight nine."}, headers=auth).json()["text"]
    ss = client.get(f"/api/en/texts/{t['id']}", headers=auth).json()["sentences"]
    assert client.post(f"/api/en/texts/{t['id']}/undo", headers=auth).status_code == 400
    r = client.post(f"/api/en/sentences/{ss[0]['id']}/merge", headers=auth).json()
    assert len(r["sentences"]) == 2
    r = client.post(f"/api/en/texts/{t['id']}/undo", headers=auth).json()
    assert [s["en"] for s in r["sentences"]] == ["One two three.", "Four five six.", "Seven eight nine."]
    ss = r["sentences"]
    r = client.request("DELETE", f"/api/en/sentences/{ss[1]['id']}", headers=auth).json()
    assert len(r["sentences"]) == 2
    r = client.post(f"/api/en/texts/{t['id']}/undo", headers=auth).json()
    assert r["sentences"][1]["en"] == "Four five six."
    s = r["sentences"][2]
    r = client.post(f"/api/en/sentences/{s['id']}/split", json={"en_at": 1}, headers=auth).json()
    assert [x["en"] for x in r["sentences"]][2:] == ["Seven", "eight nine."]
    r = client.post(f"/api/en/texts/{t['id']}/undo", headers=auth).json()
    assert len(r["sentences"]) == 3



def test_nova_frase_entre_duas_no_comeco_e_no_fim(client, auth):
    t = client.post("/api/en/texts", json={"title": "N", "text": "One two. Five six."}, headers=auth).json()["text"]
    u = f"/api/en/texts/{t['id']}/sentences"
    r = client.post(u, json={"at": 1, "en": "  Three   four. ", "pt": "Três quatro."}, headers=auth).json()
    assert [x["en"] for x in r["sentences"]] == ["One two.", "Three four.", "Five six."]
    assert r["sentences"][1]["pt"] == "Três quatro." and r["text"]["n"] == 3
    r = client.post(u, json={"at": 0, "en": "Zero."}, headers=auth).json()
    assert r["sentences"][0]["en"] == "Zero." and r["sentences"][0]["pt"] == ""
    r = client.post(u, json={"at": 99, "en": "Seven."}, headers=auth).json()
    assert r["sentences"][-1]["en"] == "Seven." and len(r["sentences"]) == 5
    assert client.post(u, json={"at": 1, "en": "   "}, headers=auth).status_code == 422
    r = client.post(f"/api/en/texts/{t['id']}/undo", headers=auth).json()
    assert len(r["sentences"]) == 4  # Desfazer tira a última frase nova

def test_collections(client, auth):
    a = client.post("/api/en/texts", json={"title": "L1", "text": "One two. Three four."}, headers=auth).json()["text"]
    b = client.post("/api/en/texts", json={"title": "L2", "text": "Five six. Seven eight."}, headers=auth).json()["text"]
    assert a["collection_id"] is None and a["aud_n"] == 0 and a["words_n"] == 0
    c = client.post("/api/en/collections", json={"name": "Curso", "text_ids": [b["id"], a["id"]]}, headers=auth).json()
    ts = {t["id"]: t for t in client.get("/api/en/texts", headers=auth).json()}
    assert ts[b["id"]]["collection_id"] == c["id"] and ts[a["id"]]["ord"] == 0 and ts[b["id"]]["ord"] == 1  # em ordem pelo nome (L1, L2)
    client.patch(f"/api/en/collections/{c['id']}", json={"order": [b["id"], a["id"]], "name": "Curso 1"}, headers=auth)
    ts = {t["id"]: t for t in client.get("/api/en/texts", headers=auth).json()}
    assert ts[b["id"]]["ord"] == 0 and ts[a["id"]]["ord"] == 1
    assert client.get("/api/en/collections", headers=auth).json()[0]["name"] == "Curso 1"
    t3 = client.post("/api/en/texts", json={"title": "L3", "text": "Nine ten.", "collection_id": c["id"]}, headers=auth).json()["text"]
    assert t3["collection_id"] == c["id"] and t3["ord"] == 2
    out = client.patch(f"/api/en/texts/{t3['id']}", json={"collection_id": 0}, headers=auth).json()
    assert out["collection_id"] is None
    assert client.request("DELETE", f"/api/en/collections/{c['id']}", headers=auth).status_code == 204
    assert all(t["collection_id"] is None for t in client.get("/api/en/texts", headers=auth).json())


def test_word_peek(client, auth):
    t = client.post("/api/en/texts", json={"title": "P", "text": "The farmer works hard."}, headers=auth).json()["text"]
    s = client.get(f"/api/en/texts/{t['id']}", headers=auth).json()["sentences"][0]
    assert client.post(f"/api/en/sentences/{s['id']}/word", json={"word": "farmer", "peek": True}, headers=auth).json() == {"found": False}
    w = client.post(f"/api/en/sentences/{s['id']}/word", json={"word": "farmer"}, headers=auth).json()
    assert w["found"] and w["meaning"]
    p = client.post(f"/api/en/sentences/{s['id']}/word", json={"word": "farmer", "peek": True}, headers=auth).json()
    assert p["found"] and p["meaning"] == w["meaning"]


def test_bad_dict_entry_is_replaced(client, auth):
    from app.db import SessionLocal
    from app.models import EnDict, User
    t = client.post("/api/en/texts", json={"title": "W", "text": "The farmer and his wife."}, headers=auth).json()["text"]
    s = client.get(f"/api/en/texts/{t['id']}", headers=auth).json()["sentences"][0]
    db = SessionLocal()
    uid = db.query(User).order_by(User.id.desc()).first().id
    db.add(EnDict(user_id=uid, key="wife", word="/waɪf/", ipa="SUBSTANTIVO", pos="ESPOSA", meaning="Mulher casada."))
    db.commit(); db.close()
    r = client.post(f"/api/en/sentences/{s['id']}/word", json={"word": "wife."}, headers=auth)
    assert r.status_code == 200, r.text
    p = client.post(f"/api/en/texts/{t['id']}/prepare", json={"idx": 0}, headers=auth)
    assert p.status_code == 200, p.text


def test_lesson_audios(client, auth):
    import io
    mp3 = b"ID3\x03\x00\x00\x00\x00\x00\x00" + b"\x00" * 200
    c = client.post("/api/en/collections", json={"name": "Jack"}, headers=auth).json()
    t1 = client.post("/api/en/texts", json={"title": "PDF 001", "text": "One two.", "collection_id": c["id"]}, headers=auth).json()["text"]
    up = lambda fn, **d: client.post("/api/en/audios", data={k: str(v) for k, v in d.items()}, files={"file": (fn, io.BytesIO(mp3), "audio/mpeg")}, headers=auth)
    r = up("Licao_001.mp3", collection_id=c["id"], text_id=t1["id"], dur=252)
    assert r.status_code == 200, r.text
    a1 = r.json()
    assert a1["name"] == "Licao 001" and a1["text_title"] == "PDF 001" and a1["ord"] == 0 and a1["dur"] == 252 and a1["size"] == len(mp3)
    a2 = up("x.mp3", name="Exercícios", collection_id=c["id"]).json()
    assert a2["ord"] == 1 and a2["text_id"] is None
    assert up("bad.mp3").status_code == 200  # solto
    assert client.post("/api/en/audios", files={"file": ("a.mp3", io.BytesIO(b"<html>"), "audio/mpeg")}, headers=auth).status_code == 415
    assert client.get(a1["url"]).status_code == 200
    # leitor: texto ligado mostra a lição
    assert client.get("/api/en/texts", headers=auth).json()[0]["lesson"]["id"] == a1["id"]
    # ordem, onde parou, renomear
    client.post("/api/en/audios/order", json={"collection_id": c["id"], "ids": [a2["id"], a1["id"]]}, headers=auth)
    p = client.patch(f"/api/en/audios/{a1['id']}", json={"pos": 80, "name": "Lição 001"}, headers=auth).json()
    assert p["pos"] == 80 and p["ord"] == 1 and p["name"] == "Lição 001"
    assert client.patch(f"/api/en/audios/{a1['id']}", json={"pos": 999, "done": True}, headers=auth).json()["pos"] == 252
    # mover para fora da coleção desliga o texto
    m = client.patch(f"/api/en/audios/{a1['id']}", json={"collection_id": 0}, headers=auth).json()
    assert m["collection_id"] is None and m["text_id"] is None and m["done"]
    client.patch(f"/api/en/audios/{a1['id']}", json={"text_id": t1["id"]}, headers=auth)
    # apagar o texto deixa o áudio sem texto; apagar a coleção deixa os áudios soltos
    client.request("DELETE", f"/api/en/texts/{t1['id']}", headers=auth)
    assert all(a["text_id"] is None for a in client.get("/api/en/audios", headers=auth).json())
    client.request("DELETE", f"/api/en/collections/{c['id']}", headers=auth)
    assert all(a["collection_id"] is None for a in client.get("/api/en/audios", headers=auth).json())
    # apagar o áudio apaga o arquivo
    assert client.request("DELETE", f"/api/en/audios/{a1['id']}", headers=auth).status_code == 204
    assert client.get(a1["url"]).status_code == 404
    assert len(client.get("/api/en/audios", headers=auth).json()) == 2


def test_par_marks_paragraph_format_and_plain_blocks():
    pairs, starts = parse_marked(PARAS)
    assert len(pairs) == 4 and starts == {0, 2}  # dois parágrafos em inglês, cada um com duas frases
    p, st = parse_marked("One two three. Four five six.\n\nSeven eight nine. Ten eleven twelve.\n\nLast one here.")
    assert [e for e, _ in p] == ["One two three.", "Four five six.", "Seven eight nine.", "Ten eleven twelve.", "Last one here."] and st == {0, 2, 4}
    # tudo num bloco só, ou sem linha em branco: não marca (o app organiza sozinho)
    assert parse_marked("One two three. Four five six. Seven eight nine.")[1] == set()
    # a frase que atravessa a linha em branco não começa parágrafo novo
    assert parse_marked("One two three and\n\nfour five six. Seven eight nine.")[1] == {0}
    assert parse(PARAS) == pairs


def test_par_marks_api_delete_undo(client, auth):
    t = client.post("/api/en/texts", json={"title": "P", "text": "One two three. Four five six.\n\nSeven eight nine. Ten eleven twelve."}, headers=auth).json()["text"]
    ss = client.get(f"/api/en/texts/{t['id']}", headers=auth).json()["sentences"]
    assert [s["par"] for s in ss] == [True, False, True, False]
    r = client.request("DELETE", f"/api/en/sentences/{ss[2]['id']}", headers=auth).json()  # apagou a primeira do 2º parágrafo
    assert [s["en"] for s in r["sentences"]][2:] == ["Ten eleven twelve."] and [s["par"] for s in r["sentences"]] == [True, False, True]
    r = client.post(f"/api/en/texts/{t['id']}/undo", headers=auth).json()
    assert [s["par"] for s in r["sentences"]] == [True, False, True, False]
    m = client.post(f"/api/en/sentences/{ss[0]['id']}/merge", headers=auth).json()  # juntar mantém o começo do parágrafo
    assert [s["par"] for s in m["sentences"]] == [True, True, False]
    sp = client.post(f"/api/en/sentences/{m['sentences'][0]['id']}/split", json={"en_at": 3}, headers=auth).json()
    assert [s["par"] for s in sp["sentences"]] == [True, False, True, False]


def test_collection_book_and_phrase(client, auth):
    col = client.post("/api/en/collections", json={"name": "Livro"}, headers=auth).json()
    a = client.post("/api/en/texts", json={"title": "A", "text": "One two three. Four five six.\n\nSeven eight nine. Ten eleven twelve.", "collection_id": col["id"]}, headers=auth).json()["text"]
    b = client.post("/api/en/texts", json={"title": "B", "text": "The farmer has a small house near the river. He walks to the field.", "collection_id": col["id"]}, headers=auth).json()["text"]
    bk = client.get(f"/api/en/collections/{col['id']}/book", headers=auth).json()["chapters"]
    assert [c["text"]["title"] for c in bk] == ["A", "B"]
    assert [s["par"] for s in bk[0]["sentences"]] == [True, False, True, False] and bk[0]["sentences"][0]["pt"] == ""
    assert not bk[0]["text"]["opened"] and not bk[1]["text"]["opened"]  # ler como livro não marca como aberto
    assert client.get("/api/en/collections/99999/book", headers=auth).status_code == 404
    sid = bk[1]["sentences"][0]["id"]
    r = client.post(f"/api/en/sentences/{sid}/phrase", json={"text": "a small house"}, headers=auth).json()
    assert r["pt"] == "(tradução de a small house)" and r["cached"] is False
    r = client.post(f"/api/en/sentences/{sid}/phrase", json={"text": "A  small   house!"}, headers=auth).json()
    assert r["cached"] is True and r["pt"] == "(tradução de a small house)"  # mesma frase, mesmo trecho: não chama a IA de novo
    assert client.post(f"/api/en/sentences/{sid}/phrase", json={"text": "near the river", "peek": True}, headers=auth).json() == {"found": False}
    assert client.post(f"/api/en/sentences/{sid}/phrase", json={"text": "farmer"}, headers=auth).status_code == 400
    assert client.post(f"/api/en/sentences/{sid}/phrase", json={"text": "one two three four five six seven eight nine ten eleven twelve thirteen"}, headers=auth).status_code == 422
    sv = client.post(f"/api/en/sentences/{sid}/save-word", json={"word": "a small house"}, headers=auth).json()
    assert sv["card"]["front"] == "a small house" and sv["card"]["back"].startswith("(tradução de") and sv["existed"] is False
    assert client.post(f"/api/en/sentences/{sid}/save-word", json={"word": "a small house"}, headers=auth).json()["existed"] is True
    assert client.post(f"/api/en/sentences/{sid}/save-word", json={"word": "never asked"}, headers=auth).status_code == 400
    # outra pessoa não vê a coleção nem a frase
    other = client.post("/api/auth/register", json={"name": "Z", "username": "zz_other", "email": "z@x.com", "password": "abcdef-ghij-1"}).json()["token"]
    h2 = {"Authorization": "Bearer " + other}
    assert client.get(f"/api/en/collections/{col['id']}/book", headers=h2).status_code == 404
    assert client.post(f"/api/en/sentences/{sid}/phrase", json={"text": "a small house"}, headers=h2).status_code == 404


def test_sentences_as_cards(client, auth):
    t = client.post("/api/en/texts", json={"title": "Lição", "text": "One small step. Two big dogs. Three red cars."}, headers=auth).json()
    tid = t["text"]["id"]
    sids = [s["id"] for s in client.get(f"/api/en/texts/{tid}", headers=auth).json()["sentences"]]
    cards = client.get(f"/api/en/texts/{tid}/cards", headers=auth).json()
    assert cards[str(sids[0])]["intervals"] == {"0": "10 min", "1": "1 d", "2": "1 d", "3": "3 d"} and cards[str(sids[0])]["last"] == -1
    r = client.post(f"/api/en/sentences/{sids[0]}/rate", json={"rating": 0}, headers=auth).json()
    assert r["last"] == 0 and r["back"] in ("10 min", "9 min")
    r = client.post(f"/api/en/sentences/{sids[1]}/rate", json={"rating": 2}, headers=auth).json()
    assert r["intervals"]["2"] == "1 d" and r["back"] == "1 d"  # clicar de novo troca a nota: os botões mostram a partir de antes dela
    assert client.post(f"/api/en/sentences/{sids[1]}/rate", json={"rating": 5}, headers=auth).status_code == 422
    # nada vence agora (Errei volta em 10 min)
    assert client.get("/api/en/review/count", headers=auth).json()["due"] == 0
    assert client.get("/api/en/texts", headers=auth).json()[0]["rated_n"] == 2
    # força a frase errada a vencer
    from app.db import SessionLocal
    from app.english import EnSentCard
    from datetime import datetime, timedelta, timezone
    with SessionLocal() as db:
        c = db.query(EnSentCard).filter(EnSentCard.sentence_id == sids[0]).one()
        c.due = datetime.now(timezone.utc) - timedelta(minutes=1)
        db.commit()
    cnt = client.get("/api/en/review/count", headers=auth).json()
    assert cnt["due"] == 1 and cnt["texts"][0]["id"] == tid
    rv = client.get("/api/en/review", headers=auth).json()
    assert rv["items"][0]["sentence"]["id"] == sids[0] and rv["items"][0]["text_title"] == "Lição" and rv["next"]
    assert client.get("/api/en/texts", headers=auth).json()[0]["due_n"] == 1
    # outro usuário não mexe
    h2 = {"Authorization": "Bearer " + client.post("/api/auth/register", json={"name": "B", "username": "bbb22", "email": "b22@x.com", "password": "uma-senha-boa"}).json()["token"]}
    assert client.post(f"/api/en/sentences/{sids[0]}/rate", json={"rating": 2}, headers=h2).status_code == 404
    assert client.request("DELETE", f"/api/en/texts/{tid}", headers=auth).status_code == 204
    assert client.get("/api/en/review/count", headers=auth).json()["due"] == 0
