/**
 * VoltPulse BMS — External & Telemetry API Integration Layer (JavaScript Fetch)
 * Uses free, keyless public APIs (Open-Meteo & OpenStreetMap Overpass)
 * and local JSON telemetry endpoints with graceful offline/demo fallbacks.
 */

window.EVApi = (function () {
  const DEFAULT_TIMEOUT_MS = 9000;

  async function fetchJsonWithTimeout(url, options = {}, timeoutMs = DEFAULT_TIMEOUT_MS) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetch(url, { ...options, signal: controller.signal });
      if (!response.ok) {
        throw new Error(`HTTP ${response.status} ${response.statusText}`);
      }
      return await response.json();
    } finally {
      clearTimeout(timer);
    }
  }

  function haversineKm(lat1, lon1, lat2, lon2) {
    const toRad = (deg) => (deg * Math.PI) / 180;
    const R = 6371;
    const dLat = toRad(lat2 - lat1);
    const dLon = toRad(lon2 - lon1);
    const a =
      Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
    return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  }

  function mapWmoWeather(code) {
    const table = {
      0: { label: "Clear Sky", icon: "☀️", impact: "Optimal ambient thermal conditions" },
      1: { label: "Mainly Clear", icon: "🌤️", impact: "Optimal ambient thermal conditions" },
      2: { label: "Partly Cloudy", icon: "⛅", impact: "Minimal HVAC load on pack range" },
      3: { label: "Overcast", icon: "☁️", impact: "Stable battery thermal baseline" },
      45: { label: "Foggy", icon: "🌫️", impact: "Moderate defogger auxiliary draw" },
      48: { label: "Rime Fog", icon: "🌫️", impact: "Cool air • Regen slightly capped until warm" },
      51: { label: "Light Drizzle", icon: "🌦️", impact: "Slight rolling resistance increase" },
      53: { label: "Moderate Drizzle", icon: "🌦️", impact: "Minor wet-road efficiency loss" },
      61: { label: "Light Rain", icon: "🌧️", impact: "Wet road + wipers (+4% consumption)" },
      63: { label: "Moderate Rain", icon: "🌧️", impact: "Increased drag & defroster load" },
      65: { label: "Heavy Rain", icon: "⛈️", impact: "High drag • Expect ~8% range reduction" },
      71: { label: "Light Snow", icon: "❄️", impact: "Cold pack pre-conditioning recommended" },
      80: { label: "Rain Showers", icon: "🌦️", impact: "Moderate wet-weather efficiency dip" },
      95: { label: "Thunderstorm", icon: "⛈️", impact: "Avoid outdoor DC fast charging during lightning" }
    };
    return table[code] || { label: "Variable Conditions", icon: "🌡️", impact: "Normal BMS thermal monitoring" };
  }

  // 1. Battery Health API (Fetch local JSON endpoint with fallback)
  async function fetchBatteryHealth(vehicleId) {
    try {
      const payload = await fetchJsonWithTimeout("./api/battery-health.json", { cache: "no-store" }, 4000);
      const record = payload && payload.vehicles && payload.vehicles[vehicleId];
      if (!record) throw new Error("Vehicle health record missing");
      return { ok: true, source: "Battery Health API", data: record };
    } catch (err) {
      const fallback = (window.EV_FLEET_DATA || []).find((v) => v.id === vehicleId);
      if (!fallback) throw err;
      return {
        ok: true,
        source: "Demo Fallback",
        warning: err.message,
        data: {
          soh: fallback.soh,
          degradationRatePer100Cycles: Number((((100 - fallback.soh) / Math.max(1, fallback.cycles)) * 100).toFixed(2)),
          capacityRetentionKwh: Number(((fallback.nominalCapacityKwh * fallback.soh) / 100).toFixed(1)),
          nominalCapacityKwh: fallback.nominalCapacityKwh,
          cycles: fallback.cycles,
          maxCycles: fallback.maxCycles,
          internalResistanceMohm: fallback.internalResistanceMohm,
          remainingLifeYears: fallback.remainingLifeYears,
          cycleLabels: fallback.cycleLabels,
          degradationActual: fallback.degradationActual,
          degradationBaseline: fallback.degradationBaseline
        }
      };
    }
  }

  // 2. Charging API (Status + Charging History)
  async function fetchChargingHistory(vehicleId) {
    const fallbackHistory = {
      "ev-apex-01": [
        { sessionId: "CHG-9482", date: "2026-12-08 08:15", station: "VoltGrid SuperHub #04", type: "DC Fast (CCS2)", socRange: "22% → 80%", energyKwh: 47.6, peakKw: 152, durationMin: 26, status: "Completed" },
        { sessionId: "CHG-9441", date: "2026-12-06 21:40", station: "Home Wallbox AC", type: "AC Level 2", socRange: "38% → 80%", energyKwh: 34.4, peakKw: 11.0, durationMin: 192, status: "Completed" }
      ],
      "ev-volt-02": [
        { sessionId: "CHG-8812", date: "2026-12-07 17:20", station: "IonPeak 800V Ultra", type: "DC Ultra-Fast", socRange: "18% → 85%", energyKwh: 63.6, peakKw: 270, durationMin: 19, status: "Completed" }
      ],
      "ev-eco-03": [
        { sessionId: "CHG-7204", date: "2026-12-06 23:10", station: "City Depot Slow AC", type: "AC Level 2", socRange: "19% → 100%", energyKwh: 47.0, peakKw: 7.4, durationMin: 385, status: "LFP Calibrated" }
      ]
    };

    try {
      const payload = await fetchJsonWithTimeout("./api/charging.json", { cache: "no-store" }, 4000);
      const list = (payload && payload.history && payload.history[vehicleId]) || [];
      return { ok: true, source: "Charging API", data: list };
    } catch (err) {
      return {
        ok: true,
        source: "Demo Fallback",
        warning: err.message,
        data: fallbackHistory[vehicleId] || []
      };
    }
  }

  // 3. Battery Analytics API (SOC & Current Series)
  async function fetchAnalyticsSeries(vehicleId) {
    const fallbackSeries = {
      "ev-apex-01": { labels: ["-25m", "-20m", "-15m", "-10m", "-5m", "Now"], soc: [56, 61, 65, 69, 73, 76], current: [152.0, 150.5, 149.2, 148.8, 148.2, 148.0] },
      "ev-volt-02": { labels: ["-25m", "-20m", "-15m", "-10m", "-5m", "Now"], soc: [66, 64, 63, 61, 59, 58], current: [-58.0, -72.5, -44.0, -81.2, -62.0, -64.5] },
      "ev-eco-03": { labels: ["-25m", "-20m", "-15m", "-10m", "-5m", "Now"], soc: [26, 25, 25, 24, 24, 24], current: [-2.1, -1.9, -1.8, -1.8, -1.8, -1.8] }
    };

    try {
      const payload = await fetchJsonWithTimeout("./api/analytics.json", { cache: "no-store" }, 4000);
      const series = payload && payload.socCurrentSeries && payload.socCurrentSeries[vehicleId];
      if (!series) throw new Error("Analytics series missing");
      return { ok: true, source: "Analytics API", data: series };
    } catch (err) {
      return {
        ok: true,
        source: "Demo Fallback",
        warning: err.message,
        data: fallbackSeries[vehicleId] || fallbackSeries["ev-apex-01"]
      };
    }
  }

  // 4. Weather API (Free, keyless Open-Meteo API)
  async function fetchWeather(lat, lon) {
    const url = `https://api.open-meteo.com/v1/forecast?latitude=${encodeURIComponent(lat)}&longitude=${encodeURIComponent(lon)}&current=temperature_2m,relative_humidity_2m,apparent_temperature,weather_code,wind_speed_10m&timezone=auto`;
    const data = await fetchJsonWithTimeout(url, {}, 8000);
    if (!data || !data.current) {
      throw new Error("Weather payload missing current conditions");
    }
    const cur = data.current;
    const mapped = mapWmoWeather(cur.weather_code);
    let thermalAdvice = mapped.impact;
    if (cur.temperature_2m > 35) {
      thermalAdvice = "High ambient heat — active battery liquid cooling recommended";
    } else if (cur.temperature_2m < 8) {
      thermalAdvice = "Cold ambient air — pre-condition pack before DC fast charging";
    }

    return {
      source: "Open-Meteo Live API",
      temperatureC: cur.temperature_2m,
      apparentC: cur.apparent_temperature,
      humidityPct: cur.relative_humidity_2m,
      windKmh: cur.wind_speed_10m,
      condition: mapped.label,
      icon: mapped.icon,
      thermalAdvice,
      updatedAt: cur.time
    };
  }

  // Free Open-Meteo Geocoding API (keyless)
  async function geocodeCity(query) {
    const url = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(query)}&count=1&language=en&format=json`;
    const data = await fetchJsonWithTimeout(url, {}, 7000);
    if (!data || !data.results || data.results.length === 0) {
      throw new Error(`No location found for "${query}"`);
    }
    const r = data.results[0];
    return {
      lat: r.latitude,
      lon: r.longitude,
      label: [r.name, r.admin1, r.country_code].filter(Boolean).join(", ")
    };
  }

  // 5. Charging Station API (Free, keyless OpenStreetMap Overpass API)
  function buildDemoStations(lat, lon, cityLabel) {
    const offsets = [
      { dLat: 0.011, dLon: 0.009, name: "VoltGrid SuperHub", operator: "VoltGrid Energy", power: "150 kW DC • CCS2", sockets: 6, status: "Available" },
      { dLat: -0.008, dLon: 0.015, name: "MetroCharge Fast Plaza", operator: "Metro EV", power: "120 kW DC • CCS2 / CHAdeMO", sockets: 4, status: "Available" },
      { dLat: 0.018, dLon: -0.012, name: "GreenMall AC Destination", operator: "ChargePoint", power: "22 kW AC • Type 2", sockets: 8, status: "2 Bays Free" },
      { dLat: -0.016, dLon: -0.014, name: "IonPeak Hypercharger", operator: "IonPeak", power: "250 kW 800V Ultra", sockets: 4, status: "Busy (1 Free)" }
    ];
    return offsets.map((o, idx) => {
      const sLat = Number((lat + o.dLat).toFixed(5));
      const sLon = Number((lon + o.dLon).toFixed(5));
      return {
        id: `demo-st-${idx}`,
        name: `${o.name} (${cityLabel.split(",")[0]})`,
        operator: o.operator,
        power: o.power,
        sockets: o.sockets,
        status: o.status,
        lat: sLat,
        lon: sLon,
        distanceKm: Number(haversineKm(lat, lon, sLat, sLon).toFixed(2))
      };
    });
  }

  async function fetchNearbyChargingStations(lat, lon, radiusKm = 10, cityLabel = "Selected Area") {
    const radiusMeters = Math.round(radiusKm * 1000);
    const overpassQuery = `[out:json][timeout:10];(node["amenity"="charging_station"](around:${radiusMeters},${lat},${lon});way["amenity"="charging_station"](around:${radiusMeters},${lat},${lon}););out center 25;`;
    const url = "https://overpass-api.de/api/interpreter";

    try {
      const data = await fetchJsonWithTimeout(
        url,
        {
          method: "POST",
          headers: { "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8" },
          body: `data=${encodeURIComponent(overpassQuery)}`
        },
        10000
      );

      const elements = (data && data.elements) || [];
      if (elements.length === 0) {
        return {
          source: "Demo Fallback (0 OSM stations in radius)",
          stations: buildDemoStations(lat, lon, cityLabel),
          isDemoFallback: true
        };
      }

      const stations = elements
        .map((el) => {
          const sLat = el.lat || (el.center && el.center.lat);
          const sLon = el.lon || (el.center && el.center.lon);
          if (typeof sLat !== "number" || typeof sLon !== "number") return null;
          const tags = el.tags || {};
          const sockets = tags.capacity || tags["socket:type2:output"] || tags["socket:ccs:output"] || "2";
          const power =
            tags["socket:ccs:output"] ||
            tags["socket:type2:output"] ||
            tags.maxpower ||
            (tags.motorcar === "yes" ? "Fast / Type-2" : "AC / DC Charger");

          return {
            id: `osm-${el.id}`,
            name: tags.name || tags.operator || `EV Charging Station #${el.id.toString().slice(-4)}`,
            operator: tags.operator || tags.network || "Public EV Network",
            power: String(power),
            sockets: String(sockets),
            status: tags.access === "private" ? "Restricted" : "Open / Public",
            lat: sLat,
            lon: sLon,
            distanceKm: Number(haversineKm(lat, lon, sLat, sLon).toFixed(2))
          };
        })
        .filter(Boolean)
        .sort((a, b) => a.distanceKm - b.distanceKm)
        .slice(0, 15);

      return {
        source: "OpenStreetMap Overpass API",
        stations,
        isDemoFallback: false
      };
    } catch (err) {
      return {
        source: "Demo Fallback (API offline/throttled)",
        error: err.message,
        stations: buildDemoStations(lat, lon, cityLabel),
        isDemoFallback: true
      };
    }
  }

  function getApiBaseUrl() {
    var cfg = window.VOLTPULSE_CONFIG || {};
    return (cfg.API_BASE_URL || "").replace(/\/+$/, "");
  }

  async function apiRequest(path, options = {}, timeoutMs = 12000) {
    const baseUrl = getApiBaseUrl();
    if (!baseUrl) {
      const err = new Error("Backend API URL is not configured for production yet.");
      err.code = "BACKEND_NOT_CONFIGURED";
      err.status = 0;
      throw err;
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetch(`${baseUrl}${path}`, {
        ...options,
        headers: {
          "Content-Type": "application/json",
          ...(options.headers || {})
        },
        signal: controller.signal
      });
      const text = await response.text();
      let payload = null;
      if (text) {
        try {
          payload = JSON.parse(text);
        } catch (_e) {
          payload = { detail: text, code: `HTTP_${response.status}` };
        }
      }
      if (!response.ok) {
        const msg = (payload && payload.detail) || `Request failed (${response.status})`;
        const err = new Error(msg);
        err.status = response.status;
        err.code = (payload && payload.code) || `HTTP_${response.status}`;
        throw err;
      }
      return payload;
    } catch (err) {
      if (err.name === "AbortError") {
        const timeoutErr = new Error("Request timed out while contacting the backend server.");
        timeoutErr.code = "TIMEOUT";
        timeoutErr.status = 504;
        throw timeoutErr;
      }
      if (!err.code) {
        err.code = "NETWORK_ERROR";
        err.status = 0;
      }
      throw err;
    } finally {
      clearTimeout(timer);
    }
  }

  function checkBackendHealth() {
    return apiRequest("/health", { method: "GET" }, 6000);
  }

  function listBatteries({ limit = 50, offset = 0, search = "", charging_status = "" } = {}) {
    const params = new URLSearchParams();
    params.set("limit", String(limit));
    params.set("offset", String(offset));
    if (search && search.trim()) params.set("search", search.trim());
    if (charging_status) params.set("charging_status", charging_status);
    return apiRequest(`/batteries?${params.toString()}`, { method: "GET" });
  }

  function getBattery(id) {
    return apiRequest(`/batteries/${encodeURIComponent(id)}`, { method: "GET" });
  }

  function createBattery(data) {
    return apiRequest("/batteries", { method: "POST", body: JSON.stringify(data) });
  }

  function updateBattery(id, data) {
    return apiRequest(`/batteries/${encodeURIComponent(id)}`, { method: "PUT", body: JSON.stringify(data) });
  }

  function deleteBattery(id) {
    return apiRequest(`/batteries/${encodeURIComponent(id)}`, { method: "DELETE" });
  }

  function sendChatToSheru({ session_id, message, battery_id = null }) {
    const body = { session_id, message };
    if (battery_id !== null && battery_id !== "" && battery_id !== undefined) {
      body.battery_id = Number(battery_id);
    }
    return apiRequest("/chat", { method: "POST", body: JSON.stringify(body) }, 25000);
  }

  function getSheruHistory(sessionId) {
    return apiRequest(`/chat/history/${encodeURIComponent(sessionId)}`, { method: "GET" });
  }

  function clearSheruHistory(sessionId) {
    return apiRequest(`/chat/history/${encodeURIComponent(sessionId)}`, { method: "DELETE" });
  }

  return {
    fetchBatteryHealth,
    fetchChargingHistory,
    fetchAnalyticsSeries,
    fetchWeather,
    geocodeCity,
    fetchNearbyChargingStations,
    buildDemoStations,
    getApiBaseUrl,
    checkBackendHealth,
    listBatteries,
    getBattery,
    createBattery,
    updateBattery,
    deleteBattery,
    sendChatToSheru,
    getSheruHistory,
    clearSheruHistory
  };
})();
