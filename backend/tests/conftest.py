import os

if os.path.exists("test.db"):
    os.remove("test.db")
os.environ.setdefault("DATABASE_URL", "sqlite:///./test.db")
os.environ["AI_PROVIDER"] = "mock"
os.environ["SECRET_KEY"] = "test"

import pytest
from fastapi.testclient import TestClient

from app.db import Base, engine
from app.main import app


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
