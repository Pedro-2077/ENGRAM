import contextvars
import secrets
from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    # "local" = seu PC (oficina): arquivos na pasta, e-mail na outbox, tudo pode faltar.
    # "production" = servidor no ar (casa oficial): exige todas as peças, senão nem liga.
    app_env: str = "local"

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
    # onde guardar os arquivos: "local" (pasta acima) ou "s3" (depósito na nuvem: Neon Object Storage, Cloudflare R2...)
    storage: str = "local"
    s3_endpoint: str = ""
    s3_region: str = ""
    s3_bucket: str = ""
    s3_access_key_id: str = ""
    s3_secret_access_key: str = ""


settings = Settings()

# O Railway (e outros) entregam "postgresql://..."; o SQLAlchemy precisa saber que o motorista é o psycopg.
for _p in ("postgres://", "postgresql://"):
    if settings.database_url.startswith(_p):
        settings.database_url = "postgresql+psycopg://" + settings.database_url[len(_p):]

DEFAULT_SECRET = "troque-esta-chave-em-producao"


def is_production() -> bool:
    return settings.app_env.strip().lower() == "production"


def production_problems() -> list[str]:
    """O que falta para o servidor rodar no ar com segurança (lista vazia = tudo certo)."""
    s = settings
    falta = []
    if s.secret_key == DEFAULT_SECRET or len(s.secret_key) < 32:
        falta.append("SECRET_KEY: chave longa e aleatória (32+ caracteres), diferente da do PC")
    if len(s.data_key) < 16:
        falta.append("DATA_KEY: a chave que embaralhou o segredo das duas etapas (a SECRET_KEY do PC)")
    if "localhost" in s.database_url or "127.0.0.1" in s.database_url:
        falta.append("DATABASE_URL: o endereço do banco na nuvem (Neon), não o do PC")
    if not s.brevo_api_key or not s.email_from:
        falta.append("BREVO_API_KEY e EMAIL_FROM: sem eles os e-mails de confirmação e de senha não saem")
    if not s.app_url.startswith("https://"):
        falta.append("APP_URL: o endereço do app com https:// (vai nos links dos e-mails)")
    if s.proxy_hops < 1:
        falta.append("PROXY_HOPS: 1 (o servidor fica atrás de um proxy; sem isso o limite de tentativas trava todo mundo junto)")
    if s.storage.strip().lower() != "s3":
        falta.append("STORAGE: \"s3\" (no servidor o disco some a cada atualização; os arquivos vão para o depósito)")
    elif not (s.s3_endpoint and s.s3_bucket and s.s3_access_key_id and s.s3_secret_access_key):
        falta.append("S3_ENDPOINT, S3_BUCKET, S3_ACCESS_KEY_ID e S3_SECRET_ACCESS_KEY: o endereço e a chave do depósito")
    if s.ai_provider == "mock":
        falta.append("AI_PROVIDER: \"mock\" é só para teste no PC")
    return falta


def _ensure_secret() -> None:
    """No PC: sem SECRET_KEY no .env, usa uma chave aleatória guardada em backend/.secret_key (criada na 1ª vez).
    No servidor: confere todas as peças e se recusa a ligar se faltar alguma.

    Assim o app nunca roda com a chave padrão, que é pública no código: com ela qualquer um
    conseguiria fabricar um login válido."""
    if is_production():
        falta = production_problems()
        if falta:
            raise RuntimeError("Modo produção: o servidor não vai ligar até configurar:\n- " + "\n- ".join(falta))
        return
    if settings.secret_key != DEFAULT_SECRET:
        return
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
