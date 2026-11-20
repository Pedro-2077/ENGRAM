import io

from app import rich
from app.media import sniff

PNG = b"\x89PNG\r\n\x1a\n" + b"\x00" * 64


def test_rich_clean_keeps_only_allowed():
    h, p = rich.clean('Oi <b>forte</b> <script>alert(1)</script><mark class="hl-r x">cor</mark> <a href="javascript:x">link</a><img src=x onerror=alert(1)><div>linha</div>')
    assert "<script" not in h and "onerror" not in h and "<a" not in h and "<img" not in h
    assert "<b>forte</b>" in h and '<mark class="hl-r">cor</mark>' in h and "<br>" in h
    assert "alert" not in h and p == "Oi forte cor link linha"


def test_sniff():
    assert sniff(PNG) == "png"
    assert sniff(b"OggS....") == "ogg"
    assert sniff(b"<svg>") is None


def _mat(client, h):
    return client.post("/api/materias", json={"name": "M", "description": "", "color": 0, "cover": ""}, headers=h).json()["id"]


def test_card_with_rich_text_and_media(client, auth):
    mid = _mat(client, auth)
    up = client.post("/api/media", data={"kind": "img"}, files={"file": ("a.png", io.BytesIO(PNG), "image/png")}, headers=auth)
    assert up.status_code == 200, up.text
    img = up.json()
    bad = client.post("/api/media", data={"kind": "img"}, files={"file": ("a.png", io.BytesIO(b"<svg onload=x>"), "image/png")}, headers=auth)
    assert bad.status_code == 415
    r = client.post(f"/api/materias/{mid}/cards", json={"front_html": "O que é <b>DW</b>?", "back_html": "<i>Armazém</i>", "media": {"img_b": img["id"]}}, headers=auth)
    assert r.status_code == 200, r.text
    c = r.json()
    assert c["front"] == "O que é DW?" and c["front_html"] == "O que é <b>DW</b>?"
    assert c["media"]["img_b"]["url"] == img["url"]
    assert client.get(img["url"]).status_code == 200
    # só imagem no verso também vale
    r2 = client.post(f"/api/materias/{mid}/cards", json={"front_html": "Pergunta", "back_html": "", "media": {"img_b": img["id"]}}, headers=auth)
    assert r2.status_code == 200
    # tirar a imagem de um cartão não apaga o arquivo enquanto o outro usa
    e = client.patch(f"/api/cards/{c['id']}", json={"media": {}}, headers=auth)
    assert e.status_code == 200 and e.json()["media"] == {}
    assert client.get(img["url"]).status_code == 200
    client.delete(f"/api/cards/{r2.json()['id']}", headers=auth)
    assert client.get(img["url"]).status_code == 404


def test_media_of_other_user_is_refused(client, auth):
    mid = _mat(client, auth)
    other = client.post("/api/auth/register", json={"name": "O", "username": "outra", "email": "o@x.com", "password": "abcdef-ghij-1"}).json()["token"]
    up = client.post("/api/media", data={"kind": "img"}, files={"file": ("a.png", io.BytesIO(PNG), "image/png")}, headers={"Authorization": "Bearer " + other}).json()
    r = client.post(f"/api/materias/{mid}/cards", json={"front": "a", "back": "b", "media": {"img_f": up["id"]}}, headers=auth)
    assert r.status_code == 422


def test_rich_colors_lists_strike():
    h, p = rich.clean('<span class="tx-r">verm</span> <span style="color:red" class="x">sem</span> <strike>t</strike><ul><li>um</li><li><b>dois</b></li></ul><mark class="hl-o">o</mark>')
    assert '<span class="tx-r">verm</span>' in h and "style" not in h and "<s>t</s>" in h
    assert "<ul><li>um</li><li><b>dois</b></li></ul>" in h and '<mark class="hl-o">o</mark>' in h
    assert "sem" in p and "dois" in p


def test_media_precisa_do_link_assinado(client, auth, monkeypatch):
    from app import media
    img = client.post("/api/media", data={"kind": "img"}, files={"file": ("a.png", io.BytesIO(PNG), "image/png")}, headers=auth).json()
    assert "?k=" in img["url"] and client.get(img["url"]).status_code == 200
    assert client.get("/api/media/" + img["id"]).status_code == 404  # só o id não abre
    assert client.get(img["url"][:-3] + "abc").status_code == 404  # assinatura mexida
    hoje = media.time.time()
    monkeypatch.setattr(media.time, "time", lambda: hoje + 3 * media.DAY)
    assert client.get(img["url"]).status_code == 404  # link velho venceu
    assert client.get(media.url(img["id"])).status_code == 200  # link novo abre


class _FakeS3:
    """Depósito de mentira com a mesma conversa do boto3 (put/get/head/delete e link assinado)."""

    def __init__(self):
        self.objs: dict[str, tuple[bytes, str]] = {}
        self.signed: list[dict] = []

    def put_object(self, Bucket, Key, Body, ContentType):
        self.objs[Key] = (Body, ContentType)

    def get_object(self, Bucket, Key):
        return {"Body": io.BytesIO(self.objs[Key][0])}

    def head_object(self, Bucket, Key):
        self.objs[Key]

    def delete_object(self, Bucket, Key):
        self.objs.pop(Key, None)

    def generate_presigned_url(self, op, Params, ExpiresIn):
        self.signed.append(Params)
        return f"https://deposito.exemplo/{Params['Bucket']}/{Params['Key']}?X-Amz-Signature=abc"


def test_media_no_deposito_na_nuvem(client, auth, monkeypatch):
    from app import storage
    fake = _FakeS3()
    monkeypatch.setattr(storage, "store", storage.S3Store(fake, "engram"))
    img = client.post("/api/media", data={"kind": "img"}, files={"file": ("a.png", io.BytesIO(PNG), "image/png")}, headers=auth).json()
    key = img["id"] + ".png"
    assert fake.objs[key] == (PNG, "image/png")  # foi para o depósito, com a etiqueta fixa
    r = client.get(img["url"], follow_redirects=False)
    assert r.status_code == 302 and r.headers["location"].startswith("https://deposito.exemplo/engram/" + key)
    assert fake.signed[-1]["ResponseContentType"] == "image/png"
    assert client.get("/api/media/" + img["id"], follow_redirects=False).status_code == 404  # sem assinatura, sem ticket


def test_mudanca_dos_arquivos_para_o_deposito(tmp_path, monkeypatch, capsys):
    from app import storage, subir_arquivos
    from app.config import settings
    (tmp_path / "turmas").mkdir()
    (tmp_path / "a1.png").write_bytes(PNG)
    (tmp_path / "turmas" / "b2.pdf").write_bytes(b"%PDF-1.4")
    fake = _FakeS3()
    fake.objs["a1.png"] = (PNG, "image/png")  # já estava lá: pula
    monkeypatch.setattr(storage, "ROOT", tmp_path)
    monkeypatch.setattr(storage, "_make", lambda: storage.S3Store(fake, "engram"))
    for k in ("s3_endpoint", "s3_bucket", "s3_access_key_id", "s3_secret_access_key"):
        monkeypatch.setattr(settings, k, "x")
    monkeypatch.setattr(settings, "storage", "local")
    assert subir_arquivos.main([]) == 0 and "turmas/b2.pdf" not in fake.objs  # sem --enviar só conta
    assert subir_arquivos.main(["--enviar"]) == 0
    assert fake.objs["turmas/b2.pdf"] == (b"%PDF-1.4", "application/pdf")
    assert "1 enviados" in capsys.readouterr().out


def test_media_via_app_entrega_os_bytes(client, auth, monkeypatch):
    from app import storage
    fake = _FakeS3()
    monkeypatch.setattr(storage, "store", storage.S3Store(fake, "engram"))
    img = client.post("/api/media", data={"kind": "img"}, files={"file": ("a.png", io.BytesIO(PNG), "image/png")}, headers=auth).json()
    r = client.get(img["url"] + "&via=app", follow_redirects=False)
    assert r.status_code == 200 and r.content == PNG
    assert client.get("/api/media/" + img["id"] + "?via=app").status_code == 404  # sem assinatura continua fechado
