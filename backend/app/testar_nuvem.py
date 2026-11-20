"""Teste rápido da nuvem: o banco (Neon) responde? o depósito aceita guardar, ler e apagar?

Roda no PC, lendo backend/neon.env (que nunca vai para o GitHub). Não mostra nenhuma senha.
    python -m app.testar_nuvem
"""
import sys
import time
from pathlib import Path

ENV = Path(__file__).resolve().parents[1] / "neon.env"


def carregar() -> dict:
    if not ENV.is_file():
        print(f"Não achei {ENV}")
        sys.exit(1)
    out = {}
    for linha in ENV.read_text(encoding="utf-8-sig").splitlines():
        linha = linha.strip()
        if linha and not linha.startswith("#") and "=" in linha:
            k, v = linha.split("=", 1)
            out[k.strip()] = v.strip().strip('"')
    return out


def testar_banco(env: dict) -> bool:
    from sqlalchemy import create_engine, text
    url = env.get("DATABASE_URL", "")
    for p in ("postgres://", "postgresql://"):
        if url.startswith(p):
            url = "postgresql+psycopg://" + url[len(p):]
    try:
        t = time.time()
        with create_engine(url).connect() as cx:
            v = cx.execute(text("select version()")).scalar()
            n = cx.execute(text("select count(*) from information_schema.tables where table_schema='public'")).scalar()
        print(f"[OK] Banco respondeu em {time.time() - t:.1f}s: {v.split(' on ')[0]} | tabelas: {n}")
        return True
    except Exception as e:
        print(f"[ERRO] Banco: {type(e).__name__}: {str(e).splitlines()[0][:200]}")
        return False


def testar_deposito(env: dict) -> bool:
    import boto3
    from botocore.config import Config
    try:
        c = boto3.client("s3", endpoint_url=env["S3_ENDPOINT"], region_name=env.get("S3_REGION") or "auto",
                         aws_access_key_id=env["S3_ACCESS_KEY_ID"], aws_secret_access_key=env["S3_SECRET_ACCESS_KEY"],
                         config=Config(signature_version="s3v4", s3={"addressing_style": "path"}))
        b, k = env["S3_BUCKET"], "teste/engram-teste.txt"
        c.put_object(Bucket=b, Key=k, Body=b"ola do Engram", ContentType="text/plain")
        lido = c.get_object(Bucket=b, Key=k)["Body"].read()
        link = c.generate_presigned_url("get_object", Params={"Bucket": b, "Key": k}, ExpiresIn=60)
        import urllib.request
        pelo_link = urllib.request.urlopen(link, timeout=20).read()
        c.delete_object(Bucket=b, Key=k)
        ok = lido == pelo_link == b"ola do Engram"
        print(("[OK]" if ok else "[ERRO]") + " Depósito: guardou, leu, abriu pelo link assinado e apagou o arquivo de teste")
        return ok
    except Exception as e:
        print(f"[ERRO] Depósito: {type(e).__name__}: {str(e).splitlines()[0][:200]}")
        return False


if __name__ == "__main__":
    env = carregar()
    a = testar_banco(env)
    b = testar_deposito(env)
    print("\nTudo certo!" if a and b else "\nAlgo falhou: mande um print desta janela.")
    sys.exit(0 if a and b else 1)
