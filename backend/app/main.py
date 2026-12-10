"""VoltPulse FastAPI application entry point."""

from contextlib import asynccontextmanager

from fastapi import FastAPI, HTTPException, Request, status
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from sqlalchemy import text

from app.config import get_settings
from app.database import SessionLocal, engine, init_db
from app.rag.rag_service import get_vector_store
from app.routers import batteries, chat
from app.seed import seed_if_empty


@asynccontextmanager
async def lifespan(_app: FastAPI):
    settings = get_settings()
    init_db()
    if settings.auto_seed_demo:
        with SessionLocal() as db:
            seed_if_empty(db)
    get_vector_store().ensure_ready()
    yield


def create_app() -> FastAPI:
    settings = get_settings()
    app = FastAPI(
        title="VoltPulse EV Battery Health API",
        version="2.0.0",
        description="FastAPI + SQLite CRUD backend and SHERU Gemini EV Battery Assistant.",
        lifespan=lifespan,
    )

    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.allowed_origins,
        allow_credentials=False,
        allow_methods=["GET", "POST", "PUT", "DELETE", "OPTIONS"],
        allow_headers=["Content-Type", "Authorization"],
    )

    @app.exception_handler(HTTPException)
    async def http_exception_handler(_request: Request, exc: HTTPException) -> JSONResponse:
        if isinstance(exc.detail, dict) and "detail" in exc.detail and "code" in exc.detail:
            payload = {"detail": str(exc.detail["detail"]), "code": str(exc.detail["code"])}
        else:
            payload = {"detail": str(exc.detail), "code": f"HTTP_{exc.status_code}"}
        return JSONResponse(status_code=exc.status_code, content=payload)

    @app.exception_handler(RequestValidationError)
    async def validation_exception_handler(_request: Request, exc: RequestValidationError) -> JSONResponse:
        errors = exc.errors()
        if errors:
            first = errors[0]
            loc = ".".join(str(x) for x in first.get("loc", []) if x != "body")
            msg = first.get("msg", "Invalid input.")
            detail = f"{loc}: {msg}" if loc else msg
        else:
            detail = "Invalid request payload."
        return JSONResponse(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            content={"detail": detail, "code": "VALIDATION_ERROR"},
        )

    @app.exception_handler(Exception)
    async def unhandled_exception_handler(_request: Request, _exc: Exception) -> JSONResponse:
        return JSONResponse(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            content={"detail": "An unexpected internal server error occurred.", "code": "INTERNAL_SERVER_ERROR"},
        )

    @app.get("/health", tags=["Health"])
    def health_check():
        db_status = "connected"
        try:
            with engine.connect() as conn:
                conn.execute(text("SELECT 1"))
        except Exception:
            db_status = "error"
            return JSONResponse(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                content={"detail": "Database connection failed.", "code": "DATABASE_UNAVAILABLE"},
            )
        store = get_vector_store()
        manifest = store.manifest or {}
        return {
            "status": "ok",
            "database": db_status,
            "gemini_configured": bool(get_settings().gemini_api_key),
            "rag_ready": bool(manifest.get("chunk_count")),
            "rag_chunks": manifest.get("chunk_count", 0),
        }

    @app.get("/rag/status", tags=["RAG"])
    def rag_status():
        store = get_vector_store()
        manifest = store.ensure_ready()
        return manifest

    @app.post("/rag/reindex", tags=["RAG"])
    def rag_reindex():
        store = get_vector_store()
        manifest = store.rebuild()
        return {"reindexed": True, **manifest}

    app.include_router(batteries.router)
    app.include_router(chat.router)
    return app


app = create_app()
