"""Tests for website-specific RAG pipeline: chunking, FAISS embeddings, retrieval, and 10-question suite."""

from pathlib import Path

from fastapi.testclient import TestClient
import httpx
import pytest

from app.rag.collector import collect_website_documents
from app.rag.rag_service import REFUSAL_MESSAGE, retrieve_website_context
from app.rag.vector_store import WebsiteVectorStore


class _MockResponse:
    def __init__(self, status_code: int, json_data: dict):
        self.status_code = status_code
        self._json_data = json_data

    def json(self) -> dict:
        return self._json_data


def _mock_gemini_capturing(captured: dict):
    class MockClient:
        def __init__(self, *args, **kwargs):
            pass

        def __enter__(self):
            return self

        def __exit__(self, *args):
            return False

        def post(self, url, headers=None, json=None):
            captured["url"] = url
            captured["payload"] = json or {}
            prompt = json["contents"][-1]["parts"][0]["text"]
            return _MockResponse(
                200,
                {
                    "candidates": [
                        {
                            "finishReason": "STOP",
                            "content": {
                                "parts": [
                                    {"text": f"Grounded reply using website RAG context ({len(prompt)} chars)."}
                                ]
                            },
                        }
                    ]
                },
            )

    return MockClient


def test_rag_document_collection_and_faiss_vector_store(tmp_path: Path):
    chunks, source_hash = collect_website_documents()
    assert len(chunks) >= 15
    assert len(source_hash) == 64
    sources = {c.source.split("#")[0] for c in chunks}
    assert "website_docs.md" in sources
    assert "index.html" in sources
    assert "README.md" in sources

    index_dir = tmp_path / "rag_store"
    store = WebsiteVectorStore(index_dir=index_dir)
    manifest = store.ensure_ready()

    assert manifest["vector_db"] == "FAISS (IndexFlatIP)"
    assert manifest["dimension"] == 384
    assert manifest["chunk_count"] == len(chunks)
    assert (index_dir / "index.faiss").exists()
    assert (index_dir / "chunks.json").exists()
    assert (index_dir / "manifest.json").exists()

    # Reload from disk and verify retrieval works
    reloaded = WebsiteVectorStore(index_dir=index_dir)
    reloaded.ensure_ready()
    hits = reloaded.retrieve("Which CRUD APIs are available?", top_k=3)
    assert len(hits) == 3
    assert hits[0]["score"] > 0.45
    assert any("batteries" in h["text"].lower() for h in hits)


def test_rag_status_and_reindex_endpoints(client: TestClient):
    status_resp = client.get("/rag/status")
    assert status_resp.status_code == 200
    status_body = status_resp.json()
    assert status_body["vector_db"] == "FAISS (IndexFlatIP)"
    assert status_body["chunk_count"] >= 15

    reindex_resp = client.post("/rag/reindex")
    assert reindex_resp.status_code == 200
    assert reindex_resp.json()["reindexed"] is True


@pytest.mark.parametrize(
    "question,expected_terms",
    [
        ("What features are available on this website?", ["battery", "analytics"]),
        ("How does the Battery Health section work?", ["soh", "health"]),
        ("How can I add a new battery?", ["add battery", "post /batteries"]),
        ("Which CRUD APIs are available?", ["/batteries", "post"]),
        ("How does the battery temperature monitoring work?", ["temperature", "thermal"]),
        ("What database does this website use?", ["sqlite", "batteries"]),
        ("How does SHERU use RAG?", ["faiss", "rag"]),
        ("What is the purpose of the Battery Analytics section?", ["chart.js", "analytics"]),
        ("Who developed this website?", ["antony andrews", "andrews506"]),
    ],
)
def test_rag_retrieves_relevant_chunks_for_9_website_questions(
    client: TestClient, monkeypatch: pytest.MonkeyPatch, question: str, expected_terms: list[str]
):
    captured: dict = {}
    monkeypatch.setattr(httpx, "Client", _mock_gemini_capturing(captured))

    rag_res = retrieve_website_context(question)
    assert rag_res["in_scope"] is True
    assert len(rag_res["chunks"]) > 0
    combined_chunks = " ".join(c["text"].lower() for c in rag_res["chunks"])
    assert any(term in combined_chunks for term in expected_terms)

    resp = client.post("/chat", json={"session_id": "sess_rag_9q", "message": question})
    assert resp.status_code == 200
    body = resp.json()
    assert body["in_scope"] is True
    assert body["rag_chunks_used"] > 0
    assert len(body["rag_sources"]) > 0

    prompt_sent = captured["payload"]["contents"][-1]["parts"][0]["text"]
    assert "<retrieved_website_knowledge>" in prompt_sent
    assert "<battery_database_records>" in prompt_sent


@pytest.mark.parametrize(
    "off_topic_question",
    [
        "What is the weather in Chennai?",
        "What is the capital of France?",
        "Who won the cricket match yesterday?",
        "Give me a pasta recipe.",
    ],
)
def test_sheru_refuses_off_topic_questions_including_chennai_weather(
    client: TestClient, monkeypatch: pytest.MonkeyPatch, off_topic_question: str
):
    captured: dict = {}
    monkeypatch.setattr(httpx, "Client", _mock_gemini_capturing(captured))

    resp = client.post("/chat", json={"session_id": "sess_offtopic", "message": off_topic_question})
    assert resp.status_code == 200
    body = resp.json()
    assert body["in_scope"] is False
    assert body["rag_chunks_used"] == 0
    assert body["reply"] == REFUSAL_MESSAGE
    # Should short-circuit before calling Gemini with general knowledge
    assert "payload" not in captured
