"""Application configuration loaded from environment variables."""

from functools import lru_cache
from pathlib import Path
from typing import List
import os

from dotenv import load_dotenv

load_dotenv()


class Settings:
    def __init__(self) -> None:
        self.app_env: str = os.getenv("APP_ENV", "development").strip().lower()
        self.db_path: str = os.getenv("DB_PATH", "./data/volt_pulse.db").strip()
        raw_db_url = os.getenv("DATABASE_URL", "").strip()
        if raw_db_url:
            self.database_url = raw_db_url
        else:
            db_file = Path(self.db_path).resolve()
            db_file.parent.mkdir(parents=True, exist_ok=True)
            self.database_url = f"sqlite:///{db_file.as_posix()}"

        self.auto_seed_demo: bool = os.getenv("AUTO_SEED_DEMO", "true").strip().lower() in {
            "1",
            "true",
            "yes",
        }

        raw_origins = os.getenv(
            "ALLOWED_ORIGINS",
            "https://andrews506.github.io,http://localhost:8085,http://127.0.0.1:8085,http://localhost:5500,http://127.0.0.1:5500",
        )
        self.allowed_origins: List[str] = [
            o.strip().rstrip("/") for o in raw_origins.split(",") if o.strip() and o.strip() != "*"
        ]
        if "https://andrews506.github.io" not in self.allowed_origins:
            self.allowed_origins.append("https://andrews506.github.io")

        self.gemini_api_key: str = os.getenv("GEMINI_API_KEY", "").strip()
        self.gemini_model: str = os.getenv("GEMINI_MODEL", "gemini-2.5-flash").strip()
        self.gemini_timeout_seconds: float = float(os.getenv("GEMINI_TIMEOUT_SECONDS", "20"))
        self.chat_history_turns: int = max(1, int(os.getenv("CHAT_HISTORY_TURNS", "8")))
        self.chat_rate_limit_per_min: int = max(1, int(os.getenv("CHAT_RATE_LIMIT_PER_MIN", "20")))
        self.rag_index_dir: str = os.getenv("RAG_INDEX_DIR", "./data/rag_index").strip()
        self.rag_embedding_model: str = os.getenv("RAG_EMBEDDING_MODEL", "BAAI/bge-small-en-v1.5").strip()
        self.rag_top_k: int = max(1, int(os.getenv("RAG_TOP_K", "5")))
        self.rag_min_score: float = float(os.getenv("RAG_MIN_SCORE", "0.42"))


@lru_cache
def get_settings() -> Settings:
    return Settings()
