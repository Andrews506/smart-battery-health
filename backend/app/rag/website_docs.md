# Smart Battery Health Management for Electric Vehicles — Official Website Knowledge Base

## Website Identity and Developer
- **Website Title**: Smart Battery Health Management for Electric Vehicles (VoltPulse BMS).
- **Developer**: Developed by **Antony Andrews** (GitHub username: `Andrews506`).
- **Source Repository**: `https://github.com/Andrews506/smart-battery-health`
- **Live Frontend URL**: `https://andrews506.github.io/smart-battery-health/`
- **Architecture**: Static HTML5, CSS3, Vanilla JavaScript, Chart.js, and Leaflet.js frontend connected via JavaScript `fetch()` to a Python FastAPI + SQLite backend and SHERU RAG AI assistant.

## Website Features Overview
The Smart Battery Health Management website provides:
1. **Battery Operations Center (8 Separate Clickable Buttons)**: Battery Health, Battery Temperature, Battery Voltage, Battery Current, State of Charge (SOC), Charging Status, Battery Degradation, and Battery Alerts. Clicking any button opens a detailed diagnostic popup with live metrics and a "Back to Home" button.
2. **Overview KPI Cards**: Circular State of Health (SoH) ring gauge, Battery Temperature thermal bar (`0°C–45°C+`), Pack Voltage & Power output (`V`, `A`, `kW`, cell delta in `mV`), and Charging Status indicator.
3. **State of Charge (SOC) Progress Bar & EV Powertrain Schematic**: Interactive charge level bar with a 20% low-reserve marker, configurable daily target charge limit (`50%–100%`), estimated driving range, and an Operating Mode Simulator (`DC Fast Charge`, `AC Level 2`, `Drive Discharge`, `Regen Braking`, `Standby`).
4. **Ambient Weather & Thermal Impact**: Uses the free Open-Meteo Weather & Geocoding APIs to show ambient conditions at the EV's selected location and calculate thermal impact on battery efficiency.
5. **Charging History & Sessions**: Displays recent AC/DC charging sessions loaded from `api/charging.json` and lets users log simulated sessions.
6. **Nearby EV Charging Stations Map**: Uses the OpenStreetMap Overpass API and Leaflet.js to display nearby EV chargers with radius selection (`5 km`, `10 km`, `25 km`) and GPS location support.
7. **Battery Performance Analytics (`#analytics-section`)**: Five interactive Chart.js charts (Voltage & Temperature Telemetry, State of Charge & Current Telemetry, Battery Health SoH Degradation Curve, Drive Consumption vs. Regen Recovery, and CC-CV Charging Power Curve) across `Live Stream`, `24 Hours`, and `7 Days` views.
8. **16-Module Cell Pack Matrix (`A1–D4`)**: Shows per-module voltage and temperature balance with a `Run Cell Balance` button.
9. **Battery Alerts & Notifications**: Severity filters (`All`, `Critical`, `Warning`, `System Info`), acknowledge/clear actions, and `Test Alert`.
10. **Battery Management (SQLite CRUD Section)**: Add, view, edit, search, filter, and delete persisted EV battery records stored in SQLite.
11. **SHERU AI Assistant**: Floating green/black/white EV chatbot powered by Retrieval-Augmented Generation (RAG), SQLite database grounding, and Google Gemini.

## How the Battery Health Section Works
- The **Battery Health (SoH)** card and operation button display State of Health percentage (`0–100%`) using a circular SVG progress ring and status badge (`Optimal` for >= 90%, `Moderate Wear` for 82–89.9%, `Service Due` for < 82%).
- It also calculates usable capacity in `kWh`, tracks completed charge cycles vs. maximum rated cycles, displays internal resistance (`mΩ`), estimated remaining useful life in years, and degradation rate per 100 cycles.
- The **Battery Health (SoH) Degradation** Chart.js graph compares actual capacity retention against the OEM expected warranty baseline.

## How Battery Temperature Monitoring Works
- The **Battery Temperature** KPI card and operation button monitor pack temperature in `°C` (valid SQLite range `-40°C` to `100°C`, optimal EV operating range `20–38°C`).
- A linear thermal scale marker moves dynamically from `0°C` to `45°C+`, with badges (`Normal Thermal`, `Warm Load` above `36°C`, `Thermal Warning` above `41°C`).
- It displays minimum and maximum cell temperatures across the 16 battery modules (`A1–D4`), coolant loop temperature, and active cooling status (e.g., `Active Glycol Loop`).
- High temperatures (`> 40.5°C`) automatically trigger thermal alerts in the notifications log, and SHERU flags high/freezing temperatures from stored SQLite records.

## Purpose of the Battery Analytics Section
- The **Battery Performance Analytics** section visualizes live and historical EV battery behavior using **Chart.js** so users can spot trends, degradation, and inefficiencies.
- It includes five charts:
  1. **Voltage & Temperature Telemetry**: Dual-axis line chart tracking pack voltage (`V`) and temperature (`°C`).
  2. **State of Charge (SoC) & Current Telemetry**: Dual-axis chart comparing remaining `SoC (%)` and pack current (`A`).
  3. **Battery Health (SoH) Degradation**: Tracks capacity retention across charge cycles against the OEM baseline.
  4. **Drive Consumption vs. Regen Recovery**: Bar chart comparing daily energy consumed (`kWh`) vs. kinetic energy recovered through regenerative braking.
  5. **Charging Power Curve**: Shows Constant-Current / Constant-Voltage (CC-CV) charge taper (`kW` vs. `SoC %`).

## How to Add a New Battery (CRUD UI)
1. Scroll to the **Battery Management (SQLite Database)** section (or click **Battery Management** in the left sidebar).
2. Click the **`+ Add Battery`** button to open the modal form.
3. Fill in the required fields:
   - **Battery Pack Name** (unique, 2–120 characters)
   - **Health / SoH** (`0–100 %`)
   - **Temperature** (`-40` to `100 °C`)
   - **Voltage** (`> 0` to `1500 V`)
   - **Current** (`-1500` to `1500 A`)
   - **State of Charge (SOC)** (`0–100 %`)
   - **Charging Status** (`charging`, `discharging`, `idle`, or `full`)
   - Optional **Mark as Demo Data (`is_demo`)** checkbox.
4. Click **Save Battery**. The frontend validates all fields, sends `POST /batteries` via JavaScript `fetch()`, saves the record to SQLite, and refreshes the table and SHERU's battery context automatically without reloading the page.

## CRUD & Backend REST APIs
The FastAPI backend exposes these REST endpoints:
- `GET /health` — Returns backend status, SQLite database connection status, Gemini configuration status, and RAG index status.
- `POST /batteries` (`201 Created`) — Creates a new battery record in SQLite (`409` on duplicate name, `422` on validation error).
- `GET /batteries` (`200 OK`) — Lists batteries with pagination (`limit`, `offset`), optional `search` by name, and optional `charging_status` filter.
- `GET /batteries/{id}` (`200 OK` / `404 Not Found`) — Retrieves one battery record by ID.
- `PUT /batteries/{id}` (`200 OK` / `404` / `409` / `422`) — Updates an existing battery record.
- `DELETE /batteries/{id}` (`200 OK` / `404`) — Deletes a battery record from SQLite.
- `POST /chat` (`200 OK`) — Sends `{session_id, message, battery_id?}` to SHERU (triggers RAG retrieval + SQLite query + Gemini LLM).
- `GET /chat/history/{session_id}` and `DELETE /chat/history/{session_id}` — Fetches or clears conversation history.
- `GET /rag/status` and `POST /rag/reindex` — Inspects or rebuilds the FAISS vector index when website documentation or codebase files change.

## Database Structure
- The backend uses **SQLite** via **SQLAlchemy 2.0**, configured through the `DB_PATH` or `DATABASE_URL` environment variable (default `./data/volt_pulse.db`, with WAL mode enabled).
- **`batteries` table**: `id` (PK, autoincrement), `name` (unique, not null), `health` (0–100), `temperature` (-40–100 °C), `voltage` (>0), `current` (A), `soc` (0–100), `charging_status` (`charging`, `discharging`, `idle`, `full`), `is_demo` (boolean), `created_at`, `updated_at`.
- **`chat_messages` table**: `id` (PK), `session_id`, `role` (`user` or `assistant`), `content`, `battery_id` (nullable), `created_at`.

## How SHERU Uses RAG (Retrieval-Augmented Generation)
1. **Document Collection**: `collector.py` collects website knowledge from `website_docs.md`, `README.md`, `index.html`, frontend JS modules (`js/api.js`, `js/charts.js`, `js/app.js`), and FastAPI backend files (`models.py`, `schemas.py`, `routers/batteries.py`, `routers/chat.py`).
2. **Chunking**: Documents are split into overlapping text chunks (`~550` characters with `100`-character overlap) tagged with source filename and section metadata.
3. **Embeddings**: Each chunk is converted into a 384-dimensional normalized vector using the **FastEmbed** (`BAAI/bge-small-en-v1.5`) ONNX embedding model.
4. **Vector Database**: Embeddings are stored in a persistent **FAISS** (`IndexFlatIP` cosine similarity) vector index on disk alongside chunk metadata (`index.faiss` and `chunks.json`).
5. **Retrieval & Grounded Generation**: When a user asks SHERU a question via `POST /chat`, the backend embeds the user's question, retrieves the top-k most relevant website chunks from FAISS, checks relevance, combines them with real SQLite `batteries` table records, and sends both to the **Gemini LLM** under strict website-only rules.
6. **Automatic Re-indexing**: On server startup (and whenever `POST /rag/reindex` is called), the collector hashes the source files and automatically rebuilds the FAISS index whenever documentation or project files change.
