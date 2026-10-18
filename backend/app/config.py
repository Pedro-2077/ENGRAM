import contextvars

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    database_url: str = "postgresql+psycopg://engram:engram@localhost:5433/engram"
    secret_key: str = "troque-esta-chave-em-producao"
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


settings = Settings()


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
