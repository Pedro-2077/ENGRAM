"""Onde ficam os arquivos (imagens, áudios, materiais das Turmas).

- STORAGE=local (seu PC): numa pasta (backend/media ou MEDIA_DIR), como sempre foi.
- STORAGE=s3 (servidor no ar): num depósito na nuvem compatível com S3 (Neon Object Storage, Cloudflare R2...).
  O servidor confere quem pode ver e devolve um "ticket": um link assinado que vale pouco tempo e leva
  o navegador direto ao depósito. Assim o arquivo não passa pelo servidor (que tem tráfego limitado).

Cada arquivo tem uma etiqueta fixa (a "chave", ex.: "3f9a....mp3" ou "turmas/7b1c....pdf") que nunca muda;
o ticket muda, a etiqueta não. É pela etiqueta que o app vai guardar arquivos para usar offline.
"""
from pathlib import Path
from urllib.parse import quote

from fastapi.responses import FileResponse, RedirectResponse

from .config import settings

ROOT = Path(settings.media_dir) if settings.media_dir else Path(__file__).resolve().parents[1] / "media"
TICKET_SECONDS = 6 * 3600  # quanto vale o link direto ao depósito


def _disposition(kind: str, filename: str) -> str:
    safe = filename.encode("ascii", "ignore").decode().replace('"', "") or "arquivo"
    return f"{kind}; filename=\"{safe}\"; filename*=utf-8''{quote(filename)}"


class LocalStore:
    kind = "local"

    def __init__(self, root: Path):
        self.root = root

    def _p(self, key: str) -> Path:
        return self.root / key

    def put(self, key: str, data: bytes, mime: str) -> None:
        p = self._p(key)
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_bytes(data)

    def get(self, key: str) -> bytes | None:
        try:
            return self._p(key).read_bytes()
        except OSError:
            return None

    def exists(self, key: str) -> bool:
        return self._p(key).is_file()

    def delete(self, key: str) -> None:
        try:
            self._p(key).unlink(missing_ok=True)
        except OSError:
            pass

    def response(self, key: str, mime: str, *, cache: str, filename: str | None = None, disposition: str = "inline"):
        p = self._p(key)
        if not p.is_file():
            return None
        h = {"Cache-Control": cache, "X-Content-Type-Options": "nosniff"}
        if filename:
            return FileResponse(p, media_type=mime, content_disposition_type=disposition, filename=filename, headers=h)
        return FileResponse(p, media_type=mime, headers=h)


class S3Store:
    kind = "s3"

    def __init__(self, client, bucket: str):
        self.c = client
        self.bucket = bucket

    def put(self, key: str, data: bytes, mime: str) -> None:
        self.c.put_object(Bucket=self.bucket, Key=key, Body=data, ContentType=mime)

    def get(self, key: str) -> bytes | None:
        try:
            return self.c.get_object(Bucket=self.bucket, Key=key)["Body"].read()
        except Exception:
            return None

    def exists(self, key: str) -> bool:
        try:
            self.c.head_object(Bucket=self.bucket, Key=key)
            return True
        except Exception:
            return False

    def delete(self, key: str) -> None:
        try:
            self.c.delete_object(Bucket=self.bucket, Key=key)
        except Exception:
            pass

    def response(self, key: str, mime: str, *, cache: str, filename: str | None = None, disposition: str = "inline"):
        # Não confere se existe (seria uma ida a mais ao depósito a cada arquivo): se sumiu, o depósito responde 404.
        params = {"Bucket": self.bucket, "Key": key, "ResponseContentType": mime}
        if filename:
            params["ResponseContentDisposition"] = _disposition(disposition, filename)
        url = self.c.generate_presigned_url("get_object", Params=params, ExpiresIn=TICKET_SECONDS)
        # o redirecionamento pode ficar no cache do navegador, mas sempre menos tempo que o ticket vale
        return RedirectResponse(url, status_code=302, headers={"Cache-Control": "private, max-age=3600"})


def _make():
    if settings.storage.strip().lower() != "s3":
        return LocalStore(ROOT)
    import boto3
    from botocore.config import Config
    client = boto3.client(
        "s3",
        endpoint_url=settings.s3_endpoint,
        region_name=settings.s3_region or "auto",
        aws_access_key_id=settings.s3_access_key_id,
        aws_secret_access_key=settings.s3_secret_access_key,
        config=Config(signature_version="s3v4", s3={"addressing_style": "path"}, retries={"max_attempts": 3}),
    )
    return S3Store(client, settings.s3_bucket)


store = _make()
