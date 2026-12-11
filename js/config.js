/**
 * Runtime API Configuration for VoltPulse Frontend
 * Uses localhost FastAPI server during local development and configured
 * production backend URL when hosted on GitHub Pages.
 */
(function () {
  var host = window.location.hostname;
  var isLocal = host === "localhost" || host === "127.0.0.1" || host === "";
  var PROD_API_URL = "https://voltpulse-ev-battery-api.onrender.com"; // Set to deployed FastAPI URL (e.g., https://voltpulse-api.onrender.com)
  var override = "";
  try {
    override = window.localStorage.getItem("voltpulse_api_base_url") || "";
  } catch (_e) {
    override = "";
  }

  window.VOLTPULSE_CONFIG = {
    IS_LOCAL: isLocal,
    PROD_API_URL: PROD_API_URL,
    API_BASE_URL: (override || (isLocal ? "http://127.0.0.1:8000" : PROD_API_URL)).replace(/\/+$/, "")
  };
})();
