from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy.orm import Session

from . import ai, app_config
from .db import get_db
from .models import User
from .routes import ai_http
from .security import current_user

router = APIRouter(prefix="/api/settings")


class KeyIn(BaseModel):
    key: str


class ChoiceIn(BaseModel):
    mock: bool | None = None
    gemini_model: str | None = None
    order: list[str] | None = None
    enabled: dict[str, bool] | None = None
    nvidia_order: list[str] | None = None
    nvidia_on: dict[str, bool] | None = None


def _prov(prov: str) -> str:
    if prov not in app_config.NAMES:
        raise HTTPException(404, "Provedor desconhecido.")
    return prov


def _fail(e: ai.AIError, prov: str) -> HTTPException:
    h = ai_http(e)
    h.detail["provider"] = app_config.NAMES[prov]
    return h


def _ping_any(prov: str, key: str) -> str:
    """Testa a chave. Na NVIDIA, tenta os modelos na ordem até um responder (a conta pode não ter todos)."""
    if prov == "gemini":
        try:
            ai.ping(key, _current_model(), prov)
            return "ok"
        except ai.AIError as e:
            if e.kind == "limite":
                return "limite"
            raise
    first = None
    for m in app_config.nvidia_order_ids():
        try:
            ai.ping(key, m, prov)
            return "ok"
        except ai.AIError as e:
            if e.kind == "limite":
                return "limite"
            if e.kind == "chave":
                raise
            first = first or e
    raise first


def _current_key(prov: str) -> str:
    from .config import request_settings as settings
    return settings.nvidia_api_key if prov == "nvidia" else settings.gemini_api_key


def _current_model() -> str:
    from .config import request_settings as settings
    return settings.gemini_model


@router.get("/ai")
def get_ai(db: Session = Depends(get_db), user: User = Depends(current_user)):
    return app_config.view(db, user.id)


@router.put("/ai/{prov}/key")
def put_key(prov: str, body: KeyIn, db: Session = Depends(get_db), user: User = Depends(current_user)):
    prov = _prov(prov)
    key = body.key.strip()
    if len(key) < 20 or " " in key:
        raise _fail(ai.AIError(f"A chave do {app_config.NAMES[prov]} foi recusada: ela parece incompleta.", "chave"), prov)
    try:
        status = _ping_any(prov, key)
    except ai.AIError as e:
        raise _fail(e, prov)
    app_config.save_key(db, user.id, prov, key, status)
    return app_config.view(db, user.id)


@router.post("/ai/{prov}/test")
def test_key(prov: str, db: Session = Depends(get_db), user: User = Depends(current_user)):
    prov = _prov(prov)
    if not _current_key(prov):
        raise _fail(ai.AIError(f"Falta a chave do {app_config.NAMES[prov]}.", "chave"), prov)
    try:
        status = _ping_any(prov, _current_key(prov))
    except ai.AIError as e:
        raise _fail(e, prov)
    app_config.mark(db, user.id, prov, status)
    db.commit()
    return app_config.view(db, user.id)


@router.delete("/ai/{prov}/key")
def delete_key(prov: str, db: Session = Depends(get_db), user: User = Depends(current_user)):
    app_config.remove_key(db, user.id, _prov(prov))
    return app_config.view(db, user.id)


@router.put("/ai")
def put_choice(body: ChoiceIn, db: Session = Depends(get_db), user: User = Depends(current_user)):
    if body.order is not None and sorted(body.order) != sorted(app_config.NAMES):
        raise HTTPException(422, "Ordem de provedores inválida.")
    if body.enabled is not None and any(p not in app_config.NAMES for p in body.enabled):
        raise HTTPException(422, "Provedor desconhecido.")
    if body.gemini_model is not None and not (body.gemini_model in app_config.MODELS["gemini"] or body.gemini_model in app_config.OLD_MODELS["gemini"]):
        raise HTTPException(422, "Modelo desconhecido.")
    if body.nvidia_order is not None and sorted(body.nvidia_order) != sorted(app_config.NVIDIA_MODELS):
        raise HTTPException(422, "Ordem de modelos inválida.")
    if body.nvidia_on is not None:
        if any(m not in app_config.NVIDIA_MODELS for m in body.nvidia_on):
            raise HTTPException(422, "Modelo desconhecido.")
        if not any(body.nvidia_on.get(m) for m in app_config.NVIDIA_MODELS):
            raise HTTPException(422, "Deixe pelo menos um modelo da NVIDIA ligado.")
    app_config.save_choice(db, user.id, body.mock, body.gemini_model, body.order, body.enabled, body.nvidia_order, body.nvidia_on)
    return app_config.view(db, user.id)
