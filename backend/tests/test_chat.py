"""Tests for SHERU AI chat endpoint, grounded SQLite context, error handling, and history."""

import json

from fastapi.testclient import TestClient
import httpx
import pytest

from app.config import get_settings
from app.routers.chat import reset_rate_limiter


class _MockResponse:
    def __init__(self, status_code: int, json_data: dict):
        self.status_code = status_code
        self._json_data = json_data

    def json(self) -> dict:
        return self._json_data


def _mock_gemini_client(captured: dict, reply_text: str = "SHERU diagnostic reply", status_code: int = 200, override_json: dict | None = None):
    class MockClient:
        def __init__(self, *args, **kwargs):
            pass

        def __enter__(self):
            return self

        def __exit__(self, exc_type, exc, tb):
            return False

        def post(self, url, headers=None, json=None):
            captured["url"] = url
            captured["headers"] = headers or {}
            captured["payload"] = json or {}
            if override_json is not None:
                return _MockResponse(status_code, override_json)
            return _MockResponse(
                status_code,
                {
                    "candidates": [
                        {
                            "finishReason": "STOP",
                            "content": {"parts": [{"text": reply_text}]},
                        }
                    ]
                },
            )

    return MockClient


def test_sheru_grounds_context_in_real_db_rows_and_never_leaks_key(client: TestClient, monkeypatch: pytest.MonkeyPatch):
    captured: dict = {}
    monkeypatch.setattr(httpx, "Client", _mock_gemini_client(captured, "Your Real Pack 1 health is 91.2%."))

    create_resp = client.post(
        "/batteries",
        json={
            "name": "Real Pack 1",
            "health": 91.2,
            "temperature": 43.5,
            "voltage": 388.4,
            "current": -75.0,
            "soc": 18.0,
            "charging_status": "discharging",
            "is_demo": False,
        },
    )
    assert create_resp.status_code == 201

    chat_resp = client.post(
        "/chat",
        json={"session_id": "sess_grounded_1", "message": "What is my current battery health?"},
    )
    assert chat_resp.status_code == 200
    body = chat_resp.json()
    assert body["used_battery_count"] == 1
    assert body["has_demo_data"] is False
    assert "91.2%" in body["reply"]
    assert "TEST_SECRET_DO_NOT_LEAK_XYZ" not in json.dumps(body)
    assert "TEST_SECRET_DO_NOT_LEAK_XYZ" not in captured["url"]

    prompt_text = captured["payload"]["contents"][-1]["parts"][0]["text"]
    assert "Real Pack 1" in prompt_text
    assert "43.5" in prompt_text
    assert "elevated_temperature" in prompt_text or "critical" in prompt_text or "low_soc_reserve" in prompt_text
    assert "<battery_database_records>" in prompt_text
    assert "<user_query>" in prompt_text


def test_sheru_empty_db_context_and_demo_flag(client: TestClient, monkeypatch: pytest.MonkeyPatch):
    captured: dict = {}
    monkeypatch.setattr(
        httpx,
        "Client",
        _mock_gemini_client(captured, "No battery data is saved yet. Please add a battery in Battery Management."),
    )

    resp = client.post("/chat", json={"session_id": "sess_empty_1", "message": "Check my battery"})
    assert resp.status_code == 200
    assert resp.json()["used_battery_count"] == 0
    prompt_text = captured["payload"]["contents"][-1]["parts"][0]["text"]
    assert '"record_count": 0' in prompt_text

    # Now add a demo record and verify has_demo_data is True
    client.post(
        "/batteries",
        json={
            "name": "Demo Pack X",
            "health": 94.0,
            "temperature": 30.0,
            "voltage": 400.0,
            "current": 0.0,
            "soc": 70.0,
            "charging_status": "idle",
            "is_demo": True,
        },
    )
    resp2 = client.post("/chat", json={"session_id": "sess_empty_1", "message": "Check again"})
    assert resp2.status_code == 200
    assert resp2.json()["has_demo_data"] is True


def test_sheru_history_save_and_clear(client: TestClient, monkeypatch: pytest.MonkeyPatch):
    captured: dict = {}
    monkeypatch.setattr(httpx, "Client", _mock_gemini_client(captured, "First SHERU answer"))
    assert client.post("/chat", json={"session_id": "sess_hist", "message": "Hello SHERU, check my battery"}).status_code == 200

    monkeypatch.setattr(httpx, "Client", _mock_gemini_client(captured, "Second SHERU answer"))
    assert client.post("/chat", json={"session_id": "sess_hist", "message": "Give battery maintenance follow up"}).status_code == 200

    # Prior turn should be sent in contents
    assert len(captured["payload"]["contents"]) == 3

    hist_resp = client.get("/chat/history/sess_hist")
    assert hist_resp.status_code == 200
    msgs = hist_resp.json()["messages"]
    assert len(msgs) == 4
    assert msgs[0]["role"] == "user"
    assert msgs[1]["role"] == "assistant"

    del_resp = client.delete("/chat/history/sess_hist")
    assert del_resp.status_code == 200
    assert del_resp.json()["deleted_count"] == 4
    assert client.get("/chat/history/sess_hist").json()["messages"] == []


def test_sheru_error_handling_missing_key_429_timeout_safety(client: TestClient, monkeypatch: pytest.MonkeyPatch):
    # 1. Quota / 429
    captured: dict = {}
    monkeypatch.setattr(httpx, "Client", _mock_gemini_client(captured, status_code=429, override_json={"error": "quota"}))
    r429 = client.post("/chat", json={"session_id": "sess_err", "message": "What is my battery status?"})
    assert r429.status_code == 429
    assert r429.json()["code"] == "AI_QUOTA_EXCEEDED"
    assert "TEST_SECRET_DO_NOT_LEAK_XYZ" not in r429.text

    # 2. Invalid key / 403
    monkeypatch.setattr(httpx, "Client", _mock_gemini_client(captured, status_code=403, override_json={"error": "forbidden"}))
    r403 = client.post("/chat", json={"session_id": "sess_err", "message": "What is my battery status?"})
    assert r403.status_code == 502
    assert r403.json()["code"] == "AI_AUTH_FAILED"
    assert "TEST_SECRET_DO_NOT_LEAK_XYZ" not in r403.text

    # 3. Safety block
    monkeypatch.setattr(
        httpx,
        "Client",
        _mock_gemini_client(captured, status_code=200, override_json={"candidates": [{"finishReason": "SAFETY"}]}),
    )
    rsafe = client.post("/chat", json={"session_id": "sess_err", "message": "What is my battery status?"})
    assert rsafe.status_code == 422
    assert rsafe.json()["code"] == "AI_SAFETY_BLOCKED"

    # 4. Timeout
    class TimeoutClient:
        def __init__(self, *args, **kwargs):
            pass

        def __enter__(self):
            return self

        def __exit__(self, *args):
            return False

        def post(self, *args, **kwargs):
            raise httpx.ReadTimeout("timed out")

    monkeypatch.setattr(httpx, "Client", TimeoutClient)
    rto = client.post("/chat", json={"session_id": "sess_err", "message": "What is my battery status?"})
    assert rto.status_code == 504
    assert rto.json()["code"] == "AI_TIMEOUT"

    # 5. Missing GEMINI_API_KEY
    monkeypatch.setenv("GEMINI_API_KEY", "")
    get_settings.cache_clear()
    rmiss = client.post("/chat", json={"session_id": "sess_err", "message": "What is my battery status?"})
    assert rmiss.status_code == 503
    assert rmiss.json()["code"] == "AI_NOT_CONFIGURED"


def test_sheru_rate_limiting_and_length_limit(client: TestClient, monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setenv("CHAT_RATE_LIMIT_PER_MIN", "2")
    get_settings.cache_clear()
    reset_rate_limiter()

    captured: dict = {}
    monkeypatch.setattr(httpx, "Client", _mock_gemini_client(captured, "OK"))

    assert client.post("/chat", json={"session_id": "sess_rl", "message": "Battery health 1"}).status_code == 200
    assert client.post("/chat", json={"session_id": "sess_rl", "message": "Battery health 2"}).status_code == 200
    r3 = client.post("/chat", json={"session_id": "sess_rl", "message": "Battery health 3"})
    assert r3.status_code == 429
    assert r3.json()["code"] == "RATE_LIMIT_EXCEEDED"

    too_long = client.post("/chat", json={"session_id": "sess_rl2", "message": "x" * 1001})
    assert too_long.status_code == 422
