from pathlib import Path

from fastapi import Depends, FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi import HTTPException
from fastapi.staticfiles import StaticFiles

from .config import settings, is_production
from .db import Base, engine, migrate, migrate_profiles
from .accounts import router as accounts_router, purge_expired
from .emailcheck import require_ok as require_email_ok
from .materias import router as materias_router
from .routes import router
from .media import router as media_router
from .english import router as english_router
from .turmas import router as turmas_router
from .turma_items import router as turma_items_router
from .today import router as today_router
from .settings_routes import router as settings_router
from . import app_config, profiles, review_guard, secretbox
from .db import SessionLocal

Base.metadata.create_all(engine)
migrate()
migrate_profiles()
with SessionLocal() as _db:
    app_config.migrate_to_first_user(_db)
    profiles.backfill_days(_db)
    purge_expired(_db)
    review_guard.run_fixes(_db)
    secretbox.seal_old(_db)  # segredos das duas etapas que ainda estavam em texto puro

# No ar, a documentação automática da API (/docs) fica desligada: não precisa mostrar o mapa da casa
_prod = is_production()
app = FastAPI(
    title="Engram",
    docs_url=None if _prod else "/docs",
    redoc_url=None if _prod else "/redoc",
    openapi_url=None if _prod else "/openapi.json",
)
app.add_middleware(
    CORSMiddleware,
    allow_origins=[o.strip() for o in settings.cors_origins.split(",") if o.strip()],
    allow_methods=["*"],
    allow_headers=["*"],
    expose_headers=["X-AI-Used"],
)


@app.middleware("http")
async def ai_used_header(request, call_next):
    """Diz ao app qual provedor de IA respondeu (para o selo "Gerado com ...")."""
    import json as _json
    from . import ai as _ai
    run: dict = {}
    _ai.RUN.set(run)
    from . import config as _cfg
    _cfg.CFG.set({})
    resp = await call_next(request)
    if run:
        resp.headers["X-AI-Used"] = _json.dumps(run, ensure_ascii=True, separators=(",", ":"))
    return resp


@app.middleware("http")
async def offline_once(request, call_next):
    """Mudança feita sem internet (cabeçalho X-Offline-Op): se o aparelho reenviar a mesma, não faz de novo."""
    op = (request.headers.get("x-offline-op") or "")[:40]
    if not op or request.method == "GET":
        return await call_next(request)
    from fastapi.responses import JSONResponse
    from datetime import datetime, timezone
    with SessionLocal() as db:
        if db.get(review_guard.OfflineOp, op) is not None:
            return JSONResponse({"ok": True, "dup": True})
    resp = await call_next(request)
    if resp.status_code < 500:
        with SessionLocal() as db:
            try:
                db.add(review_guard.OfflineOp(op_id=op, user_id=0, at=datetime.now(timezone.utc)))
                db.commit()
            except Exception:
                db.rollback()
    return resp


app.include_router(router)
app.include_router(accounts_router)
app.include_router(materias_router)
app.include_router(settings_router)
app.include_router(media_router)
app.include_router(english_router)
app.include_router(turmas_router, dependencies=[Depends(require_email_ok)])  # Turmas só com e-mail confirmado
app.include_router(turma_items_router)
app.include_router(today_router)

# Se o frontend foi compilado (frontend/dist), o mesmo servidor entrega o app.
DIST = Path(__file__).resolve().parents[2] / "frontend" / "dist"
if DIST.is_dir():
    app.mount("/assets", StaticFiles(directory=DIST / "assets"), name="assets")

    @app.get("/{path:path}", include_in_schema=False)
    def spa(path: str):
        if path == "api" or path.startswith("api/"):
            raise HTTPException(status_code=404, detail="Rota não encontrada.")
        f = (DIST / path).resolve()
        if path and f.is_file() and DIST in f.parents:
            return FileResponse(f)
        return FileResponse(DIST / "index.html")
