"""Mudança de casa dos arquivos: leva tudo da pasta do PC (backend/media) para o depósito na nuvem.

Roda uma vez, no PC, com as variáveis S3_* do depósito (no .env ou no terminal):

    python -m app.subir_arquivos            # mostra o que vai subir, sem mandar nada
    python -m app.subir_arquivos --enviar   # sobe de verdade

Cada arquivo vai com a MESMA etiqueta (o caminho dentro da pasta), então o banco continua apontando certo.
O que já está no depósito é pulado: dá para rodar de novo se a internet cair no meio.
"""
import mimetypes
import sys

from .config import settings
from . import storage


def main(argv: list[str]) -> int:
    enviar = "--enviar" in argv
    root = storage.ROOT
    if not root.is_dir():
        print(f"Pasta não encontrada: {root}")
        return 1
    settings.storage = "s3"
    if not (settings.s3_endpoint and settings.s3_bucket and settings.s3_access_key_id and settings.s3_secret_access_key):
        print("Faltam S3_ENDPOINT, S3_BUCKET, S3_ACCESS_KEY_ID e S3_SECRET_ACCESS_KEY.")
        return 1
    dest = storage._make()
    files = sorted(p for p in root.rglob("*") if p.is_file())
    novos = pulados = erros = 0
    total = 0
    for p in files:
        key = p.relative_to(root).as_posix()
        if dest.exists(key):
            pulados += 1
            continue
        total += p.stat().st_size
        if not enviar:
            novos += 1
            continue
        try:
            dest.put(key, p.read_bytes(), mimetypes.guess_type(p.name)[0] or "application/octet-stream")
            novos += 1
        except Exception as e:  # segue com os outros e conta no fim
            erros += 1
            print(f"ERRO {key}: {e}")
    acao = "enviados" if enviar else "a enviar"
    print(f"{len(files)} arquivos na pasta | {novos} {acao} ({total / 1048576:.1f} MB) | {pulados} já estavam lá | {erros} erros")
    if not enviar and novos:
        print("Nada foi enviado. Para enviar: python -m app.subir_arquivos --enviar")
    return 1 if erros else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
