# Smart Battery Health Management for Electric Vehicles (VoltPulse BMS)

A responsive EV Battery Management System (BMS) frontend dashboard built with **HTML5**, **CSS3**, **JavaScript**, and **Chart.js**.

## Project Structure

- `index.html` — Root entry page with KPI cards, EV powertrain schematic, Chart.js canvases, 16-module cell matrix, and alerts panel.
- `css/styles.css` — Responsive dark/light EV cockpit styling, glassmorphism cards, animated battery progress bar, and mobile drawer navigation.
- `api/` — Local JSON telemetry endpoints (`battery-health.json`, `charging.json`, `analytics.json`) loaded via `fetch()` with fallback support.
- `js/api.js` — JavaScript Fetch API client integrating Battery Health, Charging History, Open-Meteo Weather & Geocoding, OpenStreetMap Overpass EV Charging Stations, and Battery Analytics.
- `js/data.js` — Sample EV fleet datasets (`Apex EV-S Plaid`, `Volt GT-R Dual Motor`, `EcoCity Urban LFP`) and timeframe telemetry series.
- `js/charts.js` — Chart.js 4.4.3 visualizations (Voltage & Temperature telemetry, SoC & Current telemetry, SoH degradation curve, Drive vs. Regen energy bar chart, and CC-CV charging curve).
- `js/app.js` — Live telemetry simulation, API sync with loading/error states, Leaflet charging station map, operating mode switcher, charge target slider, cell balancing, alert filtering/acknowledgment, theme toggle, and JSON report export.
- `.nojekyll` — Ensures GitHub Pages serves static files directly from the `main` branch without Jekyll processing.

## Deploying to GitHub Pages (`main` branch)

1. Create a public GitHub repository named `smart-battery-health`.
2. Upload all files from this folder (`index.html`, `README.md`, `.nojekyll`, `api/`, `css/`, `js/`) directly to the repository root on `main`.
3. In your repository, go to **Settings → Pages**.
4. Under **Build and deployment**, select **Deploy from a branch**, choose **`main`** and **`/ (root)`**, and click **Save**.
5. Once published, your live site will be available at:
   `https://YOUR-USERNAME.github.io/smart-battery-health/`
