import contextvars
import secrets
from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    database_url: str = "postgresql+psycopg://engram:engram@localhost:5433/engram"
    secret_key: str = "troque-esta-chave-em-producao"  # sem SECRET_KEY no .env, vira a chave de backend/.secret_key
    access_token_minutes: int = 60 * 24 * 30
    # "gemini" usa a API do Google; "mock" gera conteúdo de exemplo sem internet
    ai_provider: str = "gemini"
    gemini_api_key: str = ""
    gemini_model: str = "gemini-3.5-flash-lite"
    nvidia_api_key: str = ""
    # cadeia de reserva montada por app_config.apply: provedores ativos na ordem, e modelos da NVIDIA ligados
    ai_chain: list[str] = ["gemini"]
    nvidia_models: list[str] = ["nvidia/nemotron-3-super-120b-a12b", "openai/gpt-oss-20b", "z-ai/glm-5.3"]
    max_source_chars: int = 150000
    cors_origins: str = "http://localhost:5173,http://127.0.0.1:5173"
    # e-mail: com BREVO_API_KEY o envio é de verdade pelo Brevo; sem ela, o e-mail só fica salvo em backend/outbox
    brevo_api_key: str = ""
    email_from: str = ""
    email_from_name: str = "Engram"
    # quantos "porteiros" (proxies) ficam entre a internet e o servidor no deploy (ex.: Railway = 1);
    # 0 = nenhum (no seu PC): o IP vem direto da conexão e o cabeçalho X-Forwarded-For é ignorado
    proxy_hops: int = 0
    data_key: str = ""  # chave que embaralha o segredo das duas etapas no banco (vazia = usa a SECRET_KEY)
    app_url: str = ""  # endereço do app nos links dos e-mails (ex.: https://engram.app); vazio usa o da própria requisição
    # pasta dos arquivos enviados (imagens, áudios, materiais das Turmas); no servidor, aponta para o disco permanente
    media_dir: str = ""


settings = Settings()

# O Railway (e outros) entregam "postgresql://..."; o SQLAlchemy precisa saber que o motorista é o psycopg.
for _p in ("postgres://", "postgresql://"):
    if settings.database_url.startswith(_p):
        settings.database_url = "postgresql+psycopg://" + settings.database_url[len(_p):]

DEFAULT_SECRET = "troque-esta-chave-em-producao"


def _ensure_secret() -> None:
    """Sem SECRET_KEY no .env, usa uma chave aleatória guardada em backend/.secret_key (criada na 1ª vez).

    Assim o app nunca roda com a chave padrão, que é pública no código: com ela qualquer um
    conseguiria fabricar um login válido."""
    if settings.secret_key != DEFAULT_SECRET:
        return
    import os
    if os.environ.get("RAILWAY_ENVIRONMENT"):  # no servidor o disco do app some a cada deploy: a chave tem que vir do ambiente
        raise RuntimeError("Falta a variável SECRET_KEY no servidor. Gere uma chave longa e coloque nas variáveis do Railway.")
    path = Path(__file__).resolve().parent.parent / ".secret_key"
    try:
        key = path.read_text(encoding="utf-8").strip()
    except OSError:
        key = ""
    if len(key) < 32:
        key = secrets.token_urlsafe(48)
        path.write_text(key, encoding="utf-8")
    settings.secret_key = key


_ensure_secret()


# Configuração de IA POR PESSOA: a requisição guarda aqui (um dict compartilhado) as chaves, o modelo e a
# cadeia da conta que está logada. O ai.py lê tudo por `request_settings`, que olha primeiro este dict.
CFG: contextvars.ContextVar = contextvars.ContextVar("ai_cfg", default=None)


class _RequestSettings:
    def __getattr__(self, name):
        cfg = CFG.get()
        if cfg is not None and name in cfg:
            return cfg[name]
        return getattr(settings, name)

    def __setattr__(self, name, value):  # só usado por testes: mexe no padrão, nunca na conta da requisição
        setattr(settings, name, value)


request_settings = _RequestSettings()
