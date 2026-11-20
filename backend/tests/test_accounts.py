import pytest
import json
import time
from datetime import datetime, timedelta, timezone

from app import totp
from app.db import SessionLocal
from app.models import User


def reg(client, name, un, email, pw="segredo-bem-longo"):
    r = client.post("/api/auth/register", json={"name": name, "username": un, "email": email, "password": pw})
    assert r.status_code == 200, r.text
    return {"Authorization": "Bearer " + r.json()["token"]}, r.json()["user"]


def test_perfil_e_username(client):
    h, me = reg(client, "Ana Souza", "ana.silva", "ana@x.com")
    assert me["name"] == "Ana Souza" and me["avatar"] == {"f": 1, "h": 2, "g": 1, "m": 1, "b": 1}
    assert client.get("/api/auth/username?u=ana.silva").json()["state"] == "taken"
    sug = client.get("/api/auth/username?u=ana.silva").json()["suggestions"]
    assert len(sug) == 2 and all(s.startswith("ana.silva") for s in sug)
    assert client.get("/api/auth/username?u=ab").json()["state"] == "short"
    assert client.get("/api/auth/username?u=Ana Silva").json()["state"] == "bad"
    assert client.get("/api/auth/username?u=admin").json()["state"] == "taken"  # reservado
    assert client.get("/api/auth/username?u=livre_123").json()["state"] == "free"
    h2, _ = reg(client, "Bruno", "bruno", "b@x.com")
    assert client.patch("/api/me", json={"username": "ana.silva"}, headers=h2).status_code == 409
    r = client.patch("/api/me", json={"username": "bruno.s", "name": "Bruno S"}, headers=h2)
    assert r.status_code == 200 and r.json()["username"] == "bruno.s" and r.json()["name"] == "Bruno S"
    assert client.get("/api/me/username?u=bruno.s", headers=h2).json()["state"] == "mine"
    assert client.get("/api/auth/username?u=bruno").json()["state"] == "free"  # o @ antigo ficou livre
    assert client.put("/api/me/avatar", json={"f": 1, "h": 9, "g": 5, "m": 6, "b": 6}, headers=h2).json()["avatar"]["h"] == 9
    assert client.put("/api/me/avatar", json={"f": 1, "h": 10, "g": 1, "m": 1, "b": 1}, headers=h2).status_code == 422


def test_amigos_pelo_codigo(client):
    ha, a = reg(client, "Ana", "ana", "a@x.com")
    hb, b = reg(client, "Bruno", "bruno", "b@x.com")
    assert client.get(f"/api/friends/lookup?code={a['friend_code']}", headers=ha).json()["state"] == "self"
    assert client.get("/api/friends/lookup?code=ENG-ZZZZZ", headers=ha).json()["state"] == "bad"
    r = client.get(f"/api/friends/lookup?code={b['friend_code'].lower()}", headers=ha).json()
    assert r["state"] == "ok" and r["friend"]["username"] == "bruno" and "email" not in json.dumps(r)
    assert client.post("/api/friends", json={"code": b["friend_code"]}, headers=ha).status_code == 200
    assert client.post("/api/friends", json={"code": b["friend_code"]}, headers=ha).status_code == 409
    assert client.get(f"/api/friends/lookup?code={b['friend_code']}", headers=ha).json()["state"] == "dup"
    assert [f["username"] for f in client.get("/api/friends", headers=ha).json()] == ["bruno"]
    assert [f["username"] for f in client.get("/api/friends", headers=hb).json()] == ["ana"]  # nos dois sentidos
    assert client.post("/api/friends", json={"code": a["friend_code"]}, headers=ha).status_code == 400
    assert client.delete(f"/api/friends/{b['id']}", headers=ha).status_code == 200
    assert client.get("/api/friends", headers=hb).json() == []


def test_sequencia_de_estudo(client, auth):
    me = client.get("/api/me", headers=auth).json()
    assert me["stats"]["streak"] == 0
    s = client.post("/api/sources/text", json={"title": "D", "text": "Deadlock acontece quando processos esperam uns pelos outros em ciclo. " * 5}, headers=auth).json()
    client.post(f"/api/sources/{s['id']}/generate", headers=auth)
    cid = client.get("/api/cards/due", headers=auth).json()[0]["id"]
    client.post(f"/api/cards/{cid}/review", json={"rating": 2}, headers=auth)
    st = client.get("/api/me", headers=auth).json()["stats"]
    assert st["streak"] == 1 and st["reviews"] >= 1 and st["topics"] >= 1


def test_trocar_senha_e_sair_dos_outros(client):
    h1, me = reg(client, "Ana", "ana", "a@x.com")
    tok2 = client.post("/api/auth/login", json={"login": "ana", "password": "segredo-bem-longo"}).json()["token"]
    h2 = {"Authorization": "Bearer " + tok2}
    assert client.get("/api/me", headers=h2).status_code == 200
    assert client.post("/api/security/password", json={"current": "errada", "new": "uma-senha-nova-1"}, headers=h1).status_code == 403
    assert client.post("/api/security/password", json={"current": "segredo-bem-longo", "new": "curta"}, headers=h1).status_code == 422
    assert client.post("/api/security/password", json={"current": "segredo-bem-longo", "new": "segredo-bem-longo"}, headers=h1).status_code == 422
    assert client.post("/api/security/password", json={"current": "segredo-bem-longo", "new": "uma-senha-nova-1", "sign_out_others": True}, headers=h1).status_code == 200
    assert client.get("/api/me", headers=h1).status_code == 200  # este aparelho segue
    assert client.get("/api/me", headers=h2).status_code == 401  # o outro saiu
    assert client.post("/api/auth/login", json={"login": "ana", "password": "segredo-bem-longo"}).status_code == 401
    assert client.post("/api/auth/login", json={"login": "ana", "password": "uma-senha-nova-1"}).status_code == 200


def test_dispositivos(client):
    h1, _ = reg(client, "Ana", "ana", "a@x.com")
    ua = {"User-Agent": "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Version/17.0 Mobile/15E148 Safari/604.1"}
    tok = client.post("/api/auth/login", json={"login": "ana", "password": "segredo-bem-longo"}, headers=ua).json()["token"]
    h2 = {"Authorization": "Bearer " + tok}
    d = client.get("/api/security/devices", headers=h1).json()
    assert len(d) == 2 and sum(x["current"] for x in d) == 1
    fone = next(x for x in d if x["device"] == "iPhone")
    assert fone["browser"] == "Safari" and fone["kind"] == "phone" and not fone["current"]
    atual = next(x for x in d if x["current"])
    assert client.delete(f"/api/security/devices/{atual['id']}", headers=h1).status_code == 400
    assert client.delete(f"/api/security/devices/{fone['id']}", headers=h1).status_code == 200
    assert client.get("/api/me", headers=h2).status_code == 401
    assert client.delete(f"/api/security/devices/{fone['id']}", headers=h1).status_code == 404
    tok3 = client.post("/api/auth/login", json={"login": "ana", "password": "segredo-bem-longo"}).json()["token"]
    assert client.post("/api/security/devices/revoke-others", headers=h1).json()["count"] == 1
    assert client.get("/api/me", headers={"Authorization": "Bearer " + tok3}).status_code == 401
    assert client.get("/api/security", headers=h1).json()["devices"] == 1
    client.post("/api/auth/logout", headers=h1)
    assert client.get("/api/me", headers=h1).status_code == 401


def test_duas_etapas(client):
    h, _ = reg(client, "Ana", "ana", "a@x.com")
    pw = "segredo-bem-longo"
    assert client.post("/api/security/2fa/start", json={"password": "errada"}, headers=h).status_code == 403
    st = client.post("/api/security/2fa/start", json={"password": pw}, headers=h).json()
    assert st["uri"].startswith("otpauth://totp/Engram:") and len(st["secret"]) == 16
    assert client.post("/api/security/2fa/confirm", json={"code": "000000"}, headers=h).status_code == 422
    codes = client.post("/api/security/2fa/confirm", json={"code": totp._code(st["secret"], int(time.time() // 30))}, headers=h).json()["codes"]
    assert len(codes) == 8
    assert client.get("/api/me", headers=h).json()["tfa"] is False  # só liga quando a pessoa confirma que guardou
    assert client.post("/api/security/2fa/finish", headers=h).json()["tfa"] is True
    assert client.get("/api/security", headers=h).json()["backup_left"] == 8
    # agora o login pede o código
    r = client.post("/api/auth/login", json={"login": "ana", "password": pw}).json()
    assert r["need_2fa"] is True and "token" not in r
    assert client.post("/api/auth/login/2fa", json={"ticket": r["ticket"], "code": "000000"}).status_code == 401
    ok = client.post("/api/auth/login/2fa", json={"ticket": r["ticket"], "code": totp._code(st["secret"], int(time.time() // 30))})
    assert ok.status_code == 200 and ok.json()["user"]["tfa"] is True
    # código de reserva vale uma vez
    t2 = client.post("/api/auth/login", json={"login": "ana", "password": pw}).json()["ticket"]
    assert client.post("/api/auth/login/2fa", json={"ticket": t2, "code": codes[0]}).status_code == 200
    t3 = client.post("/api/auth/login", json={"login": "ana", "password": pw}).json()["ticket"]
    assert client.post("/api/auth/login/2fa", json={"ticket": t3, "code": codes[0]}).status_code == 401
    assert client.get("/api/security", headers=h).json()["backup_left"] == 7
    # novos códigos invalidam os antigos
    novos = client.post("/api/security/2fa/regenerate", headers=h).json()["codes"]
    t4 = client.post("/api/auth/login", json={"login": "ana", "password": pw}).json()["ticket"]
    assert client.post("/api/auth/login/2fa", json={"ticket": t4, "code": codes[1]}).status_code == 401
    assert client.post("/api/auth/login/2fa", json={"ticket": t4, "code": novos[0]}).status_code == 200
    # desligar pede o código
    assert client.post("/api/security/2fa/disable", json={"code": "000000"}, headers=h).status_code == 422
    assert client.post("/api/security/2fa/disable", json={"code": novos[1]}, headers=h).json()["tfa"] is False
    assert "token" in client.post("/api/auth/login", json={"login": "ana", "password": pw}).json()


def test_duas_etapas_nao_concluida_nao_liga(client):
    h, _ = reg(client, "Ana", "ana", "a@x.com")
    st = client.post("/api/security/2fa/start", json={"password": "segredo-bem-longo"}, headers=h).json()
    client.post("/api/security/2fa/confirm", json={"code": totp._code(st["secret"], int(time.time() // 30))}, headers=h)
    client.post("/api/security/2fa/cancel", headers=h)
    assert client.post("/api/security/2fa/finish", headers=h).status_code == 409
    assert "token" in client.post("/api/auth/login", json={"login": "ana", "password": "segredo-bem-longo"}).json()


def test_totp_rfc6238():
    # vetor oficial da RFC 6238 (SHA-1, segredo ASCII "12345678901234567890", T=59 -> 94287082; 6 dígitos = 287082)
    import base64
    secret = base64.b32encode(b"12345678901234567890").decode()
    assert totp.verify(secret, "287082", now=59)
    assert not totp.verify(secret, "287082", now=59 + 120)


def test_excluir_conta_30_dias(client, auth, tmp_path, monkeypatch):
    from app import mailer
    monkeypatch.setattr(mailer, "OUTBOX", tmp_path)
    h, me = reg(client, "Ana", "anaa", "ana@x.com")
    client.put("/api/settings/ai/gemini/key", json={"key": "x" * 30}, headers=h)  # recusada ou não, não importa aqui
    from app import app_config
    with SessionLocal() as db:
        app_config.save_key(db, me["id"], "gemini", "AIza" + "x" * 30, "ok")
    assert client.get("/api/settings/ai", headers=h).json()["providers"]["gemini"]["has_key"] is True
    assert client.post("/api/security/delete", json={"username": "outra"}, headers=h).status_code == 422
    r = client.post("/api/security/delete", json={"username": "@anaa"}, headers=h)
    assert r.status_code == 200 and r.json()["deletion"]["purge_at"]
    mail = list(tmp_path.glob("*.html"))
    assert len(mail) == 1 and "Restaurar minha conta" in mail[0].read_text(encoding="utf-8") and "@anaa" in mail[0].read_text(encoding="utf-8")
    # em exclusão: o resto do app fecha, mas dá para ver a conta, restaurar ou sair
    assert client.get("/api/sources", headers=h).status_code == 403
    assert client.get("/api/me", headers=h).json()["deletion"] is not None
    # as chaves de IA já foram apagadas
    with SessionLocal() as db:
        assert app_config._key(db, me["id"], "gemini") == ""
    # entrar de novo dentro do prazo funciona e cai na tela de exclusão
    t = client.post("/api/auth/login", json={"login": "anaa", "password": "segredo-bem-longo"}).json()["token"]
    h2 = {"Authorization": "Bearer " + t}
    assert client.get("/api/me", headers=h2).json()["deletion"] is not None
    assert client.post("/api/security/restore", headers=h2).json()["deletion"] is None
    assert client.get("/api/sources", headers=h2).status_code == 200


def test_conta_expirada_e_apagada(client):
    from app.accounts import purge_expired
    h, me = reg(client, "Ana", "anaa", "ana@x.com")
    client.post("/api/security/delete", json={"username": "anaa"}, headers=h)
    with SessionLocal() as db:
        u = db.get(User, me["id"])
        u.deleted_at = datetime.now(timezone.utc) - timedelta(days=31)
        db.commit()
    assert client.post("/api/auth/login", json={"login": "anaa", "password": "segredo-bem-longo"}).status_code == 401
    with SessionLocal() as db:
        assert db.get(User, me["id"]) is None
        assert purge_expired(db) == 0
    assert client.get("/api/auth/username?u=anaa").json()["state"] == "free"  # o @ volta a ficar livre


def test_ia_e_por_conta(client):
    from app import app_config
    ha, a = reg(client, "Ana", "ana", "a@x.com")
    hb, b = reg(client, "Bruno", "bruno", "b@x.com")
    with SessionLocal() as db:
        app_config.save_key(db, a["id"], "gemini", "AIza" + "a" * 30, "ok")
    assert client.get("/api/settings/ai", headers=ha).json()["providers"]["gemini"]["has_key"] is True
    vb = client.get("/api/settings/ai", headers=hb).json()
    assert vb["providers"]["gemini"]["has_key"] is False and vb["chain"] == []  # a chave da Ana não vaza
    client.put("/api/settings/ai", json={"order": ["nvidia", "gemini"]}, headers=hb)
    assert client.get("/api/settings/ai", headers=ha).json()["order"] == ["gemini", "nvidia"]


def test_chaves_antigas_vao_para_a_primeira_conta(client):
    from app import app_config
    from app.models import AppSetting, UserSetting
    ha, a = reg(client, "Ana", "ana", "a@x.com")
    hb, b = reg(client, "Bruno", "bruno", "b@x.com")
    with SessionLocal() as db:
        db.query(UserSetting).delete()
        db.add(AppSetting(name="gemini_key", value="AIza" + "z" * 30))
        db.add(AppSetting(name="ai_order", value="nvidia,gemini"))
        db.commit()
        app_config.migrate_to_first_user(db)
    assert client.get("/api/settings/ai", headers=ha).json()["providers"]["gemini"]["has_key"] is True
    assert client.get("/api/settings/ai", headers=ha).json()["order"] == ["nvidia", "gemini"]
    assert client.get("/api/settings/ai", headers=hb).json()["providers"]["gemini"]["has_key"] is False


def test_muitas_senhas_erradas_travam_o_login(client):
    client.post("/api/auth/register", json={"name": "Bia", "username": "bia", "email": "bia@b.com", "password": "segredo-bom-1"})
    for _ in range(4):
        assert client.post("/api/auth/login", json={"login": "bia", "password": "errada"}).status_code == 401
    r = client.post("/api/auth/login", json={"login": "bia", "password": "errada"})
    assert r.status_code == 429 and r.json()["detail"]["code"] == "muitas_tentativas"
    # travado: nem a senha certa entra enquanto durar a espera
    r = client.post("/api/auth/login", json={"login": "@BIA", "password": "segredo-bom-1"})
    assert r.status_code == 429 and "espere" in r.json()["detail"]["message"]


def test_conta_que_nao_existe_tambem_conta_tentativas(client):
    for _ in range(4):
        assert client.post("/api/auth/login", json={"login": "ninguem", "password": "x-senha-boa-1"}).status_code == 401
    assert client.post("/api/auth/login", json={"login": "ninguem", "password": "x-senha-boa-1"}).status_code == 429


def test_acertar_a_senha_zera_a_contagem(client):
    client.post("/api/auth/register", json={"name": "Caio", "username": "caio", "email": "caio@b.com", "password": "segredo-bom-1"})
    for _ in range(4):
        client.post("/api/auth/login", json={"login": "caio", "password": "errada"})
    assert client.post("/api/auth/login", json={"login": "caio", "password": "segredo-bom-1"}).status_code == 200
    for _ in range(4):
        assert client.post("/api/auth/login", json={"login": "caio", "password": "errada"}).status_code == 401


def test_senha_fraca_nao_cria_conta(client):
    base = {"name": "Bia", "username": "biaxx", "email": "bia@x.com"}
    for pw, msg in [("curta1", "10 caracteres"), ("1234567890", "mais usadas"), ("qwertyuiop", "mais usadas"), ("biaxx-2026!", "@usuário")]:
        r = client.post("/api/auth/register", json={**base, "password": pw})
        assert r.status_code == 422 and msg in r.json()["detail"], pw
    assert client.post("/api/auth/register", json={**base, "password": "Minha estante azul 7"}).status_code == 200


def test_esqueci_a_senha(client, tmp_path, monkeypatch):
    import re as _re
    from app import mailer
    monkeypatch.setattr(mailer, "OUTBOX", tmp_path)
    h, me = reg(client, "Bia", "bia", "bia@x.com")
    # e-mail sem conta: mesma resposta, nenhum e-mail sai
    assert client.post("/api/auth/forgot", json={"email": "ninguem@x.com"}).json() == {"ok": True}
    assert list(tmp_path.glob("*.html")) == []
    assert client.post("/api/auth/forgot", json={"email": "nao-e-email"}).status_code == 422
    assert client.post("/api/auth/forgot", json={"email": "BIA@x.com "}).json() == {"ok": True}
    mail = list(tmp_path.glob("*.html"))
    assert len(mail) == 1
    html = mail[0].read_text(encoding="utf-8")
    assert "Criar senha nova" in html and "@bia" in html
    tok = _re.search(r"\?senha=([^\"&]+)", html).group(1)
    assert client.get("/api/auth/reset", params={"t": tok}).json()["username"] == "bia"
    assert client.get("/api/auth/reset", params={"t": tok + "x"}).status_code == 410
    assert client.post("/api/auth/reset", json={"t": tok, "password": "1234567890"}).status_code == 422  # muito usada
    r = client.post("/api/auth/reset", json={"t": tok, "password": "Minha estante azul 7"})
    assert r.status_code == 200 and r.json()["username"] == "bia"
    assert client.get("/api/me", headers=h).status_code == 401  # saiu de todos os aparelhos
    assert client.post("/api/auth/reset", json={"t": tok, "password": "Outra estante azul 8"}).status_code == 410  # só vale uma vez
    assert client.post("/api/auth/login", json={"login": "bia", "password": "segredo-bem-longo"}).status_code == 401
    assert "token" in client.post("/api/auth/login", json={"login": "bia", "password": "Minha estante azul 7"}).json()
    # 3 pedidos por e-mail; o 4º espera
    client.post("/api/auth/forgot", json={"email": "bia@x.com"})
    client.post("/api/auth/forgot", json={"email": "bia@x.com"})
    assert client.post("/api/auth/forgot", json={"email": "bia@x.com"}).status_code == 429


def test_email_pelo_brevo(monkeypatch):
    from app import mailer
    from app.config import settings
    sent = {}

    class R:
        status = 201
        def __enter__(self): return self
        def __exit__(self, *a): return False

    def fake(req, timeout=0):
        sent["url"], sent["key"], sent["body"] = req.full_url, req.get_header("Api-key"), json.loads(req.data)
        return R()
    monkeypatch.setattr(settings, "brevo_api_key", "chave-teste")
    monkeypatch.setattr(settings, "email_from", "contato@exemplo.com")
    monkeypatch.setattr(mailer.urllib.request, "urlopen", fake)
    assert mailer.send("bia@x.com", "Oi", "<p>oi</p>") is True
    assert sent["url"] == mailer.BREVO_URL and sent["key"] == "chave-teste"
    assert sent["body"]["to"] == [{"email": "bia@x.com"}] and sent["body"]["sender"] == {"name": "Engram", "email": "contato@exemplo.com"}


def test_ip_real_atras_do_proxy(client, monkeypatch):
    from app.config import settings
    lg = lambda ip, who="ninguem": client.post("/api/auth/login", json={"login": who, "password": "x"}, headers={"X-Forwarded-For": ip})
    # sem proxy configurado, o cabeçalho é ignorado (senão qualquer um inventaria um IP novo a cada tentativa)
    from app import accounts
    from starlette.requests import Request
    req = Request({"type": "http", "headers": [(b"x-forwarded-for", b"1.1.1.1")], "client": ("9.9.9.9", 1)})
    assert accounts._ip(req) == "9.9.9.9"
    monkeypatch.setattr(settings, "proxy_hops", 1)
    assert accounts._ip(req) == "1.1.1.1"
    req2 = Request({"type": "http", "headers": [(b"x-forwarded-for", b"6.6.6.6, 2.2.2.2")], "client": ("9.9.9.9", 1)})
    assert accounts._ip(req2) == "2.2.2.2"  # o 6.6.6.6 quem pediu pode ter inventado; vale o que o proxy viu
    # um usuário travado não trava o outro (IPs reais diferentes atrás do mesmo proxy)
    for i in range(20):
        lg("3.3.3.3", f"chute{i}")  # 20 contas diferentes do mesmo IP: o IP trava
    assert lg("3.3.3.3", "outra").status_code == 429
    assert lg("4.4.4.4", "outra").status_code == 401  # outra pessoa, atrás do mesmo proxy, segue entrando


@pytest.mark.email_check
def test_confirmar_email(client, tmp_path, monkeypatch):
    import re as _re
    from app import mailer
    monkeypatch.setattr(mailer, "OUTBOX", tmp_path)
    h, _ = reg(client, "Bia", "bia", "bia@x.com")
    me = client.get("/api/me", headers=h).json()
    assert me["email_ok"] is False
    mail = list(tmp_path.glob("*.html"))
    assert len(mail) == 1 and "Confirmar e-mail" in mail[0].read_text(encoding="utf-8")
    tok = _re.search(r"\?confirmar=([^\"&]+)", mail[0].read_text(encoding="utf-8")).group(1)
    # sem confirmar: nada de "Esqueci a senha", duas etapas nem Turmas
    client.post("/api/auth/forgot", json={"email": "bia@x.com"})
    assert len(list(tmp_path.glob("*.html"))) == 1
    assert client.post("/api/security/2fa/start", json={"password": "segredo-bem-longo"}, headers=h).status_code == 403
    assert client.get("/api/turmas", headers=h).status_code == 403
    # reenviar: 3 a cada 15 min
    assert client.post("/api/auth/email/resend", headers=h).json() == {"ok": True, "already": False}
    client.post("/api/auth/email/resend", headers=h)
    client.post("/api/auth/email/resend", headers=h)
    assert client.post("/api/auth/email/resend", headers=h).status_code == 429
    # o link confirma sem precisar estar logado
    assert client.post("/api/auth/email/confirm", json={"t": tok + "x"}).status_code == 410
    assert client.post("/api/auth/email/confirm", json={"t": tok}).json() == {"ok": True, "username": "bia"}
    assert client.get("/api/me", headers=h).json()["email_ok"] is True
    assert client.get("/api/turmas", headers=h).status_code == 200
    assert client.post("/api/auth/email/resend", headers=h).json()["already"] is True
    n = len(list(tmp_path.glob("*.html")))
    client.post("/api/auth/forgot", json={"email": "bia@x.com"})
    assert len(list(tmp_path.glob("*.html"))) == n + 1


def test_segredo_das_duas_etapas_fica_embaralhado(client):
    import time
    from app import secretbox, totp
    from app.db import SessionLocal
    from app.models import User
    h, _ = reg(client, "Duda", "duda", "duda@x.com")
    st = client.post("/api/security/2fa/start", json={"password": "segredo-bem-longo"}, headers=h).json()
    with SessionLocal() as db:
        guardado = db.scalar(__import__("sqlalchemy").select(User).where(User.username == "duda")).tfa_secret
    assert guardado.startswith("f1:") and st["secret"] not in guardado  # no banco não aparece a semente
    assert secretbox.open_(guardado) == st["secret"]
    ok = client.post("/api/security/2fa/confirm", json={"code": totp._code(st["secret"], int(time.time() // 30))}, headers=h)
    assert ok.status_code == 200
    # segredo antigo em texto puro: a partida do servidor embaralha, e o código continua valendo
    with SessionLocal() as db:
        u = db.scalar(__import__("sqlalchemy").select(User).where(User.username == "duda"))
        u.tfa_secret = st["secret"]
        db.commit()
        assert secretbox.seal_old(db) == 1
        db.refresh(u)
        assert u.tfa_secret.startswith("f1:") and secretbox.open_(u.tfa_secret) == st["secret"]
    assert secretbox.open_("f1:lixo") == ""


def test_modo_producao_exige_todas_as_pecas(monkeypatch):
    from app import config
    from app.config import settings
    monkeypatch.setattr(settings, "app_env", "production")
    falta = config.production_problems()
    assert any(f.startswith("DATA_KEY") for f in falta)
    assert any(f.startswith("APP_URL") for f in falta)
    try:
        config._ensure_secret()
        assert False, "devia recusar ligar"
    except RuntimeError as e:
        assert "Modo produção" in str(e)
    for k, v in {"secret_key": "s" * 40, "data_key": "d" * 40, "brevo_api_key": "x", "email_from": "a@b.com",
                 "database_url": "postgresql+psycopg://u:p@ep-x.neon.tech/db", "app_url": "https://engram.app",
                 "proxy_hops": 1, "ai_provider": "gemini", "storage": "s3", "s3_endpoint": "https://s3.exemplo",
                 "s3_bucket": "engram", "s3_access_key_id": "k", "s3_secret_access_key": "s"}.items():
        monkeypatch.setattr(settings, k, v)
    assert config.production_problems() == []
    config._ensure_secret()  # liga sem erro
    monkeypatch.setattr(settings, "app_env", "local")
    assert config.is_production() is False
