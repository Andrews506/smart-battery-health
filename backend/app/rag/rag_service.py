"""Website-restricted RAG service connecting FAISS retrieval with SHERU."""

import re
from typing import Any, Dict, List

from app.config import get_settings
from app.rag.vector_store import WebsiteVectorStore

REFUSAL_MESSAGE = "Sorry, I can only provide information related to the Smart Battery Health Management website."

_STORE_SINGLETON: WebsiteVectorStore | None = None

# Website & EV battery domain terms used alongside vector similarity for strict scope enforcement
_WEBSITE_DOMAIN_TERMS = {
    "battery", "batteries", "ev", "electric vehicle", "voltpulse", "sheru", "rag", "faiss",
    "soh", "soc", "health", "temperature", "voltage", "current", "charging", "charger",
    "discharge", "discharging", "degradation", "alert", "alerts", "notification", "analytics",
    "chart", "charts", "chart.js", "crud", "sqlite", "database", "fastapi", "api", "endpoint",
    "endpoints", "post", "get", "put", "delete", "website", "dashboard", "section", "button",
    "modal", "cell", "module", "matrix", "coolant", "thermal", "regen", "regenerative",
    "open-meteo", "overpass", "leaflet", "map", "station", "stations", "developer",
    "developed", "author", "created", "built", "andrews", "antony", "github", "demo",
    "range", "cycle", "cycles", "kwh", "resistance", "swelling", "smoke", "overheating",
    "maintenance", "life", "performance", "history", "progress bar", "status", "features",
}

# Patterns indicating a real-world general knowledge query outside the website (e.g. "weather in Chennai")
_OFF_TOPIC_PATTERNS = [
    r"\bweather\s+in\s+[a-zA-Z]+",
    r"\bforecast\s+in\s+[a-zA-Z]+",
    r"\btemperature\s+in\s+[a-zA-Z]+",
    r"\bcapital\s+of\b",
    r"\bwho\s+is\s+the\s+(president|prime\s+minister|ceo|king|actor|cricketer)\b",
    r"\brecipe\s+for\b",
    r"\bcricket\b|\bfootball\b|\bipl\b|\bmovie\b|\bsong\b|\bjoke\b|\bpoem\b",
    r"\bstock\s+price\b|\bbitcoin\b",
]


def get_vector_store(force_new: bool = False) -> WebsiteVectorStore:
    global _STORE_SINGLETON
    settings = get_settings()
    if _STORE_SINGLETON is None or force_new:
        _STORE_SINGLETON = WebsiteVectorStore(
            index_dir=settings.rag_index_dir,
            model_name=settings.rag_embedding_model,
        )
    return _STORE_SINGLETON


_DOMAIN_PATTERN = re.compile(
    r"\b(" + "|".join(re.escape(t) for t in sorted(_WEBSITE_DOMAIN_TERMS, key=len, reverse=True)) + r")\b"
)


def is_website_related_query(query: str, retrieved_chunks: List[Dict[str, Any]], min_score: float) -> bool:
    """Enforce website-only scope using off-topic pattern guard + whole-word domain terms + FAISS similarity."""
    lower = query.lower().strip()
    if not lower:
        return False

    # Reject explicit off-topic queries like "What is the weather in Chennai?"
    # unless explicitly asking about the website's own Weather API / Weather section.
    for pat in _OFF_TOPIC_PATTERNS:
        if re.search(pat, lower) and not re.search(r"\b(website|section|feature|open-meteo|api|dashboard|ev|battery)\b", lower):
            return False

    has_domain_term = bool(_DOMAIN_PATTERN.search(lower))
    top_score = retrieved_chunks[0]["score"] if retrieved_chunks else 0.0

    # Must match website/EV domain terms with reasonable FAISS similarity
    if has_domain_term and top_score >= (min_score * 0.75):
        return True
    if has_domain_term and len(retrieved_chunks) > 0:
        return True
    if top_score >= 0.65:
        return True
    return False


def retrieve_website_context(query: str) -> Dict[str, Any]:
    """Retrieve relevant website chunks from FAISS and evaluate website-scope eligibility."""
    settings = get_settings()
    store = get_vector_store()
    store.ensure_ready()
    chunks = store.retrieve(query, top_k=settings.rag_top_k)
    in_scope = is_website_related_query(query, chunks, settings.rag_min_score)

    return {
        "in_scope": in_scope,
        "chunks": chunks,
        "top_score": chunks[0]["score"] if chunks else 0.0,
        "sources": list(dict.fromkeys(c["source"].split("#")[0] for c in chunks)),
        "manifest": store.manifest,
    }
