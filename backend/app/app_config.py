"""Configurações de IA guardadas no banco (têm prioridade sobre o arquivo .env).

Cadeia de reserva: os provedores com chave e ligados são tentados na ordem; se um falha, o próximo assume.
"""
from datetime import datetime, timezone

from sqlalchemy.orm import Session

from . import config as _config
from .config import settings
from .models import AppSetting, User, UserSetting

NAMES = {"gemini": "Gemini", "nvidia": "NVIDIA"}
MODELS = {"gemini": {"gemini-3.5-flash-lite": "Gemini 3.5 Flash-Lite"}}
# Modelos antigos do Gemini: o Google só mantém para quem já usava. Seguem aceitos se já estavam em uso.
OLD_MODELS = {"gemini": ("gemini-2.5-flash", "gemini-2.5-flash-lite", "gemini-2.5-pro")}
# Modelos da NVIDIA, na ordem padrão de tentativa.
NVIDIA_MODELS = {
    "nvidia/nemotron-3-super-120b-a12b": "Nemotron 3 Super 120B",
    "openai/gpt-oss-20b": "GPT-OSS 20B",
    "z-ai/glm-5.3": "GLM-5.3",
}
_ENV = {
    "mock": settings.ai_provider == "mock",
    "gemini": {"key": settings.gemini_api_key, "model": settings.gemini_model},
    "nvidia": {"key": settings.nvidia_api_key},
}


def _get(db: Session, uid: int, name: str):
    row = db.get(UserSetting, (uid, name))
    return None if row is None else row.value


def _put(db: Session, uid: int, name: str, value: str) -> None:
    row = db.get(UserSetting, (uid, name))
    if row is None:
        db.add(UserSetting(user_id=uid, name=name, value=value))
    else:
        row.value = value


def _gemini_model(db: Session, uid: int) -> str:
    m = _get(db, uid, "gemini_model")
    ok = lambda x: x in MODELS["gemini"] or x in OLD_MODELS["gemini"]
    if m and ok(m):
        return m
    if ok(_ENV["gemini"]["model"]):
        return _ENV["gemini"]["model"]
    return next(iter(MODELS["gemini"]))


def _key(db: Session, uid: int, prov: str) -> str:
    """Chave da pessoa. Não existe chave "do app": cada conta usa a sua."""
    return _get(db, uid, prov + "_key") or ""


def _list(db: Session, uid: int, name: str, allowed, default: list[str]) -> list[str]:
    raw = _get(db, uid, name)
    if raw is None:
        return list(default)
    out = [x for x in raw.split(",") if x in allowed]
    return out


def order(db: Session, uid: int) -> list[str]:
    """Ordem dos provedores; completa com os que faltarem."""
    o = _list(db, uid, "ai_order", NAMES, list(NAMES))
    return o + [p for p in NAMES if p not in o]


def enabled(db: Session, uid: int) -> dict:
    on = _list(db, uid, "ai_on", NAMES, list(NAMES))
    return {p: p in on for p in NAMES}


def nvidia_order(db: Session, uid: int) -> list[dict]:
    o = _list(db, uid, "nvidia_order", NVIDIA_MODELS, list(NVIDIA_MODELS))
    o += [m for m in NVIDIA_MODELS if m not in o]
    on = _list(db, uid, "nvidia_on", NVIDIA_MODELS, list(NVIDIA_MODELS))
    return [{"id": m, "label": NVIDIA_MODELS[m], "on": m in on} for m in o]


def nvidia_order_ids() -> list[str]:
    """Ordem atual dos modelos ligados (já aplicada em settings), ou todos se nenhum."""
    return _config.request_settings.nvidia_models or list(NVIDIA_MODELS)


def apply(db: Session, uid: int) -> None:
    """Põe a configuração DESTA pessoa na requisição atual. O ai.py lê tudo daqui (config.request_settings)."""
    cfg = _config.CFG.get()
    if cfg is None:  # fora de uma requisição (scripts, testes): não há conta ativa
        return
    gkey, nkey = _key(db, uid, "gemini"), _key(db, uid, "nvidia")
    mock = _get(db, uid, "mock")
    mock = _ENV["mock"] if mock is None else mock == "1"
    on = enabled(db, uid)
    keys = {"gemini": gkey, "nvidia": nkey}
    cfg.clear()
    cfg.update(
        gemini_api_key=gkey, gemini_model=_gemini_model(db, uid), nvidia_api_key=nkey,
        ai_provider="mock" if mock else "gemini",
        ai_chain=[p for p in order(db, uid) if on[p] and keys[p]],
        nvidia_models=[m["id"] for m in nvidia_order(db, uid) if m["on"]] or list(NVIDIA_MODELS),
    )


def migrate_to_first_user(db: Session) -> None:
    """Uma vez só: as chaves e escolhas que eram do app inteiro passam para a conta mais antiga (a do dono)."""
    if db.query(UserSetting).first() is not None:
        return
    first = db.query(User).order_by(User.id).first()
    if first is None:
        return
    rows = {r.name: r.value for r in db.query(AppSetting).all()}
    for prov in NAMES:
        if not rows.get(prov + "_key") and _ENV[prov]["key"]:
            rows[prov + "_key"] = _ENV[prov]["key"]
    for name, value in rows.items():
        _put(db, first.id, name, value)
    db.commit()


def mask(key: str) -> str:
    return "" if not key else key[:4] + "•" * 20 + key[-4:]


def view(db: Session, uid: int) -> dict:
    apply(db, uid)
    mock = _get(db, uid, "mock")
    out = {"mock": _ENV["mock"] if mock is None else mock == "1", "order": order(db, uid), "enabled": enabled(db, uid),
           "nvidia_models": nvidia_order(db, uid), "providers": {}, "chain": _config.CFG.get().get("ai_chain", []) if _config.CFG.get() else []}
    for prov in NAMES:
        key = _key(db, uid, prov)
        p = {
            "name": NAMES[prov], "has_key": bool(key), "key_masked": mask(key),
            "source": "app" if key else "",
            "tested_at": _get(db, uid, prov + "_tested_at") or "", "status": _get(db, uid, prov + "_tested_status") or "",
        }
        if prov == "gemini":
            model = _gemini_model(db, uid)
            p["model"] = model
            p["models"] = [{"id": k, "label": v} for k, v in MODELS["gemini"].items()]
            if model not in MODELS["gemini"]:
                p["models"].append({"id": model, "label": model + " (antigo)"})
        out["providers"][prov] = p
    return out


def save_key(db: Session, uid: int, prov: str, key: str, status: str) -> None:
    _put(db, uid, prov + "_key", key)
    mark(db, uid, prov, status)
    db.commit()
    apply(db, uid)


def mark(db: Session, uid: int, prov: str, status: str) -> None:
    _put(db, uid, prov + "_tested_at", datetime.now(timezone.utc).isoformat())
    _put(db, uid, prov + "_tested_status", status)


def remove_key(db: Session, uid: int, prov: str) -> None:
    _put(db, uid, prov + "_key", "")
    _put(db, uid, prov + "_tested_at", "")
    _put(db, uid, prov + "_tested_status", "")
    db.commit()
    apply(db, uid)


def save_choice(db: Session, uid: int, mock: bool | None = None, gemini_model: str | None = None, order_: list[str] | None = None,
                on: dict | None = None, nv_order: list[str] | None = None, nv_on: dict | None = None) -> None:
    if mock is not None:
        _put(db, uid, "mock", "1" if mock else "0")
    if gemini_model is not None:
        _put(db, uid, "gemini_model", gemini_model)
    if order_ is not None:
        _put(db, uid, "ai_order", ",".join(order_))
    if on is not None:
        on = {**enabled(db, uid), **on}
        _put(db, uid, "ai_on", ",".join(p for p in order(db, uid) if on.get(p)))
    if nv_order is not None:
        _put(db, uid, "nvidia_order", ",".join(nv_order))
    if nv_on is not None:
        cur = {m["id"]: m["on"] for m in nvidia_order(db, uid)}
        nv_on = {**cur, **nv_on}
        _put(db, uid, "nvidia_on", ",".join(m for m in NVIDIA_MODELS if nv_on.get(m)))
    db.commit()
    apply(db, uid)
