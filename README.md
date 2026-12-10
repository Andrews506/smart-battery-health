# Smart Battery Health Management for Electric Vehicles (VoltPulse BMS + SHERU AI)

Full-stack EV Battery Management System featuring a responsive HTML/CSS/JS + Chart.js + Leaflet frontend (GitHub Pages), a **FastAPI + SQLite** CRUD backend, and **SHERU** (Smart Health and EV Resource Utility), a Gemini-powered AI battery assistant grounded in stored database telemetry.

## Project Structure

- `index.html`, `css/styles.css`, `js/` — Frontend dashboard, 8 battery operation cards + detail modal, Weather (Open-Meteo) & Charging Station Map (OpenStreetMap Overpass + Leaflet), Battery Management CRUD UI, and SHERU AI chat widget.
- `js/config.js` — Runtime `API_BASE_URL` configuration (`http://127.0.0.1:8000` locally, `PROD_API_URL` in production).
- `api/` — Static JSON telemetry endpoints (`battery-health.json`, `charging.json`, `analytics.json`).
- `backend/app/` — FastAPI application (`main.py`, `config.py`, `database.py`, `models.py`, `schemas.py`, `seed.py`, `routers/batteries.py`, `routers/chat.py`, `services/gemini_service.py`).
- `backend/tests/` — Pytest suite covering CRUD, validation, persistence, CORS, and mocked/live SHERU tests.
- `render.yaml`, `backend/Procfile`, `backend/Dockerfile` — Cloud deployment configuration for the FastAPI backend.

## Local Setup & Run

### 1. Start the FastAPI Backend
```powershell
cd backend
python -m venv venv
.\venv\Scripts\activate
pip install -r requirements.txt
copy .env.example .env
# Edit .env and set GEMINI_API_KEY=<your-key>
uvicorn app.main:app --reload --port 8000
```
- Swagger / OpenAPI docs: `http://127.0.0.1:8000/docs`
- Seed demo rows manually (runs automatically on startup when table is empty if `AUTO_SEED_DEMO=true`):
  ```powershell
  python -m app.seed
  ```

### 2. Run Backend Tests
```powershell
cd backend
.\venv\Scripts\pytest.exe -v
```
Optional live Gemini smoke test:
```powershell
$env:GEMINI_API_KEY="your-key"
$env:LIVE_GEMINI_TEST="1"
.\venv\Scripts\pytest.exe -v tests/test_gemini_live.py
```

### 3. Serve Frontend Locally
Serve the repository root via any static HTTP server (e.g., `http://localhost:8085`), and `js/config.js` will automatically connect to `http://127.0.0.1:8000`.

## API Endpoints

- `GET /health` — Server, SQLite connection, and Gemini config status.
- `POST /batteries` (`201`) — Create battery record (`409` on duplicate name, `422` on validation error).
- `GET /batteries` (`200`) — Paginated list (`limit`, `offset`, `search`, `charging_status`).
- `GET /batteries/{id}` (`200` / `404`) — Fetch single battery record.
- `PUT /batteries/{id}` (`200` / `404` / `409` / `422`) — Update battery record.
- `DELETE /batteries/{id}` (`200` / `404`) — Delete battery record.
- `POST /chat` (`200`) — Send `{session_id, message, battery_id?}` to SHERU.
- `GET /chat/history/{session_id}` (`200`) — Retrieve conversation history.
- `DELETE /chat/history/{session_id}` (`200`) — Clear session history.

## Environment Variables (`backend/.env.example`)

| Variable | Purpose |
|---|---|
| `DB_PATH` / `DATABASE_URL` | Path to SQLite file (point to persistent volume in production) |
| `AUTO_SEED_DEMO` | Seed 3 labeled `is_demo=true` records only when DB is empty |
| `ALLOWED_ORIGINS` | Comma-separated CORS origins (`https://andrews506.github.io`, localhost) |
| `GEMINI_API_KEY` | Google Gemini API key (server-side only, never exposed to frontend) |
| `GEMINI_MODEL` | Gemini model ID (default `gemini-2.5-flash`) |
| `CHAT_HISTORY_TURNS` | Recent turns sent to Gemini per session (default `8`) |
| `CHAT_RATE_LIMIT_PER_MIN` | Per-session `/chat` rate limit per minute (default `20`) |

## Deployment Architecture
- **Frontend**: GitHub Pages from `main` (`/`) at `https://andrews506.github.io/smart-battery-health/`. Update `PROD_API_URL` in `js/config.js` to your deployed backend URL.
- **Backend**: Deploy `backend/` to **Render** (via `render.yaml`), **Railway**, or **Fly.io**. Attach a persistent disk/volume and set `DB_PATH` to a file inside that mount so SQLite records survive restarts. Set `GEMINI_API_KEY`, `GEMINI_MODEL`, and `ALLOWED_ORIGINS=https://andrews506.github.io` in the host's environment dashboard.
