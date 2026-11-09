def _text(client, auth):
    t = client.post("/api/en/texts", json={"title": "L", "text": "Jack came up with a clever plan.\nJack bolou um plano esperto."}, headers=auth).json()
    tid = t["text"]["id"]
    sid = client.get(f"/api/en/texts/{tid}", headers=auth).json()["sentences"][0]["id"]
    return tid, sid


def test_negrito_liga_e_desliga(client, auth):
    tid, sid = _text(client, auth)
    r = client.post(f"/api/en/sentences/{sid}/bold", json={"a": 5, "b": 5}, headers=auth).json()
    assert r["bold"] == [5]
    r = client.post(f"/api/en/sentences/{sid}/bold", json={"a": 4, "b": 5}, headers=auth).json()
    assert sorted(r["bold"]) == [4, 5]
    r = client.post(f"/api/en/sentences/{sid}/bold", json={"a": 4, "b": 5}, headers=auth).json()
    assert r["bold"] == []
    assert client.post(f"/api/en/sentences/{sid}/bold", json={"a": 2, "b": 40}, headers=auth).status_code == 422


def test_expressao_vai_para_palavras(client, auth):
    tid, sid = _text(client, auth)
    assert client.post(f"/api/en/sentences/{sid}/expression", json={"a": 1, "b": 1}, headers=auth).status_code == 422
    r = client.post(f"/api/en/sentences/{sid}/expression", json={"a": 1, "b": 3}, headers=auth).json()
    assert r["ex"][0]["text"] == "came up with" and r["ex"][0]["meaning"]
    words = client.get("/api/en/words", headers=auth).json()
    assert any(w["front"] == "came up with" for w in words)
    # marcar de novo com sentido dado não duplica o cartão
    r = client.post(f"/api/en/sentences/{sid}/expression", json={"a": 1, "b": 3, "meaning": "bolar"}, headers=auth).json()
    assert r["ex"] == [{"a": 1, "b": 3, "text": "came up with", "meaning": "bolar"}]
    assert sum(1 for w in client.get("/api/en/words", headers=auth).json() if w["front"] == "came up with") == 1
    m = client.get(f"/api/en/texts/{tid}/marks", headers=auth).json()
    assert m[str(sid)]["ex"][0]["a"] == 1
    r = client.delete(f"/api/en/sentences/{sid}/expression?a=1&b=3", headers=auth).json()
    assert r["ex"] == []
    sug = client.post(f"/api/en/texts/{tid}/find-expressions", headers=auth).json()
    assert sug and sug[0]["sid"] == sid and sug[0]["a"] == 0 and sug[0]["b"] == 1
    client.delete(f"/api/en/texts/{tid}", headers=auth)


def test_corrigir_sentido_da_expressao_atualiza_palavras(client, auth):
    tid, sid = _text(client, auth)
    client.post(f"/api/en/sentences/{sid}/expression", json={"a": 1, "b": 3, "meaning": "bolar"}, headers=auth)
    r = client.patch(f"/api/en/sentences/{sid}/expression", json={"a": 1, "b": 3, "meaning": "bolar, inventar"}, headers=auth).json()
    assert r["ex"][0]["meaning"] == "bolar, inventar"
    w = [x for x in client.get("/api/en/words", headers=auth).json() if x["front"] == "came up with"][0]
    assert w["back"] == "bolar, inventar"
    assert client.patch(f"/api/en/sentences/{sid}/expression", json={"a": 0, "b": 1, "meaning": "x"}, headers=auth).status_code == 404
    assert client.patch(f"/api/en/sentences/{sid}/expression", json={"a": 1, "b": 3, "meaning": " "}, headers=auth).status_code == 422
    client.delete(f"/api/en/texts/{tid}", headers=auth)
