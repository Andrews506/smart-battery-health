"""Optional live Gemini smoke test (runs only when LIVE_GEMINI_TEST=1 and GEMINI_API_KEY is set)."""

import os

from fastapi.testclient import TestClient
import pytest

from app.config import get_settings


@pytest.mark.skipif(
    not (os.getenv("GEMINI_API_KEY") and os.getenv("LIVE_GEMINI_TEST") == "1"),
    reason="Set GEMINI_API_KEY and LIVE_GEMINI_TEST=1 to run live Gemini smoke test.",
)
def test_live_gemini_smoke(client: TestClient, monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setenv("GEMINI_API_KEY", os.environ["GEMINI_API_KEY"])
    get_settings.cache_clear()

    client.post(
        "/batteries",
        json={
            "name": "Live Smoke EV Pack",
            "health": 93.0,
            "temperature": 32.0,
            "voltage": 395.0,
            "current": 25.0,
            "soc": 68.0,
            "charging_status": "charging",
            "is_demo": True,
        },
    )
    resp = client.post(
        "/chat",
        json={"session_id": "live_smoke_1", "message": "Summarize my battery health in 2 short sentences."},
    )
    assert resp.status_code == 200
    assert len(resp.json()["reply"]) > 10
