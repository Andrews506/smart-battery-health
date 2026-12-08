/**
 * Chart.js Visualizations for VoltPulse EV BMS Dashboard
 */

window.EVCharts = (function () {
  const instances = {};

  function getPalette() {
    const isLight = document.documentElement.getAttribute("data-theme") === "light";
    return {
      grid: isLight ? "rgba(15, 23, 42, 0.08)" : "rgba(148, 163, 184, 0.12)",
      tick: isLight ? "#475569" : "#94a3b8",
      tooltipBg: isLight ? "#0f172a" : "#0b1220",
      cyan: isLight ? "#0284c7" : "#00e5ff",
      cyanFill: isLight ? "rgba(2, 132, 199, 0.14)" : "rgba(0, 229, 255, 0.16)",
      emerald: isLight ? "#059669" : "#10b981",
      emeraldFill: isLight ? "rgba(5, 150, 105, 0.16)" : "rgba(16, 185, 129, 0.22)",
      amber: isLight ? "#d97706" : "#f59e0b",
      amberFill: isLight ? "rgba(217, 119, 6, 0.12)" : "rgba(245, 158, 11, 0.14)",
      indigo: "#818cf8"
    };
  }

  function commonOptions(palette) {
    return {
      responsive: true,
      maintainAspectRatio: false,
      interaction: {
        mode: "index",
        intersect: false
      },
      plugins: {
        legend: {
          labels: {
            color: palette.tick,
            boxWidth: 10,
            usePointStyle: true,
            font: { family: "'Plus Jakarta Sans', sans-serif", size: 11, weight: "600" }
          }
        },
        tooltip: {
          backgroundColor: palette.tooltipBg,
          titleColor: "#f8fafc",
          bodyColor: "#cbd5e1",
          borderColor: "rgba(0, 229, 255, 0.28)",
          borderWidth: 1,
          padding: 10,
          cornerRadius: 8
        }
      },
      scales: {
        x: {
          grid: { color: palette.grid },
          ticks: { color: palette.tick, font: { family: "'JetBrains Mono', monospace", size: 10 } }
        },
        y: {
          grid: { color: palette.grid },
          ticks: { color: palette.tick, font: { family: "'JetBrains Mono', monospace", size: 10 } }
        }
      }
    };
  }

  function initOrUpdateAll(vehicle, timeframe, liveBuffer, socCurrentSeries) {
    if (typeof Chart === "undefined") {
      return;
    }
    const palette = getPalette();

    renderVoltageTempChart(vehicle, timeframe, liveBuffer, palette);
    renderSocCurrentChart(vehicle, socCurrentSeries, palette);
    renderSohDegradationChart(vehicle, palette);
    renderEnergyEfficiencyChart(vehicle, palette);
    renderChargingCurveChart(vehicle, palette);
  }

  function renderVoltageTempChart(vehicle, timeframe, liveBuffer, palette) {
    const ctx = document.getElementById("voltageTempChart");
    if (!ctx) return;

    let labels;
    let voltages;
    let temps;

    if (timeframe === "live" && liveBuffer && liveBuffer.labels.length > 0) {
      labels = [...liveBuffer.labels];
      voltages = [...liveBuffer.voltages];
      temps = [...liveBuffer.temps];
    } else {
      const series = window.TIMEFRAME_SERIES[timeframe] || window.TIMEFRAME_SERIES["24h"];
      labels = [...series.labels];
      voltages = series.voltageDelta.map((d) => Number((vehicle.voltage + d).toFixed(1)));
      temps = series.tempDelta.map((d) => Number((vehicle.temperature + d).toFixed(1)));
    }

    if (instances.voltageTemp) {
      instances.voltageTemp.destroy();
    }

    const baseOpts = commonOptions(palette);
    instances.voltageTemp = new Chart(ctx, {
      type: "line",
      data: {
        labels,
        datasets: [
          {
            label: "Pack Voltage (V)",
            data: voltages,
            borderColor: palette.cyan,
            backgroundColor: palette.cyanFill,
            borderWidth: 2.4,
            fill: true,
            tension: 0.35,
            pointRadius: 3,
            pointHoverRadius: 5,
            yAxisID: "y"
          },
          {
            label: "Pack Temp (°C)",
            data: temps,
            borderColor: palette.amber,
            backgroundColor: palette.amberFill,
            borderWidth: 2.2,
            fill: true,
            tension: 0.35,
            pointRadius: 3,
            pointHoverRadius: 5,
            yAxisID: "y1"
          }
        ]
      },
      options: {
        ...baseOpts,
        plugins: {
          ...baseOpts.plugins,
          legend: { display: false }
        },
        scales: {
          x: baseOpts.scales.x,
          y: {
            type: "linear",
            position: "left",
            grid: { color: palette.grid },
            ticks: {
              color: palette.cyan,
              font: { family: "'JetBrains Mono', monospace", size: 10 },
              callback: (v) => `${v}V`
            }
          },
          y1: {
            type: "linear",
            position: "right",
            grid: { drawOnChartArea: false },
            ticks: {
              color: palette.amber,
              font: { family: "'JetBrains Mono', monospace", size: 10 },
              callback: (v) => `${v}°C`
            }
          }
        }
      }
    });
  }

  function renderSohDegradationChart(vehicle, palette) {
    const ctx = document.getElementById("sohDegradationChart");
    if (!ctx) return;

    if (instances.sohDegradation) {
      instances.sohDegradation.destroy();
    }

    const baseOpts = commonOptions(palette);
    instances.sohDegradation = new Chart(ctx, {
      type: "line",
      data: {
        labels: vehicle.cycleLabels.map((c) => `${c} cyc`),
        datasets: [
          {
            label: "Actual Pack SoH (%)",
            data: vehicle.degradationActual,
            borderColor: palette.emerald,
            backgroundColor: palette.emeraldFill,
            borderWidth: 2.5,
            fill: true,
            tension: 0.3,
            pointRadius: 3.5
          },
          {
            label: "OEM Expected Baseline (%)",
            data: vehicle.degradationBaseline,
            borderColor: palette.indigo,
            borderDash: [6, 5],
            borderWidth: 2,
            fill: false,
            tension: 0.3,
            pointRadius: 2.5
          }
        ]
      },
      options: {
        ...baseOpts,
        scales: {
          ...baseOpts.scales,
          y: {
            ...baseOpts.scales.y,
            suggestedMin: 82,
            suggestedMax: 101,
            ticks: {
              ...baseOpts.scales.y.ticks,
              callback: (v) => `${v}%`
            }
          }
        }
      }
    });
  }

  function renderEnergyEfficiencyChart(vehicle, palette) {
    const ctx = document.getElementById("energyEfficiencyChart");
    if (!ctx) return;

    if (instances.energyEfficiency) {
      instances.energyEfficiency.destroy();
    }

    const baseOpts = commonOptions(palette);
    instances.energyEfficiency = new Chart(ctx, {
      type: "bar",
      data: {
        labels: vehicle.efficiencyLabels,
        datasets: [
          {
            label: "Drive Consumption (kWh)",
            data: vehicle.driveConsumptionKwh,
            backgroundColor: palette.cyan,
            borderRadius: 6,
            barPercentage: 0.68
          },
          {
            label: "Regen Recovered (kWh)",
            data: vehicle.regenRecoveryKwh,
            backgroundColor: palette.emerald,
            borderRadius: 6,
            barPercentage: 0.68
          }
        ]
      },
      options: {
        ...baseOpts,
        scales: {
          ...baseOpts.scales,
          y: {
            ...baseOpts.scales.y,
            ticks: {
              ...baseOpts.scales.y.ticks,
              callback: (v) => `${v} kWh`
            }
          }
        }
      }
    });
  }

  function renderChargingCurveChart(vehicle, palette) {
    const ctx = document.getElementById("chargingCurveChart");
    if (!ctx) return;

    if (instances.chargingCurve) {
      instances.chargingCurve.destroy();
    }

    const socSteps = ["10%", "20%", "30%", "40%", "50%", "60%", "70%", "80%", "90%", "100%"];
    const baseOpts = commonOptions(palette);
    instances.chargingCurve = new Chart(ctx, {
      type: "line",
      data: {
        labels: socSteps,
        datasets: [
          {
            label: "Charge Power (kW)",
            data: vehicle.chargingCurveKw,
            borderColor: palette.cyan,
            backgroundColor: palette.cyanFill,
            borderWidth: 2.5,
            fill: true,
            tension: 0.38,
            pointRadius: 3.5
          }
        ]
      },
      options: {
        ...baseOpts,
        scales: {
          ...baseOpts.scales,
          y: {
            ...baseOpts.scales.y,
            beginAtZero: true,
            ticks: {
              ...baseOpts.scales.y.ticks,
              callback: (v) => `${v} kW`
            }
          }
        }
      }
    });
  }

  function renderSocCurrentChart(vehicle, socCurrentSeries, palette) {
    const ctx = document.getElementById("socCurrentChart");
    if (!ctx) return;

    const labels = (socCurrentSeries && socCurrentSeries.labels) ? [...socCurrentSeries.labels] : ["-25m", "-20m", "-15m", "-10m", "-5m", "Now"];
    const socData = (socCurrentSeries && socCurrentSeries.soc) ? [...socCurrentSeries.soc] : [vehicle.soc - 4, vehicle.soc - 3, vehicle.soc - 2, vehicle.soc - 1, vehicle.soc, vehicle.soc];
    const currentData = (socCurrentSeries && socCurrentSeries.current) ? [...socCurrentSeries.current] : [vehicle.current, vehicle.current, vehicle.current, vehicle.current, vehicle.current, vehicle.current];

    if (instances.socCurrent) {
      instances.socCurrent.destroy();
    }

    const baseOpts = commonOptions(palette);
    instances.socCurrent = new Chart(ctx, {
      type: "line",
      data: {
        labels,
        datasets: [
          {
            label: "State of Charge (%)",
            data: socData,
            borderColor: palette.emerald,
            backgroundColor: palette.emeraldFill,
            borderWidth: 2.4,
            fill: true,
            tension: 0.35,
            pointRadius: 3,
            yAxisID: "y"
          },
          {
            label: "Pack Current (A)",
            data: currentData,
            borderColor: palette.indigo,
            backgroundColor: "rgba(129, 140, 248, 0.14)",
            borderWidth: 2.2,
            fill: false,
            tension: 0.35,
            pointRadius: 3,
            yAxisID: "y1"
          }
        ]
      },
      options: {
        ...baseOpts,
        scales: {
          x: baseOpts.scales.x,
          y: {
            type: "linear",
            position: "left",
            min: 0,
            max: 100,
            grid: { color: palette.grid },
            ticks: {
              color: palette.emerald,
              font: { family: "'JetBrains Mono', monospace", size: 10 },
              callback: (v) => `${v}%`
            }
          },
          y1: {
            type: "linear",
            position: "right",
            grid: { drawOnChartArea: false },
            ticks: {
              color: palette.indigo,
              font: { family: "'JetBrains Mono', monospace", size: 10 },
              callback: (v) => `${v}A`
            }
          }
        }
      }
    });
  }

  function pushLivePoint(label, voltage, temp, soc, current) {
    const chart = instances.voltageTemp;
    if (chart) {
      chart.data.labels.push(label);
      chart.data.datasets[0].data.push(voltage);
      chart.data.datasets[1].data.push(temp);
      if (chart.data.labels.length > 10) {
        chart.data.labels.shift();
        chart.data.datasets[0].data.shift();
        chart.data.datasets[1].data.shift();
      }
      chart.update("none");
    }

    const scChart = instances.socCurrent;
    if (scChart && typeof soc === "number" && typeof current === "number") {
      scChart.data.labels.push(label);
      scChart.data.datasets[0].data.push(Number(soc.toFixed(1)));
      scChart.data.datasets[1].data.push(Number(current.toFixed(1)));
      if (scChart.data.labels.length > 10) {
        scChart.data.labels.shift();
        scChart.data.datasets[0].data.shift();
        scChart.data.datasets[1].data.shift();
      }
      scChart.update("none");
    }
  }

  return {
    initOrUpdateAll,
    pushLivePoint
  };
})();
