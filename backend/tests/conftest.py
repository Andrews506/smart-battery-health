"""Pytest fixtures providing isolated temporary SQLite databases per test."""

from pathlib import Path
import sys

from fastapi.testclient import TestClient
import pytest

BACKEND_ROOT = Path(__file__).resolve().parents[1]
if str(BACKEND_ROOT) not in sys.path:
    sys.path.insert(0, str(BACKEND_ROOT))

from app.config import get_settings
from app.database import configure_database, init_db
from app.main import create_app
from app.rag.rag_service import get_vector_store
from app.routers.chat import reset_rate_limiter


@pytest.fixture()
def temp_db_path(tmp_path: Path) -> Path:
    return tmp_path / "test_volt_pulse.db"


@pytest.fixture()
def client(temp_db_path: Path, monkeypatch: pytest.MonkeyPatch):
    rag_dir = BACKEND_ROOT / "data" / "test_rag_index"
    monkeypatch.setenv("DB_PATH", str(temp_db_path))
    monkeypatch.setenv("DATABASE_URL", f"sqlite:///{temp_db_path.as_posix()}")
    monkeypatch.setenv("AUTO_SEED_DEMO", "false")
    monkeypatch.setenv("ALLOWED_ORIGINS", "https://andrews506.github.io,http://localhost:8085")
    monkeypatch.setenv("GEMINI_API_KEY", "TEST_SECRET_DO_NOT_LEAK_XYZ")
    monkeypatch.setenv("GEMINI_MODEL", "gemini-2.5-flash")
    monkeypatch.setenv("CHAT_RATE_LIMIT_PER_MIN", "20")
    monkeypatch.setenv("RAG_INDEX_DIR", str(rag_dir))

    get_settings.cache_clear()
    reset_rate_limiter()
    get_vector_store(force_new=True)
    configure_database(f"sqlite:///{temp_db_path.as_posix()}")
    init_db()

    app = create_app()
    with TestClient(app) as test_client:
        yield test_client

    get_settings.cache_clear()
    reset_rate_limiter()
