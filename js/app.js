/**
 * VoltPulse BMS — Interactive Dashboard Controller
 */

(function () {
  const vehicles = JSON.parse(JSON.stringify(window.EV_FLEET_DATA));
  let activeVehicleId = vehicles[0].id;
  let activeTimeframe = "live";
  let activeAlertFilter = "all";
  let isLive = true;
  let simTimer = null;
  let cellModules = [];
  let liveBuffers = {};
  let socCurrentCache = {};
  let chargingHistoryCache = {};
  let locationState = {
    lat: 37.7749,
    lon: -122.4194,
    label: "San Francisco, CA"
  };
  let leafletMap = null;
  let stationLayerGroup = null;
  let userLocationMarker = null;
  let stationMarkersById = {};
  let activeOperationModalKey = null;

  // Initialize live telemetry buffers for each vehicle
  vehicles.forEach((v) => {
    const now = new Date();
    const labels = [];
    const voltages = [];
    const temps = [];
    for (let i = 5; i >= 0; i--) {
      const t = new Date(now.getTime() - i * 2500);
      labels.push(formatClock(t));
      voltages.push(Number((v.voltage - i * 0.15).toFixed(1)));
      temps.push(Number((v.temperature - i * 0.06).toFixed(1)));
    }
    liveBuffers[v.id] = { labels, voltages, temps };
  });

  // DOM Elements
  const sidebar = document.getElementById("sidebar");
  const sidebarBackdrop = document.getElementById("sidebarBackdrop");
  const openSidebarBtn = document.getElementById("openSidebarBtn");
  const closeSidebarBtn = document.getElementById("closeSidebarBtn");
  const vehicleListEl = document.getElementById("vehicleList");
  const mobileVehicleSelect = document.getElementById("mobileVehicleSelect");
  const themeToggleBtn = document.getElementById("themeToggleBtn");
  const themeIconSun = document.getElementById("themeIconSun");
  const themeIconMoon = document.getElementById("themeIconMoon");
  const toggleSimBtn = document.getElementById("toggleSimBtn");
  const simBtnDot = document.getElementById("simBtnDot");
  const simBtnLabel = document.getElementById("simBtnLabel");
  const livePulseDot = document.getElementById("livePulseDot");
  const liveStatusText = document.getElementById("liveStatusText");
  const lastSyncTime = document.getElementById("lastSyncTime");
  const exportReportBtn = document.getElementById("exportReportBtn");
  const chargeLimitSlider = document.getElementById("chargeLimitSlider");
  const balanceCellsBtn = document.getElementById("balanceCellsBtn");
  const simulateAlertBtn = document.getElementById("simulateAlertBtn");
  const clearAlertsBtn = document.getElementById("clearAlertsBtn");

  function getActiveVehicle() {
    return vehicles.find((v) => v.id === activeVehicleId) || vehicles[0];
  }

  function formatClock(date) {
    return date.toTimeString().slice(0, 8);
  }

  function showToast(message) {
    const toast = document.getElementById("toastNotification");
    if (!toast) return;
    toast.textContent = message;
    toast.classList.add("show");
    clearTimeout(toast._hideTimer);
    toast._hideTimer = setTimeout(() => toast.classList.remove("show"), 3000);
  }

  // Generate 16 cell modules derived from active vehicle state
  function buildCellModules(vehicle) {
    const cellCount = vehicle.architecture.includes("800V") ? 192 : 96;
    const baseCellV = vehicle.voltage / cellCount;
    cellModules = Array.from({ length: 16 }, (_, idx) => {
      const bay = String.fromCharCode(65 + Math.floor(idx / 4));
      const num = (idx % 4) + 1;
      const vOffset = ((idx * 7) % 13 - 6) * 0.0012;
      const tOffset = ((idx * 5) % 9 - 4) * 0.45;
      return {
        id: `${bay}${num}`,
        voltage: Number((baseCellV + vOffset).toFixed(3)),
        temp: Number((vehicle.temperature + tOffset).toFixed(1))
      };
    });
  }

  function renderVehicleSelectors() {
    vehicleListEl.innerHTML = vehicles
      .map((v) => {
        const isActive = v.id === activeVehicleId;
        return `
          <button type="button" class="vehicle-option ${isActive ? "active" : ""}" data-vehicle-id="${v.id}" role="option" aria-selected="${isActive}">
            <div class="vehicle-opt-top">
              <span>${v.shortName}</span>
              <span class="mono-num text-cyan">${Math.round(v.soc)}%</span>
            </div>
            <div class="vehicle-opt-sub">
              <span>${v.packLabel}</span>
              <span class="mono-num">SoH ${v.soh.toFixed(1)}%</span>
            </div>
          </button>
        `;
      })
      .join("");

    mobileVehicleSelect.innerHTML = vehicles
      .map(
        (v) => `<option value="${v.id}" ${v.id === activeVehicleId ? "selected" : ""}>${v.shortName} (${Math.round(v.soc)}%)</option>`
      )
      .join("");
  }

  function renderDashboard() {
    const v = getActiveVehicle();
    document.getElementById("activeVehicleTitle").textContent = `${v.name} • ${v.packLabel}`;

    // 1. Battery Health (SoH)
    const circumference = 2 * Math.PI * 50; // 314.16
    const offset = circumference * (1 - v.soh / 100);
    const sohRing = document.getElementById("sohRingProgress");
    sohRing.style.strokeDasharray = circumference.toFixed(2);
    sohRing.style.strokeDashoffset = offset.toFixed(2);
    sohRing.style.stroke = v.soh >= 90 ? "var(--accent-emerald)" : v.soh >= 82 ? "var(--accent-amber)" : "var(--accent-red)";

    document.getElementById("sohValue").textContent = `${v.soh.toFixed(1)}%`;
    const sohBadge = document.getElementById("sohBadge");
    if (v.soh >= 90) {
      sohBadge.className = "status-pill status-optimal";
      sohBadge.textContent = "Optimal";
    } else if (v.soh >= 82) {
      sohBadge.className = "status-pill status-warning";
      sohBadge.textContent = "Moderate Wear";
    } else {
      sohBadge.className = "status-pill status-critical";
      sohBadge.textContent = "Service Due";
    }

    const usableKwh = (v.nominalCapacityKwh * v.soh) / 100;
    document.getElementById("usableCapacity").textContent = `${usableKwh.toFixed(1)} / ${v.nominalCapacityKwh.toFixed(1)} kWh`;
    document.getElementById("cycleCount").textContent = `${v.cycles.toLocaleString()} / ${v.maxCycles.toLocaleString()}`;
    document.getElementById("internalResistance").textContent = `${v.internalResistanceMohm.toFixed(1)} mΩ`;
    document.getElementById("remainingLife").textContent = `${v.remainingLifeYears.toFixed(1)} Years`;
    const degRate = v.degradationRatePer100Cycles || Number((((100 - v.soh) / Math.max(1, v.cycles)) * 100).toFixed(2));
    const degRateEl = document.getElementById("degradationRate");
    if (degRateEl) degRateEl.textContent = `${degRate.toFixed(2)}% / 100 cyc`;

    // 2. Temperature
    document.getElementById("tempValue").textContent = `${v.temperature.toFixed(1)} °C`;
    const tempBadge = document.getElementById("tempBadge");
    if (v.temperature > 41) {
      tempBadge.className = "status-pill status-critical";
      tempBadge.textContent = "Thermal Warning";
    } else if (v.temperature > 36) {
      tempBadge.className = "status-pill status-warning";
      tempBadge.textContent = "Warm Load";
    } else {
      tempBadge.className = "status-pill status-optimal";
      tempBadge.textContent = "Normal Thermal";
    }
    const markerPct = Math.max(4, Math.min(96, (v.temperature / 50) * 100));
    document.getElementById("thermalMarker").style.left = `${markerPct.toFixed(0)}%`;

    const temps = cellModules.map((m) => m.temp);
    const minT = Math.min(...temps);
    const maxT = Math.max(...temps);
    document.getElementById("tempMinMax").textContent = `${minT.toFixed(1)}°C / ${maxT.toFixed(1)}°C`;
    document.getElementById("coolingStatus").textContent = v.coolingSystem;

    // 3. Voltage & Output
    document.getElementById("voltageBadge").textContent = v.architecture.split("•")[0].trim();
    document.getElementById("voltageValue").textContent = `${v.voltage.toFixed(1)} V`;
    const avgCell = cellModules.reduce((acc, m) => acc + m.voltage, 0) / cellModules.length;
    document.getElementById("voltageSubtext").innerHTML = `${v.architecture.split("•")[1].trim()} • Cell Avg <span class="mono-num">${avgCell.toFixed(2)} V</span>`;

    const powerKw = (v.voltage * Math.abs(v.current)) / 1000;
    const sign = v.current >= 0 ? "+" : "-";
    document.getElementById("currentValue").textContent = `${sign}${Math.abs(v.current).toFixed(1)} A`;
    document.getElementById("powerValue").textContent = `${powerKw.toFixed(1)} kW`;

    const volts = cellModules.map((m) => m.voltage);
    const deltaMv = Math.round((Math.max(...volts) - Math.min(...volts)) * 1000);
    document.getElementById("cellDelta").textContent = `${deltaMv} mV`;

    // 4. Charging Status
    const chargingBadge = document.getElementById("chargingBadge");
    const chargingTitle = document.getElementById("chargingStateTitle");
    const chargingEta = document.getElementById("chargingTimeEta");
    const flowTag = document.getElementById("flowDirectionTag");
    const energyFlowPath = document.getElementById("energyFlowPath");
    const motorFlowPath = document.getElementById("motorFlowPath");
    const progressBar = document.getElementById("batteryProgressBar");

    let etaText = "Standby";
    if (v.mode === "fast_charge" || v.mode === "ac_charge") {
      const remainingKwh = Math.max(0, ((v.chargeLimit - v.soc) / 100) * usableKwh);
      const mins = powerKw > 0.5 ? Math.round((remainingKwh / powerKw) * 60) : 0;
      etaText = v.soc >= v.chargeLimit ? `Target ${v.chargeLimit}% Reached` : `Est. ${mins} min to ${v.chargeLimit}%`;

      chargingBadge.className = "status-pill status-charging";
      chargingBadge.textContent = v.mode === "fast_charge" ? "DC Fast Charging" : "AC Level 2 Charging";
      chargingTitle.textContent = "Charging Active";
      chargingEta.textContent = etaText;
      flowTag.className = "status-pill status-charging";
      flowTag.textContent = "Grid → Pack";
      progressBar.classList.add("charging-anim");
      energyFlowPath.setAttribute("opacity", "1");
      motorFlowPath.setAttribute("opacity", "0.2");
    } else if (v.mode === "driving") {
      const rangeKm = Math.round((v.soc / 100) * v.maxRangeKm * (v.soh / 100));
      etaText = `~${rangeKm} km remaining`;
      chargingBadge.className = "status-pill status-warning";
      chargingBadge.textContent = "Discharging (Drive)";
      chargingTitle.textContent = "Power Delivery";
      chargingEta.textContent = `Active Load • ${powerKw.toFixed(1)} kW draw`;
      flowTag.className = "status-pill status-warning";
      flowTag.textContent = "Pack → Dual Motor";
      progressBar.classList.remove("charging-anim");
      energyFlowPath.setAttribute("opacity", "0.2");
      motorFlowPath.setAttribute("opacity", "1");
    } else if (v.mode === "regen") {
      etaText = "Recovering kinetic energy";
      chargingBadge.className = "status-pill status-optimal";
      chargingBadge.textContent = "Regen Braking";
      chargingTitle.textContent = "Energy Recovery";
      chargingEta.textContent = `+${powerKw.toFixed(1)} kW back to pack`;
      flowTag.className = "status-pill status-optimal";
      flowTag.textContent = "Motor → Pack";
      progressBar.classList.add("charging-anim");
      energyFlowPath.setAttribute("opacity", "0.2");
      motorFlowPath.setAttribute("opacity", "1");
    } else {
      etaText = "Idle / Connected";
      chargingBadge.className = "status-pill status-info";
      chargingBadge.textContent = "Idle / Standby";
      chargingTitle.textContent = "Standby Mode";
      chargingEta.textContent = "BMS monitoring sleep-wake state";
      flowTag.className = "status-pill status-info";
      flowTag.textContent = "Balanced Standby";
      progressBar.classList.remove("charging-anim");
      energyFlowPath.setAttribute("opacity", "0.2");
      motorFlowPath.setAttribute("opacity", "0.2");
    }

    document.getElementById("chargeRateValue").textContent = `${powerKw.toFixed(1)} kW`;
    document.getElementById("connectorType").textContent = v.connector;
    document.getElementById("energyAdded").textContent = `+${v.energyAddedKwh.toFixed(1)} kWh`;
    document.getElementById("chargeEfficiency").textContent = `${v.chargeEfficiency.toFixed(1)}%`;

    // 5. Battery Level Progress Bar
    const socRounded = Math.round(v.soc);
    const currentKwh = (usableKwh * v.soc) / 100;
    const estRange = Math.round((v.soc / 100) * v.maxRangeKm * (v.soh / 100));

    document.getElementById("socPercentText").textContent = `${socRounded}%`;
    document.getElementById("socKwhText").textContent = `${currentKwh.toFixed(1)} kWh`;
    progressBar.style.width = `${socRounded}%`;
    progressBar.setAttribute("aria-valuenow", String(socRounded));
    progressBar.classList.remove("level-low", "level-mid");
    if (socRounded <= 20) progressBar.classList.add("level-low");
    else if (socRounded <= 45) progressBar.classList.add("level-mid");

    // Update SVG battery pack fill width (max width 140)
    const svgFill = document.getElementById("svgBatteryFill");
    if (svgFill) {
      svgFill.setAttribute("width", String(Math.max(8, Math.round((v.soc / 100) * 140))));
    }

    document.getElementById("targetLimitMarker").style.left = `${v.chargeLimit}%`;
    document.getElementById("targetLimitLabel").textContent = `${v.chargeLimit}% Limit`;
    chargeLimitSlider.value = v.chargeLimit;
    document.getElementById("chargeLimitDisplay").textContent = `${v.chargeLimit}%`;

    document.getElementById("estRange").textContent = `${estRange} km`;
    document.getElementById("etaDetail").textContent = etaText;
    document.getElementById("regenStatus").textContent = v.soc > 92 ? "Limited (High SoC)" : "100% Available";
    document.getElementById("chargeStress").textContent = v.temperature > 38 ? "Elevated Thermal Load" : "Low Thermal Stress";

    document.getElementById("isolationVal").textContent = `${v.isolationMohm} MΩ`;
    document.getElementById("coolantVal").textContent = `${v.coolantTemp.toFixed(1)} °C`;
    document.getElementById("contactorVal").textContent = v.mode === "standby" ? "Pre-Charge Ready" : "Closed";

    // Sync active mode button
    document.querySelectorAll(".mode-btn").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.mode === v.mode);
    });

    renderCellMatrix(deltaMv);
    renderAlerts();
    renderVehicleSelectors();
    renderOperationButtons(v, deltaMv, minT, maxT, powerKw, estRange, degRate);
    if (activeOperationModalKey) {
      renderOperationModalContent(activeOperationModalKey);
    }
  }

  function renderOperationButtons(v, deltaMv, minT, maxT, powerKw, estRange, degRate) {
    // 1. Battery Health
    const healthCond = v.soh >= 90 ? "Condition: Optimal" : v.soh >= 82 ? "Condition: Good" : "Condition: Service Due";
    document.getElementById("opValHealth").textContent = `${v.soh.toFixed(1)}%`;
    document.getElementById("opSubHealth").textContent = healthCond;

    // 2. Battery Temperature
    const tempCond = v.temperature > 41 ? "Thermal Alert" : v.temperature > 36 ? "Warm Load" : "Normal Thermal";
    document.getElementById("opValTemp").textContent = `${v.temperature.toFixed(1)} °C`;
    document.getElementById("opSubTemp").textContent = `${tempCond} • ${minT.toFixed(1)}–${maxT.toFixed(1)}°C`;

    // 3. Battery Voltage
    document.getElementById("opValVoltage").textContent = `${v.voltage.toFixed(1)} V`;
    document.getElementById("opSubVoltage").textContent = `${v.architecture.split("•")[0].trim()} • Δ ${deltaMv} mV`;

    // 4. Battery Current
    const curSign = v.current >= 0 ? "+" : "-";
    const curDir = v.current > 2 ? "Charge Inflow" : v.current < -5 ? "Drive Discharge" : "Idle Standby";
    document.getElementById("opValCurrent").textContent = `${curSign}${Math.abs(v.current).toFixed(1)} A`;
    document.getElementById("opSubCurrent").textContent = `${curDir} • ${powerKw.toFixed(1)} kW`;

    // 5. State of Charge (SOC)
    document.getElementById("opValSoc").textContent = `${Math.round(v.soc)}%`;
    document.getElementById("opSubSoc").textContent = `${estRange} km Est. Range`;

    // 6. Charging Status
    const isCharging = v.mode === "fast_charge" || v.mode === "ac_charge";
    document.getElementById("opValCharging").textContent = isCharging ? "Charging" : "Not Charging";
    const modeLabels = {
      fast_charge: `DC Fast • ${powerKw.toFixed(1)} kW`,
      ac_charge: `AC Level 2 • ${powerKw.toFixed(1)} kW`,
      driving: "Discharging (Drive)",
      regen: "Regen Braking",
      standby: "Idle / Standby"
    };
    document.getElementById("opSubCharging").textContent = modeLabels[v.mode] || "Standby";

    // 7. Battery Degradation
    const degradationPct = Math.max(0, 100 - v.soh);
    document.getElementById("opValDegradation").textContent = `${degradationPct.toFixed(1)}%`;
    document.getElementById("opSubDegradation").textContent = `${v.cycles} cycles • ${degRate.toFixed(2)}%/100c`;

    // 8. Battery Alerts
    const activeAlerts = v.alerts.filter((a) => !a.acknowledged);
    const critCount = activeAlerts.filter((a) => a.severity === "critical").length;
    const warnCount = activeAlerts.filter((a) => a.severity === "warning").length;
    document.getElementById("opValAlerts").textContent = `${activeAlerts.length} Active`;
    document.getElementById("opSubAlerts").textContent = activeAlerts.length === 0
      ? "All Systems Nominal"
      : `${critCount} Critical • ${warnCount} Warning`;
  }

  function getOperationDetailSpec(opKey) {
    const v = getActiveVehicle();
    const usableKwh = (v.nominalCapacityKwh * v.soh) / 100;
    const currentKwh = (usableKwh * v.soc) / 100;
    const degradationPct = Math.max(0, 100 - v.soh);
    const lostKwh = Math.max(0, v.nominalCapacityKwh - usableKwh);
    const degRate = v.degradationRatePer100Cycles || Number((((100 - v.soh) / Math.max(1, v.cycles)) * 100).toFixed(2));
    const powerKw = (v.voltage * Math.abs(v.current)) / 1000;
    const estRange = Math.round((v.soc / 100) * v.maxRangeKm * (v.soh / 100));
    const temps = cellModules.map((m) => m.temp);
    const volts = cellModules.map((m) => m.voltage);
    const minT = Math.min(...temps);
    const maxT = Math.max(...temps);
    const avgCellV = volts.reduce((a, b) => a + b, 0) / volts.length;
    const deltaMv = Math.round((Math.max(...volts) - Math.min(...volts)) * 1000);
    const isCharging = v.mode === "fast_charge" || v.mode === "ac_charge";
    const activeAlerts = v.alerts.filter((a) => !a.acknowledged);

    const specs = {
      health: {
        title: "Battery Health (SoH)",
        color: "#10b981",
        softBg: "rgba(16, 185, 129, 0.15)",
        icon: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M22 12h-4l-3 9L9 3l-3 9H2"/></svg>`,
        badgeText: v.soh >= 90 ? "Optimal Condition" : v.soh >= 82 ? "Good Condition" : "Service Recommended",
        badgeClass: v.soh >= 90 ? "status-optimal" : v.soh >= 82 ? "status-warning" : "status-critical",
        mainValue: `${v.soh.toFixed(1)}% SoH`,
        summary: `Pack retains ${usableKwh.toFixed(1)} kWh out of ${v.nominalCapacityKwh.toFixed(1)} kWh factory capacity.`,
        progress: { label: "State of Health Retention", pct: v.soh },
        jumpTarget: "#overview",
        metrics: [
          { label: "Usable Capacity", val: `${usableKwh.toFixed(1)} / ${v.nominalCapacityKwh.toFixed(1)} kWh` },
          { label: "Internal Resistance", val: `${v.internalResistanceMohm.toFixed(1)} mΩ` },
          { label: "Completed Cycles", val: `${v.cycles.toLocaleString()} / ${v.maxCycles.toLocaleString()}` },
          { label: "Est. Remaining Life", val: `${v.remainingLifeYears.toFixed(1)} Years` }
        ]
      },
      temperature: {
        title: "Battery Temperature Diagnostics",
        color: "#f59e0b",
        softBg: "rgba(245, 158, 11, 0.15)",
        icon: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M14 14.76V3.5a2.5 2.5 0 00-5 0v11.26a4.5 4.5 0 105 0z"/></svg>`,
        badgeText: v.temperature > 41 ? "Thermal Alert" : v.temperature > 36 ? "Warm Load" : "Optimal Thermal",
        badgeClass: v.temperature > 41 ? "status-critical" : v.temperature > 36 ? "status-warning" : "status-optimal",
        mainValue: `${v.temperature.toFixed(1)} °C`,
        summary: `Active thermal loop (${v.coolingSystem}) maintaining safe lithium-ion operating window (20–38°C).`,
        progress: { label: "Thermal Load Index (0–50°C Scale)", pct: Math.min(100, Math.round((v.temperature / 50) * 100)) },
        jumpTarget: "#cells-section",
        metrics: [
          { label: "Coolant Loop Temp", val: `${v.coolantTemp.toFixed(1)} °C` },
          { label: "Cell Min / Max", val: `${minT.toFixed(1)}°C / ${maxT.toFixed(1)}°C` },
          { label: "Thermal Spread (ΔT)", val: `${(maxT - minT).toFixed(1)} °C` },
          { label: "Cooling Strategy", val: v.coolingSystem }
        ]
      },
      voltage: {
        title: "Battery Pack Voltage",
        color: "#00e5ff",
        softBg: "rgba(0, 229, 255, 0.14)",
        icon: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/></svg>`,
        badgeText: v.architecture.split("•")[0].trim(),
        badgeClass: "status-info",
        mainValue: `${v.voltage.toFixed(1)} V`,
        summary: `High-voltage bus stabilized across ${v.architecture.split("•")[1].trim()} topology with passive cell balancing.`,
        progress: null,
        jumpTarget: "#analytics-section",
        metrics: [
          { label: "Average Cell Voltage", val: `${avgCellV.toFixed(3)} V` },
          { label: "Cell Balance Delta", val: `${deltaMv} mV` },
          { label: "HV Isolation Resistance", val: `${v.isolationMohm} MΩ` },
          { label: "HV Contactor State", val: v.mode === "standby" ? "Pre-Charge Ready" : "Closed" }
        ]
      },
      current: {
        title: "Battery Current & Power Flow",
        color: "#818cf8",
        softBg: "rgba(129, 140, 248, 0.16)",
        icon: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M5 12h14"/><path d="M12 5l7 7-7 7"/></svg>`,
        badgeText: v.current > 2 ? "Charging Inflow" : v.current < -5 ? "Motor Discharge" : "Standby Idle",
        badgeClass: v.current > 2 ? "status-charging" : v.current < -5 ? "status-warning" : "status-info",
        mainValue: `${v.current >= 0 ? "+" : "-"}${Math.abs(v.current).toFixed(1)} A`,
        summary: `Instantaneous pack power transfer is ${powerKw.toFixed(1)} kW (${v.current >= 0 ? "into battery" : "to powertrain"}).`,
        progress: null,
        jumpTarget: "#analytics-section",
        metrics: [
          { label: "Live Power Transfer", val: `${powerKw.toFixed(1)} kW` },
          { label: "Pack Voltage", val: `${v.voltage.toFixed(1)} V` },
          { label: "Operating Mode", val: v.mode.replace("_", " ").toUpperCase() },
          { label: "Charge Efficiency", val: `${v.chargeEfficiency.toFixed(1)}%` }
        ]
      },
      soc: {
        title: "State of Charge (SOC)",
        color: "#22c55e",
        softBg: "rgba(34, 197, 94, 0.15)",
        icon: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="2" y="7" width="18" height="10" rx="2"/><path d="M22 11v2"/><rect x="5" y="10" width="9" height="4" rx="1" fill="currentColor" stroke="none"/></svg>`,
        badgeText: v.soc <= 20 ? "Low Reserve" : v.soc >= v.chargeLimit ? "Target Reached" : "Healthy Reserve",
        badgeClass: v.soc <= 20 ? "status-critical" : v.soc >= v.chargeLimit ? "status-optimal" : "status-charging",
        mainValue: `${Math.round(v.soc)}% Remaining`,
        summary: `Remaining usable energy is ${currentKwh.toFixed(1)} kWh, providing ~${estRange} km driving range.`,
        progress: { label: `State of Charge (Target Limit: ${v.chargeLimit}%)`, pct: Math.round(v.soc) },
        jumpTarget: "#charging-section",
        metrics: [
          { label: "Remaining Energy", val: `${currentKwh.toFixed(1)} kWh` },
          { label: "Estimated Range", val: `${estRange} km` },
          { label: "Configured Limit", val: `${v.chargeLimit}%` },
          { label: "Regen Availability", val: v.soc > 92 ? "Limited (High SoC)" : "100% Available" }
        ]
      },
      charging: {
        title: "Charging Status & Session Control",
        color: "#38bdf8",
        softBg: "rgba(56, 189, 248, 0.15)",
        icon: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 2v6"/><path d="M8 6h8"/><path d="M7 8h10v4a5 5 0 01-10 0V8z"/><path d="M12 17v5"/></svg>`,
        badgeText: isCharging ? "Charging Active" : "Not Charging",
        badgeClass: isCharging ? "status-charging" : "status-info",
        mainValue: isCharging ? `Charging (${powerKw.toFixed(1)} kW)` : "Not Charging",
        summary: isCharging
          ? `Active ${v.mode === "fast_charge" ? "DC Fast Charge" : "AC Level 2"} via ${v.connector}.`
          : `Vehicle currently in ${v.mode.replace("_", " ")} state (${v.connector}).`,
        progress: isCharging ? { label: `Progress Toward ${v.chargeLimit}% Target`, pct: Math.round(v.soc) } : null,
        jumpTarget: "#environment-section",
        metrics: [
          { label: "Connector Port", val: v.connector },
          { label: "Charge Power Rate", val: `${powerKw.toFixed(1)} kW` },
          { label: "Energy Added", val: `+${v.energyAddedKwh.toFixed(1)} kWh` },
          { label: "Charging Efficiency", val: `${v.chargeEfficiency.toFixed(1)}%` }
        ],
        extraHtml: `
          <div class="op-modal-quick-modes">
            <span class="control-label">Quick Switch Charging / Drive State</span>
            <div class="mode-buttons">
              <button type="button" class="mode-btn ${v.mode === "fast_charge" ? "active" : ""}" data-modal-mode="fast_charge">DC Fast Charge</button>
              <button type="button" class="mode-btn ${v.mode === "ac_charge" ? "active" : ""}" data-modal-mode="ac_charge">AC Level 2</button>
              <button type="button" class="mode-btn ${v.mode === "driving" ? "active" : ""}" data-modal-mode="driving">Drive Discharge</button>
              <button type="button" class="mode-btn ${v.mode === "standby" ? "active" : ""}" data-modal-mode="standby">Stop / Standby</button>
            </div>
          </div>
        `
      },
      degradation: {
        title: "Battery Degradation Analysis",
        color: "#fb923c",
        softBg: "rgba(251, 146, 60, 0.15)",
        icon: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 3v18h18"/><path d="M7 9l4 4 4-2 5 6"/></svg>`,
        badgeText: degradationPct <= 10 ? "Low Wear" : degradationPct <= 18 ? "Normal Aging" : "High Wear",
        badgeClass: degradationPct <= 10 ? "status-optimal" : degradationPct <= 18 ? "status-warning" : "status-critical",
        mainValue: `${degradationPct.toFixed(1)}% Degraded`,
        summary: `Pack has lost ${lostKwh.toFixed(1)} kWh since factory delivery across ${v.cycles} full-equivalent cycles.`,
        progress: { label: "Cumulative Capacity Loss (0–30% Warranty Threshold)", pct: Math.min(100, Math.round((degradationPct / 30) * 100)) },
        jumpTarget: "#analytics-section",
        metrics: [
          { label: "Degradation Rate", val: `${degRate.toFixed(2)}% / 100 cycles` },
          { label: "Capacity Lost", val: `${lostKwh.toFixed(1)} kWh` },
          { label: "Current SoH", val: `${v.soh.toFixed(1)}%` },
          { label: "OEM Warranty Floor", val: "70.0% (30% max loss)" }
        ]
      },
      alerts: {
        title: "Battery Warning Notifications",
        color: "#ef4444",
        softBg: "rgba(239, 68, 68, 0.15)",
        icon: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>`,
        badgeText: activeAlerts.length > 0 ? `${activeAlerts.length} Unread` : "All Clear",
        badgeClass: activeAlerts.some((a) => a.severity === "critical") ? "status-critical" : activeAlerts.length > 0 ? "status-warning" : "status-optimal",
        mainValue: `${activeAlerts.length} Active Alert${activeAlerts.length === 1 ? "" : "s"}`,
        summary: activeAlerts.length > 0
          ? "Review active BMS warnings and acknowledge resolved notifications below."
          : "All battery safety, thermal, and cell balance alerts are currently cleared.",
        progress: null,
        jumpTarget: "#alerts-section",
        metrics: [
          { label: "Critical Alerts", val: String(activeAlerts.filter((a) => a.severity === "critical").length) },
          { label: "Warnings", val: String(activeAlerts.filter((a) => a.severity === "warning").length) },
          { label: "System Notices", val: String(activeAlerts.filter((a) => a.severity === "info").length) },
          { label: "Total Logged", val: String(v.alerts.length) }
        ],
        extraHtml: `
          <ul class="alerts-list">
            ${v.alerts.length === 0
              ? `<li class="alert-item severity-info"><div class="alert-body"><div class="alert-title">No Alerts</div><p class="alert-msg">Pack operating normally.</p></div></li>`
              : v.alerts
                  .map(
                    (a) => `
                  <li class="alert-item severity-${a.severity} ${a.acknowledged ? "acknowledged" : ""}">
                    <div class="alert-body">
                      <div class="alert-head-row">
                        <span class="alert-title">${a.title}</span>
                        <span class="alert-time">${a.time}</span>
                      </div>
                      <p class="alert-msg">${a.message}</p>
                    </div>
                    <button type="button" class="alert-dismiss-btn" data-modal-ack-id="${a.id}">${a.acknowledged ? "Read" : "Ack"}</button>
                  </li>`
                  )
                  .join("")}
          </ul>
        `
      }
    };

    return specs[opKey] || specs.health;
  }

  function renderOperationModalContent(opKey) {
    const v = getActiveVehicle();
    const spec = getOperationDetailSpec(opKey);

    document.getElementById("opModalVehicleTag").textContent = `${v.shortName} • ${v.packLabel}`;
    const iconEl = document.getElementById("opModalIcon");
    iconEl.innerHTML = spec.icon;
    iconEl.style.color = spec.color;
    iconEl.style.background = spec.softBg;

    document.getElementById("opModalTitle").textContent = spec.title;
    const badgeEl = document.getElementById("opModalBadge");
    badgeEl.textContent = spec.badgeText;
    badgeEl.className = `status-pill ${spec.badgeClass}`;

    document.getElementById("opModalMainValue").textContent = spec.mainValue;
    document.getElementById("opModalSummary").textContent = spec.summary;

    const progWrap = document.getElementById("opModalProgressWrap");
    if (spec.progress) {
      progWrap.classList.remove("hidden");
      document.getElementById("opModalProgressLabel").textContent = spec.progress.label;
      document.getElementById("opModalProgressPct").textContent = `${spec.progress.pct.toFixed(1).replace(/\.0$/, "")}%`;
      const fillEl = document.getElementById("opModalProgressFill");
      fillEl.style.width = `${Math.max(2, Math.min(100, spec.progress.pct))}%`;
      fillEl.style.background = spec.color;
    } else {
      progWrap.classList.add("hidden");
    }

    document.getElementById("opModalMetricsGrid").innerHTML = spec.metrics
      .map(
        (m) => `
          <div class="op-detail-stat">
            <span class="meta-k">${m.label}</span>
            <span class="meta-v mono-num">${m.val}</span>
          </div>
        `
      )
      .join("");

    document.getElementById("opModalExtraBody").innerHTML = spec.extraHtml || "";
    document.getElementById("opModalJumpBtn").dataset.jumpTarget = spec.jumpTarget;
  }

  function openOperationModal(opKey) {
    activeOperationModalKey = opKey;
    renderOperationModalContent(opKey);
    const modal = document.getElementById("operationDetailModal");
    modal.classList.remove("hidden");
    document.body.style.overflow = "hidden";
  }

  function closeOperationModal() {
    activeOperationModalKey = null;
    const modal = document.getElementById("operationDetailModal");
    modal.classList.add("hidden");
    document.body.style.overflow = "";
  }

  function renderCellMatrix(deltaMv) {
    const grid = document.getElementById("cellMatrixGrid");
    grid.innerHTML = cellModules
      .map((m) => {
        const cls = m.temp > 41 ? "critical" : m.temp > 36 ? "warning" : "";
        const statusTxt = m.temp > 41 ? "HOT" : m.temp > 36 ? "WARM" : "OK";
        return `
          <div class="cell-tile ${cls}">
            <div class="cell-tile-head">
              <span>MOD ${m.id}</span>
              <span>${statusTxt}</span>
            </div>
            <span class="cell-v mono-num">${m.voltage.toFixed(3)} V</span>
            <span class="cell-t mono-num">${m.temp.toFixed(1)} °C</span>
          </div>
        `;
      })
      .join("");
    document.getElementById("matrixSummary").textContent = `Max ΔV: ${deltaMv} mV • Balancing: Passive`;
  }

  function renderAlerts() {
    const v = getActiveVehicle();
    const list = document.getElementById("alertsList");
    const activeCount = v.alerts.filter((a) => !a.acknowledged).length;

    document.getElementById("unreadAlertsCount").textContent = `${activeCount} Active`;
    document.getElementById("sidebarAlertBadge").textContent = String(activeCount);
    document.getElementById("sidebarAlertBadge").style.display = activeCount > 0 ? "inline-block" : "none";

    const opValAlerts = document.getElementById("opValAlerts");
    const opSubAlerts = document.getElementById("opSubAlerts");
    if (opValAlerts && opSubAlerts) {
      const unread = v.alerts.filter((a) => !a.acknowledged);
      const crit = unread.filter((a) => a.severity === "critical").length;
      const warn = unread.filter((a) => a.severity === "warning").length;
      opValAlerts.textContent = `${unread.length} Active`;
      opSubAlerts.textContent = unread.length === 0 ? "All Systems Nominal" : `${crit} Critical • ${warn} Warning`;
    }

    const filtered = v.alerts.filter((a) => activeAlertFilter === "all" || a.severity === activeAlertFilter);

    if (filtered.length === 0) {
      list.innerHTML = `<li class="alert-item severity-info"><div class="alert-body"><div class="alert-title">No ${activeAlertFilter === "all" ? "" : activeAlertFilter + " "}alerts</div><p class="alert-msg">All monitored BMS parameters are operating within nominal bounds.</p></div></li>`;
      return;
    }

    list.innerHTML = filtered
      .map(
        (a) => `
          <li class="alert-item severity-${a.severity} ${a.acknowledged ? "acknowledged" : ""}">
            <div class="alert-body">
              <div class="alert-head-row">
                <span class="alert-title">${a.title}</span>
                <span class="alert-time">${a.time}</span>
              </div>
              <p class="alert-msg">${a.message}</p>
            </div>
            <button type="button" class="alert-dismiss-btn" data-ack-id="${a.id}">
              ${a.acknowledged ? "Read" : "Ack"}
            </button>
          </li>
        `
      )
      .join("");
  }

  function applyModePreset(vehicle, mode) {
    vehicle.mode = mode;
    const is800v = vehicle.architecture.includes("800V");
    if (mode === "fast_charge") {
      vehicle.current = is800v ? 225.0 : 148.0;
      vehicle.connector = "CCS2 • Locked";
    } else if (mode === "ac_charge") {
      vehicle.current = is800v ? 14.5 : 28.0;
      vehicle.connector = "Type-2 AC • Locked";
    } else if (mode === "driving") {
      vehicle.current = is800v ? -68.0 : -92.0;
      vehicle.connector = "Unplugged • Drive Ready";
    } else if (mode === "regen") {
      vehicle.current = is800v ? 42.0 : 54.0;
      vehicle.connector = "Regen Braking Active";
    } else {
      vehicle.current = -1.5;
      vehicle.connector = "Standby • Ready";
    }
  }

  function stepLiveSimulation() {
    if (!isLive) return;
    const v = getActiveVehicle();
    const jitter = (Math.random() - 0.5) * 0.4;

    if (v.mode === "fast_charge") {
      if (v.soc < v.chargeLimit) {
        v.soc = Math.min(v.chargeLimit, v.soc + 0.45);
        v.energyAddedKwh += 0.14;
        v.temperature = Math.min(42.5, v.temperature + 0.18 + jitter * 0.3);
        v.voltage += 0.25 + jitter * 0.4;
      } else {
        applyModePreset(v, "standby");
        pushAlertIfNew(v, "info", "Target Charge Limit Reached", `Charging paused automatically at ${v.chargeLimit}% SoC to preserve battery health.`);
      }
    } else if (v.mode === "ac_charge") {
      if (v.soc < v.chargeLimit) {
        v.soc = Math.min(v.chargeLimit, v.soc + 0.18);
        v.energyAddedKwh += 0.06;
        v.temperature = Math.max(25, Math.min(34, v.temperature + jitter * 0.25));
        v.voltage += 0.12 + jitter * 0.2;
      }
    } else if (v.mode === "driving") {
      v.soc = Math.max(5, v.soc - 0.32);
      v.temperature = Math.min(39.5, v.temperature + 0.08 + jitter * 0.3);
      v.voltage = Math.max(310, v.voltage - 0.22 + jitter * 0.6);
      if (v.soc <= 20) {
        pushAlertIfNew(v, "critical", "Low Battery Reserve (<20%)", `State of Charge dropped to ${Math.round(v.soc)}%. Locate nearest fast charger.`);
      }
    } else if (v.mode === "regen") {
      v.soc = Math.min(99, v.soc + 0.25);
      v.temperature = Math.max(24, v.temperature + jitter * 0.2);
      v.voltage += 0.18 + jitter * 0.3;
    } else {
      v.temperature = Math.max(22, v.temperature - 0.06 + jitter * 0.15);
      v.voltage += jitter * 0.15;
    }

    if (v.temperature > 40.5) {
      pushAlertIfNew(v, "critical", "High Pack Thermal Alert", `Battery temperature reached ${v.temperature.toFixed(1)}°C. Thermal throttling engaged.`);
    }

    v.coolantTemp = Number((v.temperature - 4.4 + jitter * 0.2).toFixed(1));
    buildCellModules(v);

    const nowLabel = formatClock(new Date());
    const buf = liveBuffers[v.id];
    buf.labels.push(nowLabel);
    buf.voltages.push(Number(v.voltage.toFixed(1)));
    buf.temps.push(Number(v.temperature.toFixed(1)));
    if (buf.labels.length > 10) {
      buf.labels.shift();
      buf.voltages.shift();
      buf.temps.shift();
    }

    lastSyncTime.textContent = `Last packet ${nowLabel} • CAN-FD Bus`;
    renderDashboard();
    if (activeTimeframe === "live") {
      window.EVCharts.pushLivePoint(
        nowLabel,
        Number(v.voltage.toFixed(1)),
        Number(v.temperature.toFixed(1)),
        v.soc,
        v.current
      );
    }
  }

  function pushAlertIfNew(vehicle, severity, title, message) {
    const exists = vehicle.alerts.some((a) => a.title === title && !a.acknowledged);
    if (exists) return;
    vehicle.alerts.unshift({
      id: `al-${Date.now()}`,
      severity,
      title,
      message,
      time: "Just now",
      acknowledged: false
    });
  }

  // Event Listeners
  function bindEvents() {
    // Sidebar mobile drawer
    openSidebarBtn.addEventListener("click", () => {
      sidebar.classList.add("open");
      sidebarBackdrop.classList.add("open");
    });
    const closeDrawer = () => {
      sidebar.classList.remove("open");
      sidebarBackdrop.classList.remove("open");
    };
    closeSidebarBtn.addEventListener("click", closeDrawer);
    sidebarBackdrop.addEventListener("click", closeDrawer);

    // Nav links highlight
    document.querySelectorAll(".nav-item").forEach((link) => {
      link.addEventListener("click", () => {
        document.querySelectorAll(".nav-item").forEach((l) => l.classList.remove("active"));
        link.classList.add("active");
        if (window.innerWidth <= 1024) closeDrawer();
      });
    });

    // Vehicle selection
    vehicleListEl.addEventListener("click", (e) => {
      const btn = e.target.closest(".vehicle-option");
      if (!btn) return;
      switchVehicle(btn.dataset.vehicleId);
      if (window.innerWidth <= 1024) closeDrawer();
    });

    mobileVehicleSelect.addEventListener("change", (e) => {
      switchVehicle(e.target.value);
    });

    // Mode buttons
    document.querySelectorAll(".mode-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        const v = getActiveVehicle();
        applyModePreset(v, btn.dataset.mode);
        buildCellModules(v);
        renderDashboard();
        showToast(`Switched ${v.shortName} to ${btn.textContent} mode`);
      });
    });

    // Charge limit slider
    chargeLimitSlider.addEventListener("input", (e) => {
      const v = getActiveVehicle();
      v.chargeLimit = Number(e.target.value);
      renderDashboard();
    });

    // Chart timeframe tabs
    document.querySelectorAll(".tab-btn").forEach((tab) => {
      tab.addEventListener("click", () => {
        document.querySelectorAll(".tab-btn").forEach((t) => t.classList.remove("active"));
        tab.classList.add("active");
        activeTimeframe = tab.dataset.range;
        const v = getActiveVehicle();
        window.EVCharts.initOrUpdateAll(v, activeTimeframe, liveBuffers[v.id], socCurrentCache[v.id]);
      });
    });

    // Alert filter chips
    document.querySelectorAll(".filter-chip").forEach((chip) => {
      chip.addEventListener("click", () => {
        document.querySelectorAll(".filter-chip").forEach((c) => c.classList.remove("active"));
        chip.classList.add("active");
        activeAlertFilter = chip.dataset.filter;
        renderAlerts();
      });
    });

    // Acknowledge single alert
    document.getElementById("alertsList").addEventListener("click", (e) => {
      const ackBtn = e.target.closest("[data-ack-id]");
      if (!ackBtn) return;
      const v = getActiveVehicle();
      const target = v.alerts.find((a) => a.id === ackBtn.dataset.ackId);
      if (target) {
        target.acknowledged = !target.acknowledged;
        renderAlerts();
      }
    });

    // Test alert
    simulateAlertBtn.addEventListener("click", () => {
      const v = getActiveVehicle();
      v.alerts.unshift({
        id: `al-${Date.now()}`,
        severity: "critical",
        title: "Simulated Cell Delta Warning",
        message: `Cell Group D3 voltage deviation (+34 mV) detected on ${v.shortName}. Active balancing initiated.`,
        time: "Just now",
        acknowledged: false
      });
      renderAlerts();
      showToast("Simulated BMS alert added to notification log");
    });

    // Clear read alerts
    clearAlertsBtn.addEventListener("click", () => {
      const v = getActiveVehicle();
      v.alerts = v.alerts.filter((a) => !a.acknowledged);
      renderAlerts();
      showToast("Cleared acknowledged notifications");
    });

    // Balance cells button
    balanceCellsBtn.addEventListener("click", () => {
      const v = getActiveVehicle();
      const cellCount = v.architecture.includes("800V") ? 192 : 96;
      const avg = v.voltage / cellCount;
      cellModules = cellModules.map((m, i) => ({
        ...m,
        voltage: Number((avg + ((i % 3) - 1) * 0.001).toFixed(3))
      }));
      renderDashboard();
      showToast("Cell pack voltage equalized (ΔV reduced to 2 mV)");
    });

    // Live simulation toggle
    toggleSimBtn.addEventListener("click", () => {
      isLive = !isLive;
      simBtnDot.classList.toggle("active", isLive);
      livePulseDot.classList.toggle("paused", !isLive);
      simBtnLabel.textContent = isLive ? "Live Stream" : "Paused";
      liveStatusText.textContent = isLive ? "BMS Telemetry Live" : "Telemetry Paused";
      showToast(isLive ? "Live BMS telemetry resumed" : "Live BMS telemetry paused");
    });

    // Theme toggle
    themeToggleBtn.addEventListener("click", () => {
      const html = document.documentElement;
      const next = html.getAttribute("data-theme") === "dark" ? "light" : "dark";
      html.setAttribute("data-theme", next);
      themeIconSun.classList.toggle("hidden", next === "dark");
      themeIconMoon.classList.toggle("hidden", next === "light");
      const v = getActiveVehicle();
      window.EVCharts.initOrUpdateAll(v, activeTimeframe, liveBuffers[v.id], socCurrentCache[v.id]);
    });

    // API Refresh & Interactive Listeners
    document.getElementById("refreshHealthBtn").addEventListener("click", () => syncBatteryHealthApi(getActiveVehicle(), true));
    document.getElementById("refreshChargingBtn").addEventListener("click", () => syncChargingHistoryApi(activeVehicleId, true));
    document.getElementById("retryChargingBtn").addEventListener("click", () => syncChargingHistoryApi(activeVehicleId, true));
    document.getElementById("refreshWeatherBtn").addEventListener("click", () => syncWeatherApi(true));
    document.getElementById("retryWeatherBtn").addEventListener("click", () => syncWeatherApi(true));
    document.getElementById("refreshStationsBtn").addEventListener("click", () => syncChargingStationsApi(true));
    document.getElementById("retryStationsBtn").addEventListener("click", () => syncChargingStationsApi(true));
    document.getElementById("stationRadiusSelect").addEventListener("change", () => syncChargingStationsApi(true));

    document.getElementById("weatherGpsBtn").addEventListener("click", requestUserGeolocation);
    document.getElementById("locateStationsBtn").addEventListener("click", requestUserGeolocation);

    document.getElementById("locationSearchForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      const input = document.getElementById("citySearchInput");
      const query = (input.value || "").trim();
      if (!query) return;
      try {
        setWeatherLoading(true);
        const geo = await window.EVApi.geocodeCity(query);
        locationState = geo;
        showToast(`Location updated to ${geo.label}`);
        await Promise.all([syncWeatherApi(false), syncChargingStationsApi(false)]);
      } catch (err) {
        setWeatherError(err.message || "Could not locate city");
      } finally {
        setWeatherLoading(false);
      }
    });

    document.getElementById("logSessionBtn").addEventListener("click", () => {
      const v = getActiveVehicle();
      const history = chargingHistoryCache[v.id] || [];
      const powerKw = Number(((v.voltage * Math.abs(v.current)) / 1000).toFixed(1));
      const added = Math.max(4.2, Number(v.energyAddedKwh.toFixed(1)));
      const nowStr = new Date().toISOString().slice(0, 16).replace("T", " ");
      history.unshift({
        sessionId: `CHG-${Math.floor(1000 + Math.random() * 9000)}`,
        date: nowStr,
        station: locationState.label.split(",")[0] + " Live Charger",
        type: v.mode === "ac_charge" ? "AC Level 2" : "DC Fast (CCS2)",
        socRange: `${Math.max(5, Math.round(v.soc - 12))}% → ${Math.round(v.soc)}%`,
        energyKwh: added,
        peakKw: Math.max(7.4, powerKw),
        durationMin: Math.max(12, Math.round((added / Math.max(7, powerKw)) * 60)),
        status: v.mode === "fast_charge" || v.mode === "ac_charge" ? "Active" : "Logged"
      });
      chargingHistoryCache[v.id] = history;
      renderChargingHistory(history);
      showToast(`Logged charging session for ${v.shortName}`);
    });

    document.getElementById("stationsList").addEventListener("click", (e) => {
      const item = e.target.closest("[data-station-id]");
      if (!item || !leafletMap) return;
      const marker = stationMarkersById[item.dataset.stationId];
      if (marker) {
        leafletMap.flyTo(marker.getLatLng(), 14, { duration: 0.7 });
        marker.openPopup();
      }
    });

    // 8 Separate Operation Hub Buttons
    document.querySelectorAll(".op-card-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        openOperationModal(btn.dataset.operation);
      });
    });

    // Operation Detail Modal Back / Close / Actions
    document.getElementById("opModalBackBtn").addEventListener("click", closeOperationModal);
    document.getElementById("opModalBackFooterBtn").addEventListener("click", closeOperationModal);
    document.getElementById("opModalCloseBtn").addEventListener("click", closeOperationModal);
    document.getElementById("operationDetailModal").addEventListener("click", (e) => {
      if (e.target.id === "operationDetailModal") closeOperationModal();
    });
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && activeOperationModalKey) closeOperationModal();
    });
    document.getElementById("opModalJumpBtn").addEventListener("click", (e) => {
      const targetSel = e.currentTarget.dataset.jumpTarget || "#overview";
      closeOperationModal();
      const targetEl = document.querySelector(targetSel);
      if (targetEl) targetEl.scrollIntoView({ behavior: "smooth" });
    });
    document.getElementById("opModalExtraBody").addEventListener("click", (e) => {
      const modeBtn = e.target.closest("[data-modal-mode]");
      if (modeBtn) {
        const v = getActiveVehicle();
        applyModePreset(v, modeBtn.dataset.modalMode);
        buildCellModules(v);
        renderDashboard();
        showToast(`Switched ${v.shortName} to ${modeBtn.textContent}`);
        return;
      }
      const ackBtn = e.target.closest("[data-modal-ack-id]");
      if (ackBtn) {
        const v = getActiveVehicle();
        const alertObj = v.alerts.find((a) => a.id === ackBtn.dataset.modalAckId);
        if (alertObj) {
          alertObj.acknowledged = !alertObj.acknowledged;
          renderDashboard();
        }
      }
    });

    // Export diagnostic report
    exportReportBtn.addEventListener("click", () => {
      const v = getActiveVehicle();
      const report = {
        generatedAt: new Date().toISOString(),
        project: "Smart Battery Health Management for Electric Vehicles",
        vehicle: v.name,
        pack: v.packLabel,
        stateOfHealthPct: v.soh,
        stateOfChargePct: Number(v.soc.toFixed(1)),
        voltageV: Number(v.voltage.toFixed(1)),
        temperatureC: Number(v.temperature.toFixed(1)),
        currentA: Number(v.current.toFixed(1)),
        operatingMode: v.mode,
        cycles: v.cycles,
        internalResistanceMohm: v.internalResistanceMohm,
        activeAlerts: v.alerts.filter((a) => !a.acknowledged)
      };
      const blob = new Blob([JSON.stringify(report, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${v.id}-battery-health-report.json`;
      a.click();
      URL.revokeObjectURL(url);
      showToast(`Exported BMS diagnostic report for ${v.shortName}`);
    });
  }

  // =========================================================================
  // API Integration Controllers (Health, Charging, Weather, Stations, Analytics)
  // =========================================================================

  function setApiBadge(id, text, stateClass) {
    const el = document.getElementById(id);
    if (!el) return;
    el.textContent = text;
    el.className = `api-badge ${stateClass || ""}`.trim();
  }

  async function syncBatteryHealthApi(vehicle, notify) {
    setApiBadge("healthApiSource", "Syncing...", "loading");
    try {
      const res = await window.EVApi.fetchBatteryHealth(vehicle.id);
      const d = res.data;
      vehicle.soh = d.soh;
      vehicle.degradationRatePer100Cycles = d.degradationRatePer100Cycles;
      vehicle.cycles = d.cycles;
      vehicle.maxCycles = d.maxCycles;
      vehicle.internalResistanceMohm = d.internalResistanceMohm;
      vehicle.remainingLifeYears = d.remainingLifeYears;
      vehicle.cycleLabels = d.cycleLabels;
      vehicle.degradationActual = d.degradationActual;
      vehicle.degradationBaseline = d.degradationBaseline;
      setApiBadge("healthApiSource", res.source, res.source.includes("API") ? "live" : "demo");
      renderDashboard();
      window.EVCharts.initOrUpdateAll(vehicle, activeTimeframe, liveBuffers[vehicle.id], socCurrentCache[vehicle.id]);
      if (notify) showToast(`Battery Health synced (${res.source})`);
    } catch (err) {
      setApiBadge("healthApiSource", "Sync Error", "error");
    }
  }

  function renderChargingHistory(list) {
    const tbody = document.getElementById("chargingHistoryBody");
    if (!tbody) return;
    if (!list || list.length === 0) {
      tbody.innerHTML = `<tr><td colspan="6" class="empty-cell">No charging sessions recorded yet.</td></tr>`;
      return;
    }
    tbody.innerHTML = list
      .map(
        (s) => `
          <tr>
            <td>
              <div class="hist-station">${s.station}</div>
              <div class="hist-date mono-num">${s.date} • ${s.sessionId}</div>
            </td>
            <td>${s.type}</td>
            <td class="mono-num">${s.socRange}</td>
            <td class="mono-num">${Number(s.energyKwh).toFixed(1)} kWh</td>
            <td class="mono-num">${s.peakKw} kW</td>
            <td><span class="status-pill ${s.status === "Active" ? "status-charging" : "status-optimal"}">${s.status}</span></td>
          </tr>
        `
      )
      .join("");
  }

  async function syncChargingHistoryApi(vehicleId, notify) {
    const loadingEl = document.getElementById("chargingHistoryLoading");
    const errEl = document.getElementById("chargingHistoryError");
    loadingEl.classList.remove("hidden");
    errEl.classList.add("hidden");
    setApiBadge("chargingApiSource", "Fetching...", "loading");

    try {
      const res = await window.EVApi.fetchChargingHistory(vehicleId);
      chargingHistoryCache[vehicleId] = res.data;
      renderChargingHistory(res.data);
      setApiBadge("chargingApiSource", res.source, res.source.includes("API") ? "live" : "demo");
      if (notify) showToast(`Charging history updated (${res.data.length} sessions)`);
    } catch (err) {
      document.getElementById("chargingHistoryErrorMsg").textContent = err.message || "Failed to load charging history";
      errEl.classList.remove("hidden");
      setApiBadge("chargingApiSource", "Error", "error");
    } finally {
      loadingEl.classList.add("hidden");
    }
  }

  async function syncAnalyticsApi(vehicleId) {
    setApiBadge("analyticsApiSource", "Syncing...", "loading");
    try {
      const res = await window.EVApi.fetchAnalyticsSeries(vehicleId);
      socCurrentCache[vehicleId] = res.data;
      setApiBadge("analyticsApiSource", res.source, res.source.includes("API") ? "live" : "demo");
      const v = getActiveVehicle();
      window.EVCharts.initOrUpdateAll(v, activeTimeframe, liveBuffers[v.id], socCurrentCache[v.id]);
    } catch (err) {
      setApiBadge("analyticsApiSource", "Local Buffer", "demo");
    }
  }

  function setWeatherLoading(isLoading) {
    document.getElementById("weatherLoading").classList.toggle("hidden", !isLoading);
  }

  function setWeatherError(msg) {
    const errEl = document.getElementById("weatherError");
    if (msg) {
      document.getElementById("weatherErrorMsg").textContent = msg;
      errEl.classList.remove("hidden");
    } else {
      errEl.classList.add("hidden");
    }
  }

  async function syncWeatherApi(notify) {
    setWeatherLoading(true);
    setWeatherError(null);
    setApiBadge("weatherApiSource", "Fetching...", "loading");
    document.getElementById("weatherLocationLabel").textContent = `${locationState.label} • Open-Meteo API`;

    try {
      const w = await window.EVApi.fetchWeather(locationState.lat, locationState.lon);
      document.getElementById("weatherIcon").textContent = w.icon;
      document.getElementById("weatherTemp").textContent = `${w.temperatureC.toFixed(1)} °C`;
      document.getElementById("weatherCondition").textContent = `${w.condition} • Updated ${w.updatedAt.slice(11, 16)}`;
      document.getElementById("weatherFeelsLike").textContent = `${w.apparentC.toFixed(1)} °C`;
      document.getElementById("weatherHumidity").textContent = `${w.humidityPct}%`;
      document.getElementById("weatherWind").textContent = `${w.windKmh.toFixed(1)} km/h`;
      document.getElementById("weatherThermalAdvice").textContent = w.thermalAdvice;
      setApiBadge("weatherApiSource", w.source, "live");
      if (notify) showToast(`Live weather updated for ${locationState.label}`);
    } catch (err) {
      setWeatherError(`Weather API unavailable (${err.message}). Showing cached thermal baseline.`);
      document.getElementById("weatherIcon").textContent = "⛅";
      document.getElementById("weatherTemp").textContent = "22.5 °C";
      document.getElementById("weatherCondition").textContent = "Demo Ambient Fallback";
      document.getElementById("weatherFeelsLike").textContent = "22.0 °C";
      document.getElementById("weatherHumidity").textContent = "54%";
      document.getElementById("weatherWind").textContent = "12.0 km/h";
      document.getElementById("weatherThermalAdvice").textContent = "Optimal ambient temperature range for EV battery longevity.";
      setApiBadge("weatherApiSource", "Fallback Cache", "demo");
    } finally {
      setWeatherLoading(false);
    }
  }

  function initMapIfNeeded() {
    if (leafletMap || typeof L === "undefined") return;
    const mapEl = document.getElementById("chargingStationsMap");
    if (!mapEl) return;
    leafletMap = L.map(mapEl).setView([locationState.lat, locationState.lon], 13);
    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19,
      attribution: "&copy; OpenStreetMap contributors"
    }).addTo(leafletMap);
    stationLayerGroup = L.layerGroup().addTo(leafletMap);
  }

  function renderStationsOnMapAndList(stations) {
    const listEl = document.getElementById("stationsList");
    document.getElementById("stationsCountBadge").textContent = `${stations.length} Found`;

    listEl.innerHTML = stations
      .map(
        (s) => `
          <li class="station-item" data-station-id="${s.id}">
            <div class="station-top">
              <span class="station-name">${s.name}</span>
              <span class="station-dist mono-num">${s.distanceKm} km</span>
            </div>
            <div class="station-meta">
              <span>${s.operator}</span>
              <span>•</span>
              <span>${s.power}</span>
            </div>
            <div class="station-tags">
              <span class="status-pill status-optimal">${s.status}</span>
              <span class="mono-num station-sockets">${s.sockets} bays</span>
            </div>
          </li>
        `
      )
      .join("");

    initMapIfNeeded();
    if (!leafletMap || !stationLayerGroup) return;

    stationLayerGroup.clearLayers();
    stationMarkersById = {};

    if (userLocationMarker) {
      leafletMap.removeLayer(userLocationMarker);
    }
    userLocationMarker = L.circleMarker([locationState.lat, locationState.lon], {
      radius: 8,
      color: "#00e5ff",
      fillColor: "#00e5ff",
      fillOpacity: 0.9,
      weight: 2
    })
      .bindPopup(`<strong>Your EV Location</strong><br/>${locationState.label}`)
      .addTo(leafletMap);

    stations.forEach((s) => {
      const marker = L.circleMarker([s.lat, s.lon], {
        radius: 8,
        color: "#ffffff",
        fillColor: "#10b981",
        fillOpacity: 0.92,
        weight: 2
      }).bindPopup(
        `<strong>${s.name}</strong><br/>Operator: ${s.operator}<br/>Power: ${s.power}<br/>Distance: ${s.distanceKm} km`
      );
      marker.addTo(stationLayerGroup);
      stationMarkersById[s.id] = marker;
    });

    leafletMap.setView([locationState.lat, locationState.lon], 13);
    setTimeout(() => leafletMap.invalidateSize(), 120);
  }

  async function syncChargingStationsApi(notify) {
    const loadingEl = document.getElementById("stationsLoading");
    const errEl = document.getElementById("stationsError");
    const radiusKm = Number(document.getElementById("stationRadiusSelect").value || 10);

    loadingEl.classList.remove("hidden");
    errEl.classList.add("hidden");
    setApiBadge("stationsApiSource", "Scanning...", "loading");

    try {
      const res = await window.EVApi.fetchNearbyChargingStations(
        locationState.lat,
        locationState.lon,
        radiusKm,
        locationState.label
      );
      renderStationsOnMapAndList(res.stations);
      setApiBadge("stationsApiSource", res.source, res.isDemoFallback ? "demo" : "live");
      if (notify) showToast(`Found ${res.stations.length} charging stations near ${locationState.label}`);
    } catch (err) {
      document.getElementById("stationsErrorMsg").textContent = err.message || "Unable to load charging stations";
      errEl.classList.remove("hidden");
      setApiBadge("stationsApiSource", "Error", "error");
    } finally {
      loadingEl.classList.add("hidden");
    }
  }

  function requestUserGeolocation() {
    if (!navigator.geolocation) {
      showToast("Geolocation is not supported by your browser");
      return;
    }
    showToast("Detecting your GPS coordinates...");
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        locationState = {
          lat: Number(pos.coords.latitude.toFixed(4)),
          lon: Number(pos.coords.longitude.toFixed(4)),
          label: `GPS (${pos.coords.latitude.toFixed(2)}, ${pos.coords.longitude.toFixed(2)})`
        };
        await Promise.all([syncWeatherApi(true), syncChargingStationsApi(true)]);
      },
      () => {
        showToast("Location permission denied — using default city coordinates");
      },
      { timeout: 8000 }
    );
  }

  function switchVehicle(id) {
    activeVehicleId = id;
    const v = getActiveVehicle();
    buildCellModules(v);
    renderDashboard();
    syncBatteryHealthApi(v, false);
    syncChargingHistoryApi(v.id, false);
    syncAnalyticsApi(v.id);
    showToast(`Loaded telemetry for ${v.name}`);
  }

  // =========================================================================
  // Battery Management CRUD Controller (FastAPI + SQLite)
  // =========================================================================

  let savedBatteries = [];
  let pendingDeleteBatteryId = null;
  let searchDebounceTimer = null;

  function escapeText(str) {
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function statusBadgeClass(statusVal) {
    if (statusVal === "charging") return "status-charging";
    if (statusVal === "full") return "status-optimal";
    if (statusVal === "discharging") return "status-warning";
    return "status-info";
  }

  async function loadBatteriesFromApi(notify) {
    const loadingEl = document.getElementById("batteriesLoading");
    const offlineEl = document.getElementById("batteriesOfflineBanner");
    const emptyEl = document.getElementById("batteriesEmptyState");
    const tableWrap = document.getElementById("batteriesTableWrap");
    const searchVal = (document.getElementById("batterySearchInput").value || "").trim();
    const statusVal = document.getElementById("batteryStatusFilter").value || "";

    loadingEl.classList.remove("hidden");
    offlineEl.classList.add("hidden");
    setApiBadge("backendStatusPill", "Connecting...", "loading");

    try {
      const res = await window.EVApi.listBatteries({
        limit: 50,
        offset: 0,
        search: searchVal,
        charging_status: statusVal
      });
      savedBatteries = res.items || [];
      document.getElementById("batteriesCountLabel").textContent = `${res.total} record${res.total === 1 ? "" : "s"}`;
      setApiBadge("backendStatusPill", "FastAPI Online", "live");
      renderBatteriesTable(savedBatteries, emptyEl, tableWrap);
      if (window.SheruWidget) {
        window.SheruWidget.updateBatteries(savedBatteries);
      }
      if (notify) showToast(`Synced ${savedBatteries.length} battery record(s) from database`);
    } catch (err) {
      setApiBadge("backendStatusPill", "API Offline", "error");
      document.getElementById("batteriesOfflineMsg").textContent =
        err.code === "BACKEND_NOT_CONFIGURED"
          ? "Backend API URL is not configured yet for production. Set PROD_API_URL in js/config.js after deploying FastAPI."
          : `${err.message} Existing dashboard views remain usable.`;
      offlineEl.classList.remove("hidden");
      if (savedBatteries.length === 0) {
        tableWrap.classList.add("hidden");
        emptyEl.classList.add("hidden");
      }
    } finally {
      loadingEl.classList.add("hidden");
    }
  }

  function renderBatteriesTable(items, emptyEl, tableWrap) {
    const tbody = document.getElementById("batteriesTableBody");
    if (!items || items.length === 0) {
      tbody.innerHTML = "";
      tableWrap.classList.add("hidden");
      emptyEl.classList.remove("hidden");
      return;
    }

    emptyEl.classList.add("hidden");
    tableWrap.classList.remove("hidden");

    tbody.innerHTML = items
      .map(
        (b) => `
          <tr>
            <td>
              <div class="bm-name-cell">
                <span class="hist-station">${escapeText(b.name)}</span>
                ${b.is_demo ? '<span class="api-badge demo">Demo</span>' : ""}
              </div>
            </td>
            <td class="mono-num">${Number(b.health).toFixed(1)}%</td>
            <td class="mono-num">${Number(b.temperature).toFixed(1)} °C</td>
            <td class="mono-num">${Number(b.voltage).toFixed(1)} V</td>
            <td class="mono-num">${Number(b.current).toFixed(1)} A</td>
            <td class="mono-num">${Number(b.soc).toFixed(1)}%</td>
            <td><span class="status-pill ${statusBadgeClass(b.charging_status)}">${escapeText(b.charging_status)}</span></td>
            <td>
              <div class="bm-row-actions">
                <button type="button" class="btn btn-sm btn-outline" data-bm-view="${b.id}">View</button>
                <button type="button" class="btn btn-sm btn-outline" data-bm-edit="${b.id}">Edit</button>
                <button type="button" class="btn btn-sm btn-danger-outline" data-bm-delete="${b.id}">Delete</button>
              </div>
            </td>
          </tr>
        `
      )
      .join("");
  }

  function clearBatteryFormErrors() {
    ["errBfName", "errBfHealth", "errBfTemp", "errBfVoltage", "errBfCurrent", "errBfSoc", "errBfStatus"].forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.textContent = "";
    });
    ["bfName", "bfHealth", "bfTemp", "bfVoltage", "bfCurrent", "bfSoc", "bfStatus"].forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.removeAttribute("aria-invalid");
    });
    const serverErr = document.getElementById("bfFormServerError");
    serverErr.classList.add("hidden");
    serverErr.textContent = "";
  }

  function setFieldError(inputId, errId, msg) {
    const inp = document.getElementById(inputId);
    const err = document.getElementById(errId);
    if (inp) inp.setAttribute("aria-invalid", "true");
    if (err) err.textContent = msg;
  }

  function validateBatteryForm() {
    clearBatteryFormErrors();
    let valid = true;

    const name = (document.getElementById("bfName").value || "").trim();
    const health = Number(document.getElementById("bfHealth").value);
    const temperature = Number(document.getElementById("bfTemp").value);
    const voltage = Number(document.getElementById("bfVoltage").value);
    const current = Number(document.getElementById("bfCurrent").value);
    const soc = Number(document.getElementById("bfSoc").value);
    const charging_status = document.getElementById("bfStatus").value;
    const is_demo = document.getElementById("bfIsDemo").checked;

    if (name.length < 2 || name.length > 120) {
      setFieldError("bfName", "errBfName", "Name must be 2–120 characters.");
      valid = false;
    }
    if (document.getElementById("bfHealth").value === "" || Number.isNaN(health) || health < 0 || health > 100) {
      setFieldError("bfHealth", "errBfHealth", "Health must be between 0 and 100.");
      valid = false;
    }
    if (document.getElementById("bfTemp").value === "" || Number.isNaN(temperature) || temperature < -40 || temperature > 100) {
      setFieldError("bfTemp", "errBfTemp", "Temperature must be between -40 and 100 °C.");
      valid = false;
    }
    if (document.getElementById("bfVoltage").value === "" || Number.isNaN(voltage) || voltage <= 0 || voltage > 1500) {
      setFieldError("bfVoltage", "errBfVoltage", "Voltage must be > 0 and <= 1500 V.");
      valid = false;
    }
    if (document.getElementById("bfCurrent").value === "" || Number.isNaN(current) || current < -1500 || current > 1500) {
      setFieldError("bfCurrent", "errBfCurrent", "Current must be between -1500 and 1500 A.");
      valid = false;
    }
    if (document.getElementById("bfSoc").value === "" || Number.isNaN(soc) || soc < 0 || soc > 100) {
      setFieldError("bfSoc", "errBfSoc", "SOC must be between 0 and 100%.");
      valid = false;
    }
    if (!["charging", "discharging", "idle", "full"].includes(charging_status)) {
      setFieldError("bfStatus", "errBfStatus", "Choose a valid charging status.");
      valid = false;
    }

    return {
      valid,
      payload: { name, health, temperature, voltage, current, soc, charging_status, is_demo }
    };
  }

  function openBatteryFormModal(battery = null) {
    clearBatteryFormErrors();
    document.getElementById("bfId").value = battery ? String(battery.id) : "";
    document.getElementById("batteryFormTitle").textContent = battery ? `Edit ${battery.name}` : "Add Battery Record";
    document.getElementById("bfName").value = battery ? battery.name : "";
    document.getElementById("bfHealth").value = battery ? battery.health : "95.0";
    document.getElementById("bfTemp").value = battery ? battery.temperature : "30.0";
    document.getElementById("bfVoltage").value = battery ? battery.voltage : "396.0";
    document.getElementById("bfCurrent").value = battery ? battery.current : "25.0";
    document.getElementById("bfSoc").value = battery ? battery.soc : "75.0";
    document.getElementById("bfStatus").value = battery ? battery.charging_status : "charging";
    document.getElementById("bfIsDemo").checked = battery ? Boolean(battery.is_demo) : false;

    document.getElementById("batteryFormModal").classList.remove("hidden");
    document.body.style.overflow = "hidden";
    document.getElementById("bfName").focus();
  }

  function closeBatteryFormModal() {
    document.getElementById("batteryFormModal").classList.add("hidden");
    document.body.style.overflow = "";
  }

  async function openBatteryViewModal(id) {
    try {
      const b = await window.EVApi.getBattery(id);
      document.getElementById("bvTitle").textContent = b.name;
      document.getElementById("batteryViewContent").innerHTML = `
        <div class="op-detail-stat"><span class="meta-k">Battery Health (SoH)</span><span class="meta-v mono-num">${Number(b.health).toFixed(1)}%</span></div>
        <div class="op-detail-stat"><span class="meta-k">Degradation</span><span class="meta-v mono-num">${(100 - Number(b.health)).toFixed(1)}%</span></div>
        <div class="op-detail-stat"><span class="meta-k">Temperature</span><span class="meta-v mono-num">${Number(b.temperature).toFixed(1)} °C</span></div>
        <div class="op-detail-stat"><span class="meta-k">Voltage / Current</span><span class="meta-v mono-num">${Number(b.voltage).toFixed(1)} V • ${Number(b.current).toFixed(1)} A</span></div>
        <div class="op-detail-stat"><span class="meta-k">State of Charge</span><span class="meta-v mono-num">${Number(b.soc).toFixed(1)}%</span></div>
        <div class="op-detail-stat"><span class="meta-k">Charging Status</span><span class="meta-v">${escapeText(b.charging_status)}</span></div>
        <div class="op-detail-stat"><span class="meta-k">Data Type</span><span class="meta-v">${b.is_demo ? "Demo Record" : "User / Live Record"}</span></div>
        <div class="op-detail-stat"><span class="meta-k">Updated At</span><span class="meta-v mono-num">${new Date(b.updated_at).toLocaleString()}</span></div>
      `;
      document.getElementById("bvAskSheruBtn").dataset.batteryId = String(b.id);
      document.getElementById("batteryViewModal").classList.remove("hidden");
      document.body.style.overflow = "hidden";
    } catch (err) {
      showToast(err.message || "Failed to load battery details");
    }
  }

  function closeBatteryViewModal() {
    document.getElementById("batteryViewModal").classList.add("hidden");
    document.body.style.overflow = "";
  }

  function openDeleteConfirmModal(battery) {
    pendingDeleteBatteryId = battery.id;
    document.getElementById("dcMessage").textContent =
      `Delete "${battery.name}" from the SQLite database? This action cannot be undone.`;
    document.getElementById("deleteConfirmModal").classList.remove("hidden");
    document.body.style.overflow = "hidden";
  }

  function closeDeleteConfirmModal() {
    pendingDeleteBatteryId = null;
    document.getElementById("deleteConfirmModal").classList.add("hidden");
    document.body.style.overflow = "";
  }

  function bindBatteryManagementEvents() {
    document.getElementById("openAddBatteryBtn").addEventListener("click", () => openBatteryFormModal(null));
    document.getElementById("emptyAddBatteryBtn").addEventListener("click", () => openBatteryFormModal(null));
    document.getElementById("refreshBatteriesBtn").addEventListener("click", () => loadBatteriesFromApi(true));
    document.getElementById("retryBatteriesBtn").addEventListener("click", () => loadBatteriesFromApi(true));

    document.getElementById("batterySearchInput").addEventListener("input", () => {
      clearTimeout(searchDebounceTimer);
      searchDebounceTimer = setTimeout(() => loadBatteriesFromApi(false), 250);
    });
    document.getElementById("batteryStatusFilter").addEventListener("change", () => loadBatteriesFromApi(false));

    document.getElementById("batteriesTableBody").addEventListener("click", (e) => {
      const viewBtn = e.target.closest("[data-bm-view]");
      if (viewBtn) {
        openBatteryViewModal(Number(viewBtn.dataset.bmView));
        return;
      }
      const editBtn = e.target.closest("[data-bm-edit]");
      if (editBtn) {
        const target = savedBatteries.find((b) => String(b.id) === editBtn.dataset.bmEdit);
        if (target) openBatteryFormModal(target);
        return;
      }
      const delBtn = e.target.closest("[data-bm-delete]");
      if (delBtn) {
        const target = savedBatteries.find((b) => String(b.id) === delBtn.dataset.bmDelete);
        if (target) openDeleteConfirmModal(target);
      }
    });

    document.getElementById("closeBatteryFormBtn").addEventListener("click", closeBatteryFormModal);
    document.getElementById("cancelBatteryFormBtn").addEventListener("click", closeBatteryFormModal);
    document.getElementById("batteryFormModal").addEventListener("click", (e) => {
      if (e.target.id === "batteryFormModal") closeBatteryFormModal();
    });

    document.getElementById("batteryForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      const { valid, payload } = validateBatteryForm();
      if (!valid) return;

      const saveBtn = document.getElementById("saveBatteryBtn");
      const serverErr = document.getElementById("bfFormServerError");
      const existingId = document.getElementById("bfId").value;

      saveBtn.disabled = true;
      saveBtn.textContent = "Saving...";
      serverErr.classList.add("hidden");

      try {
        if (existingId) {
          await window.EVApi.updateBattery(Number(existingId), payload);
          showToast(`Updated "${payload.name}"`);
        } else {
          await window.EVApi.createBattery(payload);
          showToast(`Added "${payload.name}" to database`);
        }
        closeBatteryFormModal();
        await loadBatteriesFromApi(false);
      } catch (err) {
        serverErr.textContent = err.message || "Failed to save battery record.";
        serverErr.classList.remove("hidden");
      } finally {
        saveBtn.disabled = false;
        saveBtn.textContent = "Save Battery";
      }
    });

    document.getElementById("closeBatteryViewBtn").addEventListener("click", closeBatteryViewModal);
    document.getElementById("bvCloseFooterBtn").addEventListener("click", closeBatteryViewModal);
    document.getElementById("batteryViewModal").addEventListener("click", (e) => {
      if (e.target.id === "batteryViewModal") closeBatteryViewModal();
    });
    document.getElementById("bvAskSheruBtn").addEventListener("click", (e) => {
      const batId = e.currentTarget.dataset.batteryId;
      closeBatteryViewModal();
      if (window.SheruWidget) window.SheruWidget.openChat(batId);
    });

    document.getElementById("closeDeleteConfirmBtn").addEventListener("click", closeDeleteConfirmModal);
    document.getElementById("cancelDeleteBtn").addEventListener("click", closeDeleteConfirmModal);
    document.getElementById("deleteConfirmModal").addEventListener("click", (e) => {
      if (e.target.id === "deleteConfirmModal") closeDeleteConfirmModal();
    });
    document.getElementById("confirmDeleteBtn").addEventListener("click", async () => {
      if (!pendingDeleteBatteryId) return;
      const btn = document.getElementById("confirmDeleteBtn");
      btn.disabled = true;
      btn.textContent = "Deleting...";
      try {
        await window.EVApi.deleteBattery(pendingDeleteBatteryId);
        closeDeleteConfirmModal();
        showToast("Battery deleted successfully");
        await loadBatteriesFromApi(false);
      } catch (err) {
        showToast(err.message || "Failed to delete battery");
      } finally {
        btn.disabled = false;
        btn.textContent = "Delete Battery";
      }
    });

    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        if (!document.getElementById("batteryFormModal").classList.contains("hidden")) closeBatteryFormModal();
        if (!document.getElementById("batteryViewModal").classList.contains("hidden")) closeBatteryViewModal();
        if (!document.getElementById("deleteConfirmModal").classList.contains("hidden")) closeDeleteConfirmModal();
      }
    });
  }

  function init() {
    const v = getActiveVehicle();
    buildCellModules(v);
    renderDashboard();
    window.EVCharts.initOrUpdateAll(v, activeTimeframe, liveBuffers[v.id], socCurrentCache[v.id]);
    bindEvents();
    bindBatteryManagementEvents();
    if (window.SheruWidget) {
      window.SheruWidget.init();
    }

    // Kick off all API integrations in parallel via JavaScript Fetch
    syncBatteryHealthApi(v, false);
    syncChargingHistoryApi(v.id, false);
    syncAnalyticsApi(v.id);
    syncWeatherApi(false);
    syncChargingStationsApi(false);
    loadBatteriesFromApi(false);

    simTimer = setInterval(stepLiveSimulation, 2500);
  }

  document.addEventListener("DOMContentLoaded", init);
})();
