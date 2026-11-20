import os

if os.path.exists("test.db"):
    os.remove("test.db")
os.environ.setdefault("DATABASE_URL", "sqlite:///./test.db")
os.environ["AI_PROVIDER"] = "mock"
os.environ["SECRET_KEY"] = "chave-so-dos-testes-" + "x" * 32
os.environ["APP_ENV"] = "local"  # testes sempre no modo do PC, mesmo que a máquina tenha outra coisa configurada
os.environ["STORAGE"] = "local"

import pytest
from fastapi.testclient import TestClient

from app.db import Base, engine
from app.main import app


@pytest.fixture(autouse=True)
def _email_ja_confirmado(request, monkeypatch):
    """Nos testes, contas novas já nascem com o e-mail confirmado (como as contas antigas), para não
    precisar clicar no link em cada teste. Os testes de confirmação usam o marcador email_check."""
    if "email_check" not in request.keywords:
        from app import emailcheck
        monkeypatch.setattr(emailcheck, "start", lambda db, u: None)


@pytest.fixture()
def client():
    from app import ratelimit
    ratelimit.reset_all()
    Base.metadata.drop_all(engine)
    Base.metadata.create_all(engine)
    return TestClient(app)


@pytest.fixture()
def auth(client):
    r = client.post("/api/auth/register", json={"name": "Ana", "username": "ana", "email": "a@b.com", "password": "segredo-bom-1"})
    return {"Authorization": "Bearer " + r.json()["token"]}


def pytest_configure(config):
    config.addinivalue_line("markers", "email_check: conta nova começa com o e-mail não confirmado")
