"""Mudança de casa: copia o banco do PC (Docker) para o Neon e os arquivos para o depósito.

Roda no PC, com o Docker aberto, lendo backend/neon.env (que nunca vai para o GitHub):
    python -m app.mudar_para_nuvem

1) Banco: tira uma cópia completa do PostgreSQL do PC (pg_dump dentro do container "db") e cola no
   Neon. ATENÇÃO: o que estiver no banco da nuvem é APAGADO e trocado pela cópia do PC.
2) Confere tabela por tabela se a quantidade de linhas bateu.
3) Arquivos: leva backend/media para o depósito com as mesmas etiquetas (pula o que já está lá).
Não mostra nenhuma senha.
"""
import os
import subprocess
import sys
from pathlib import Path

BACKEND = Path(__file__).resolve().parents[1]
RAIZ = BACKEND.parent
ENV = BACKEND / "neon.env"


def carregar() -> dict:
    out = {}
    for linha in ENV.read_text(encoding="utf-8-sig").splitlines():
        linha = linha.strip()
        if linha and not linha.startswith("#") and "=" in linha:
            k, v = linha.split("=", 1)
            out[k.strip()] = v.strip().strip('"')
    return out


def _pg_url(url: str) -> str:
    """Endereço no formato do psql (sem o "+psycopg" do SQLAlchemy)."""
    return url.replace("postgresql+psycopg://", "postgresql://", 1)


def _sa_url(url: str) -> str:
    for p in ("postgres://", "postgresql://"):
        if url.startswith(p):
            return "postgresql+psycopg://" + url[len(p):]
    return url


def contar(url: str) -> dict:
    from sqlalchemy import create_engine, text
    with create_engine(_sa_url(url)).connect() as cx:
        nomes = [r[0] for r in cx.execute(text(
            "select table_name from information_schema.tables where table_schema='public' and table_type='BASE TABLE' order by 1"))]
        return {n: cx.execute(text(f'select count(*) from "{n}"')).scalar() for n in nomes}


def docker(*args: str, entrada: bytes | None = None) -> subprocess.CompletedProcess:
    return subprocess.run(["docker", "compose", "exec", "-T", "db", *args], cwd=RAIZ, input=entrada, capture_output=True)


def main() -> int:
    if not ENV.is_file():
        print(f"Não achei {ENV}")
        return 1
    env = carregar()
    nuvem = env.get("DATABASE_URL", "")
    if "neon.tech" not in nuvem:
        print("O DATABASE_URL do neon.env não parece ser do Neon. Parei por segurança.")
        return 1

    print("Isto APAGA o que estiver no banco da NUVEM e coloca no lugar a cópia do banco do PC.")
    print("O banco do PC não é alterado. Os arquivos do PC também ficam onde estão (só são copiados).")
    if input('Para continuar, digite SIM e aperte Enter: ').strip().upper() != "SIM":
        print("Cancelado. Nada foi mudado.")
        return 1

    # 1) cópia do banco do PC
    print("\n[1/4] Tirando a cópia do banco do PC...")
    r = docker("pg_dump", "-U", "engram", "-d", "engram", "--no-owner", "--no-privileges", "--clean", "--if-exists")
    if r.returncode != 0:
        print("[ERRO] Não consegui copiar o banco do PC. O Docker está aberto e o iniciar.bat já rodou alguma vez?")
        print(r.stderr.decode("utf-8", "replace")[-600:])
        return 1
    print(f"      Cópia pronta ({len(r.stdout) / 1048576:.1f} MB).")

    # 2) colar no Neon (o psql roda dentro do container do banco, que tem internet)
    print("[2/4] Colando a cópia no Neon (pode levar alguns minutos)...")
    copia = r.stdout  # fica só na memória: tem os dados de todo mundo, não vira arquivo largado no PC
    r = docker("psql", _pg_url(nuvem), "-q", "-v", "ON_ERROR_STOP=1", entrada=copia)
    if r.returncode != 0:
        print("[ERRO] O Neon recusou a cópia:")
        print(r.stderr.decode("utf-8", "replace")[-800:])
        return 1

    # 3) conferir linha por linha
    print("[3/4] Conferindo tabela por tabela...")
    from .config import settings  # banco do PC, do backend/.env
    pc, nv = contar(settings.database_url), contar(nuvem)
    diferentes = [t for t in pc if pc[t] != nv.get(t)]
    total = sum(pc.values())
    if diferentes:
        print("[ERRO] Tabelas com quantidade diferente: " + ", ".join(f"{t} (PC {pc[t]} x nuvem {nv.get(t)})" for t in diferentes))
        return 1
    print(f"      {len(pc)} tabelas e {total} linhas: tudo igual no PC e na nuvem.")

    # 4) arquivos para o depósito
    print("[4/4] Levando os arquivos (áudios, imagens, PDFs) para o depósito...")
    for k in ("STORAGE", "S3_ENDPOINT", "S3_REGION", "S3_BUCKET", "S3_ACCESS_KEY_ID", "S3_SECRET_ACCESS_KEY"):
        if env.get(k):
            os.environ[k] = env[k]
    from . import subir_arquivos
    from .config import settings as s
    for k in ("s3_endpoint", "s3_region", "s3_bucket", "s3_access_key_id", "s3_secret_access_key"):
        setattr(s, k, env.get(k.upper(), ""))
    if subir_arquivos.main(["--enviar"]) != 0:
        print("[ERRO] Algum arquivo não subiu. Pode rodar de novo: o que já subiu é pulado.")
        return 1

    print("\nMudança feita! Banco e arquivos estão na nuvem.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
