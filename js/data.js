/**
 * Sample EV Fleet Telemetry & Battery Health Datasets
 * Used for Smart Battery Health Management for Electric Vehicles
 */

window.EV_FLEET_DATA = [
  {
    id: "ev-apex-01",
    name: "Apex EV-S Plaid",
    shortName: "Apex EV-S",
    packLabel: "82 kWh NMC Pack",
    architecture: "400V Arch • 96S4P",
    soh: 94.6,
    nominalCapacityKwh: 82.0,
    cycles: 318,
    maxCycles: 1500,
    internalResistanceMohm: 18.4,
    remainingLifeYears: 6.8,
    soc: 76,
    chargeLimit: 80,
    maxRangeKm: 505,
    mode: "fast_charge", // fast_charge | ac_charge | driving | regen | standby
    temperature: 31.4,
    coolantTemp: 26.8,
    voltage: 396.8,
    current: 148.0,
    energyAddedKwh: 19.4,
    chargeEfficiency: 96.2,
    isolationMohm: 540,
    coolingSystem: "Active Glycol Loop",
    connector: "CCS2 • Locked",
    degradationActual: [100, 99.1, 98.3, 97.4, 96.5, 95.6, 94.6],
    degradationBaseline: [100, 98.8, 97.6, 96.3, 95.1, 93.8, 92.5],
    cycleLabels: ["0", "50", "100", "150", "200", "250", "318"],
    efficiencyLabels: ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"],
    driveConsumptionKwh: [24.2, 18.6, 29.4, 21.0, 26.5, 34.8, 19.2],
    regenRecoveryKwh: [5.4, 4.1, 6.8, 4.9, 6.0, 8.2, 4.5],
    chargingCurveKw: [92, 148, 152, 145, 128, 102, 74, 52, 28, 11],
    alerts: [
      {
        id: "al-101",
        severity: "warning",
        title: "Module B4 Thermal Elevation",
        message: "Module B4 reached 36.8°C during 150kW DC fast charge. Active coolant pump ramped to 78%.",
        time: "2 mins ago",
        acknowledged: false
      },
      {
        id: "al-102",
        severity: "info",
        title: "Cell Voltage Balancing Completed",
        message: "Passive top-balancing reduced pack cell spread from 24 mV to 11 mV across 96 series groups.",
        time: "18 mins ago",
        acknowledged: false
      },
      {
        id: "al-103",
        severity: "info",
        title: "Optimal Charge Limit Active (80%)",
        message: "Daily SoC cap set to 80% to minimize cathode oxidation and extend cycle longevity.",
        time: "1 hr ago",
        acknowledged: true
      }
    ]
  },
  {
    id: "ev-volt-02",
    name: "Volt GT-R Dual Motor",
    shortName: "Volt GT-R",
    packLabel: "95 kWh 800V Pack",
    architecture: "800V Arch • 192S2P",
    soh: 97.2,
    nominalCapacityKwh: 95.0,
    cycles: 142,
    maxCycles: 1800,
    internalResistanceMohm: 14.9,
    remainingLifeYears: 8.4,
    soc: 58,
    chargeLimit: 85,
    maxRangeKm: 610,
    mode: "driving",
    temperature: 34.2,
    coolantTemp: 28.4,
    voltage: 764.2,
    current: -64.5,
    energyAddedKwh: 0.0,
    chargeEfficiency: 97.5,
    isolationMohm: 620,
    coolingSystem: "Dual-Plate Chill Loop",
    connector: "Unplugged • Drive Ready",
    degradationActual: [100, 99.6, 99.1, 98.7, 98.2, 97.7, 97.2],
    degradationBaseline: [100, 99.2, 98.5, 97.8, 97.0, 96.3, 95.5],
    cycleLabels: ["0", "25", "50", "75", "100", "125", "142"],
    efficiencyLabels: ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"],
    driveConsumptionKwh: [31.5, 27.4, 33.0, 22.8, 38.4, 41.2, 26.0],
    regenRecoveryKwh: [7.6, 6.2, 8.1, 5.4, 9.2, 10.1, 6.0],
    chargingCurveKw: [165, 245, 270, 260, 220, 175, 130, 88, 45, 18],
    alerts: [
      {
        id: "al-201",
        severity: "info",
        title: "High-Efficiency Regen Active",
        message: "Recovered 6.4 kWh during highway descent; motor inverter thermal margin nominal.",
        time: "6 mins ago",
        acknowledged: false
      },
      {
        id: "al-202",
        severity: "warning",
        title: "High Discharge Load Spike",
        message: "Sustained 49 kW draw detected during sport acceleration; pack delta remains within 13 mV.",
        time: "24 mins ago",
        acknowledged: false
      }
    ]
  },
  {
    id: "ev-eco-03",
    name: "EcoCity Urban LFP",
    shortName: "EcoCity EV",
    packLabel: "58 kWh LFP Pack",
    architecture: "400V Arch • 108S2P",
    soh: 88.4,
    nominalCapacityKwh: 58.0,
    cycles: 864,
    maxCycles: 3000,
    internalResistanceMohm: 23.8,
    remainingLifeYears: 5.5,
    soc: 24,
    chargeLimit: 90,
    maxRangeKm: 375,
    mode: "standby",
    temperature: 27.6,
    coolantTemp: 25.1,
    voltage: 356.4,
    current: -1.8,
    energyAddedKwh: 0.0,
    chargeEfficiency: 94.8,
    isolationMohm: 485,
    coolingSystem: "Passive + Fan Assist",
    connector: "Type-2 • Ready",
    degradationActual: [100, 97.9, 95.8, 93.7, 91.9, 90.1, 88.4],
    degradationBaseline: [100, 97.5, 95.0, 92.8, 90.6, 88.5, 86.4],
    cycleLabels: ["0", "150", "300", "450", "600", "750", "864"],
    efficiencyLabels: ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"],
    driveConsumptionKwh: [14.2, 16.0, 13.8, 15.1, 17.5, 12.4, 11.9],
    regenRecoveryKwh: [3.2, 3.8, 3.1, 3.5, 4.0, 2.8, 2.7],
    chargingCurveKw: [48, 72, 75, 74, 68, 56, 42, 30, 18, 8],
    alerts: [
      {
        id: "al-301",
        severity: "critical",
        title: "Low State of Charge Reserve (24%)",
        message: "Battery approaching 20% reserve threshold. Schedule AC or DC charging within next 42 km.",
        time: "4 mins ago",
        acknowledged: false
      },
      {
        id: "al-302",
        severity: "warning",
        title: "Cell Group C2 Impedance Drift",
        message: "Internal resistance in Module C2 is +3.2 mΩ above pack median. Recommend full 100% LFP calibration.",
        time: "2 hrs ago",
        acknowledged: false
      }
    ]
  }
];

window.TIMEFRAME_SERIES = {
  live: {
    labels: ["-25s", "-20s", "-15s", "-10s", "-5s", "Now"],
    voltageDelta: [-1.4, -0.9, -0.5, -0.2, 0.1, 0],
    tempDelta: [-0.5, -0.4, -0.3, -0.2, -0.1, 0]
  },
  "24h": {
    labels: ["00:00", "04:00", "08:00", "12:00", "16:00", "20:00", "Now"],
    voltageDelta: [-18.2, -14.5, -9.0, -12.4, -5.2, -2.1, 0],
    tempDelta: [-6.8, -7.2, -4.1, -1.5, 1.2, -0.6, 0]
  },
  "7d": {
    labels: ["Day 1", "Day 2", "Day 3", "Day 4", "Day 5", "Day 6", "Today"],
    voltageDelta: [-12.0, -8.4, -15.2, -6.5, -3.8, -1.9, 0],
    tempDelta: [-3.4, -2.1, 0.8, -1.2, 1.9, 0.4, 0]
  }
};
