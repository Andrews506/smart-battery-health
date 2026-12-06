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
      window.EVCharts.pushLivePoint(nowLabel, Number(v.voltage.toFixed(1)), Number(v.temperature.toFixed(1)));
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
        window.EVCharts.initOrUpdateAll(v, activeTimeframe, liveBuffers[v.id]);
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
      window.EVCharts.initOrUpdateAll(v, activeTimeframe, liveBuffers[v.id]);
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

  function switchVehicle(id) {
    activeVehicleId = id;
    const v = getActiveVehicle();
    buildCellModules(v);
    renderDashboard();
    window.EVCharts.initOrUpdateAll(v, activeTimeframe, liveBuffers[v.id]);
    showToast(`Loaded telemetry for ${v.name}`);
  }

  function init() {
    const v = getActiveVehicle();
    buildCellModules(v);
    renderDashboard();
    window.EVCharts.initOrUpdateAll(v, activeTimeframe, liveBuffers[v.id]);
    bindEvents();
    simTimer = setInterval(stepLiveSimulation, 2500);
  }

  document.addEventListener("DOMContentLoaded", init);
})();
