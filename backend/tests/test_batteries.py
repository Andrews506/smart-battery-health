"""Tests for Battery CRUD endpoints, validation, SQLite persistence, seeding, and CORS."""

from pathlib import Path

from fastapi.testclient import TestClient
import pytest

from app.config import get_settings
from app.database import SessionLocal, configure_database, init_db
from app.main import create_app
from app.seed import seed_if_empty


VALID_PAYLOAD = {
    "name": "Model Y Long Range Pack",
    "health": 95.5,
    "temperature": 29.4,
    "voltage": 392.0,
    "current": 45.2,
    "soc": 78.0,
    "charging_status": "charging",
    "is_demo": False,
}


def test_health_endpoint(client: TestClient):
    resp = client.get("/health")
    assert resp.status_code == 200
    body = resp.json()
    assert body["status"] == "ok"
    assert body["database"] == "connected"
    assert body["gemini_configured"] is True


def test_create_get_list_update_delete_battery(client: TestClient):
    # Create (201)
    create_resp = client.post("/batteries", json=VALID_PAYLOAD)
    assert create_resp.status_code == 201
    created = create_resp.json()
    bat_id = created["id"]
    assert created["name"] == VALID_PAYLOAD["name"]
    assert created["health"] == 95.5
    assert "created_at" in created and "updated_at" in created

    # Get one (200)
    get_resp = client.get(f"/batteries/{bat_id}")
    assert get_resp.status_code == 200
    assert get_resp.json()["name"] == VALID_PAYLOAD["name"]

    # Create second battery for pagination/filter tests
    second = {**VALID_PAYLOAD, "name": "Urban Commuter LFP", "charging_status": "idle", "soc": 32.0}
    assert client.post("/batteries", json=second).status_code == 201

    # List with pagination & search/filter
    list_resp = client.get("/batteries?limit=1&offset=0")
    assert list_resp.status_code == 200
    assert list_resp.json()["total"] == 2
    assert len(list_resp.json()["items"]) == 1

    search_resp = client.get("/batteries?search=Urban")
    assert search_resp.status_code == 200
    assert search_resp.json()["total"] == 1
    assert search_resp.json()["items"][0]["name"] == "Urban Commuter LFP"

    filter_resp = client.get("/batteries?charging_status=charging")
    assert filter_resp.status_code == 200
    assert filter_resp.json()["total"] == 1

    # Update (200)
    updated_payload = {**VALID_PAYLOAD, "health": 94.1, "soc": 85.0, "charging_status": "idle"}
    put_resp = client.put(f"/batteries/{bat_id}", json=updated_payload)
    assert put_resp.status_code == 200
    assert put_resp.json()["health"] == 94.1
    assert put_resp.json()["soc"] == 85.0

    # Delete (200)
    del_resp = client.delete(f"/batteries/{bat_id}")
    assert del_resp.status_code == 200
    assert del_resp.json()["deleted"] is True

    # Confirm deleted -> 404
    missing_resp = client.get(f"/batteries/{bat_id}")
    assert missing_resp.status_code == 404
    assert missing_resp.json()["code"] == "BATTERY_NOT_FOUND"


def test_duplicate_name_returns_409(client: TestClient):
    assert client.post("/batteries", json=VALID_PAYLOAD).status_code == 201
    dup = client.post("/batteries", json=VALID_PAYLOAD)
    assert dup.status_code == 409
    assert dup.json()["code"] == "DUPLICATE_BATTERY_NAME"

    # Case-insensitive duplicate on update
    second = {**VALID_PAYLOAD, "name": "Second Pack"}
    r2 = client.post("/batteries", json=second)
    assert r2.status_code == 201
    r2_id = r2.json()["id"]
    conflict_put = client.put(f"/batteries/{r2_id}", json={**second, "name": VALID_PAYLOAD["name"].lower()})
    assert conflict_put.status_code == 409


def test_not_found_cases_return_404(client: TestClient):
    assert client.get("/batteries/9999").status_code == 404
    assert client.put("/batteries/9999", json=VALID_PAYLOAD).status_code == 404
    assert client.delete("/batteries/9999").status_code == 404


@pytest.mark.parametrize(
    "bad_patch",
    [
        {"health": 105.0},
        {"health": -1.0},
        {"temperature": -55.0},
        {"temperature": 120.0},
        {"voltage": 0.0},
        {"voltage": -10.0},
        {"soc": 101.0},
        {"charging_status": "turbo_boost"},
        {"name": " "},
    ],
)
def test_invalid_inputs_return_422_with_consistent_error_shape(client: TestClient, bad_patch: dict):
    bad = {**VALID_PAYLOAD, **bad_patch}
    resp = client.post("/batteries", json=bad)
    assert resp.status_code == 422
    body = resp.json()
    assert "detail" in body and body["code"] == "VALIDATION_ERROR"


def test_persistence_across_db_reconnect(temp_db_path: Path, monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setenv("DATABASE_URL", f"sqlite:///{temp_db_path.as_posix()}")
    monkeypatch.setenv("AUTO_SEED_DEMO", "false")
    monkeypatch.setenv("ALLOWED_ORIGINS", "https://andrews506.github.io")
    get_settings.cache_clear()
    configure_database(f"sqlite:///{temp_db_path.as_posix()}")
    init_db()

    app1 = create_app()
    with TestClient(app1) as c1:
        r = c1.post("/batteries", json=VALID_PAYLOAD)
        assert r.status_code == 201
        created_id = r.json()["id"]

    # Simulate fresh process / engine reconnect
    get_settings.cache_clear()
    configure_database(f"sqlite:///{temp_db_path.as_posix()}")
    app2 = create_app()
    with TestClient(app2) as c2:
        r2 = c2.get(f"/batteries/{created_id}")
        assert r2.status_code == 200
        assert r2.json()["name"] == VALID_PAYLOAD["name"]


def test_seed_only_inserts_when_empty(temp_db_path: Path, monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setenv("DATABASE_URL", f"sqlite:///{temp_db_path.as_posix()}")
    get_settings.cache_clear()
    configure_database(f"sqlite:///{temp_db_path.as_posix()}")
    init_db()

    with SessionLocal() as db:
        first_count = seed_if_empty(db)
        assert first_count == 3
        second_count = seed_if_empty(db)
        assert second_count == 0


def test_cors_headers_allow_github_pages_and_block_untrusted(client: TestClient):
    allowed = client.options(
        "/batteries",
        headers={
            "Origin": "https://andrews506.github.io",
            "Access-Control-Request-Method": "POST",
        },
    )
    assert allowed.status_code == 200
    assert allowed.headers.get("access-control-allow-origin") == "https://andrews506.github.io"

    disallowed = client.options(
        "/batteries",
        headers={
            "Origin": "https://evil-site.example",
            "Access-Control-Request-Method": "POST",
        },
    )
    assert "access-control-allow-origin" not in disallowed.headers
