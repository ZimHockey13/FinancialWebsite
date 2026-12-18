/* ============================================================================
   CONFIGURATION & CONSTANTS
   ============================================================================ */
const POSITION_TYPES = [
  { key: "foundation", label: "Foundation", color: "#3b82f6" },
  { key: "growth", label: "Growth", color: "#10b981" },
  { key: "risk", label: "Risk", color: "#ef4444" },
  { key: "storeOfValue", label: "Store of Value", color: "#f59e0b" },
  { key: "valueStocks", label: "Value Stocks", color: "#8b5cf6" },
  { key: "cash", label: "Cash", color: "#64748b", isRemainder: true },
];

const NON_CASH_POSITIONS = POSITION_TYPES.filter((p) => !p.isRemainder);

const TICKER_COLORS = [
  "#3b82f6", "#10b981", "#f59e0b", "#8b5cf6", "#ec4899",
  "#06b6d4", "#f97316", "#84cc16", "#6366f1", "#14b8a6",
];

const DEFAULT_STATE = {
  version: 1,
  plan: {
    foundation: 30,
    growth: 25,
    risk: 10,
    storeOfValue: 10,
    valueStocks: 15,
    // cash is always derived: 100 - sum(others)
  },
  assets: {
    foundation: { defaultTicker: null, tickers: [] },
    growth: { defaultTicker: null, tickers: [] },
    risk: { defaultTicker: null, tickers: [] },
    storeOfValue: { defaultTicker: null, tickers: [] },
    valueStocks: { defaultTicker: null, tickers: [] },
  },
  ui: {
    selectedPosition: "foundation",
  },
};

/* ============================================================================
   STORAGE SERVICE (Swap this module later for Supabase/Firebase sync)
   ============================================================================ */
const StorageService = {
  KEY: "portfolio_planner_state_v1",

  load() {
    try {
      const raw = localStorage.getItem(this.KEY);
      if (!raw) return structuredClone(DEFAULT_STATE);
      const parsed = JSON.parse(raw);
      return this.mergeWithDefaults(parsed);
    } catch (err) {
      console.warn("Failed to load saved state; using defaults.", err);
      return structuredClone(DEFAULT_STATE);
    }
  },

  save(state) {
    try {
      localStorage.setItem(this.KEY, JSON.stringify(state));
    } catch (err) {
      console.error("Failed to persist state:", err);
    }
  },

  mergeWithDefaults(saved) {
    const base = structuredClone(DEFAULT_STATE);
    if (saved.plan) Object.assign(base.plan, saved.plan);
    if (saved.assets) {
      for (const pos of NON_CASH_POSITIONS) {
        if (saved.assets[pos.key]) {
          base.assets[pos.key] = saved.assets[pos.key];
        }
      }
    }
    if (saved.ui?.selectedPosition && base.assets[saved.ui.selectedPosition]) {
      base.ui.selectedPosition = saved.ui.selectedPosition;
    }
    return base;
  },
};

/* ============================================================================
   APP STATE & CHART INSTANCES
   ============================================================================ */
let state = StorageService.load();
let planChart = null;
let assetsChart = null;

/* ============================================================================
   HELPERS
   ============================================================================ */
function getCashAllocation() {
  const sum = NON_CASH_POSITIONS.reduce((acc, p) => acc + (state.plan[p.key] || 0), 0);
  return Math.max(0, 100 - sum);
}

function getTickerColor(index) {
  return TICKER_COLORS[index % TICKER_COLORS.length];
}

function createDonutChart(canvasEl, labels, data, colors) {
  return new Chart(canvasEl, {
    type: "doughnut",
    data: {
      labels,
      datasets: [
        {
          data,
          backgroundColor: colors,
          borderColor: "#1e293b",
          borderWidth: 2,
          hoverOffset: 6,
        },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: true,
      cutout: "62%",
      plugins: {
        legend: {
          position: "bottom",
          labels: {
            color: "#cbd5e1",
            padding: 14,
            usePointStyle: true,
            pointStyle: "circle",
          },
        },
        tooltip: {
          callbacks: {
            label: (ctx) => ` ${ctx.label}: ${ctx.parsed}%`,
          },
        },
      },
    },
  });
}

/* ============================================================================
   ROUTING (Hash-based SPA)
   ============================================================================ */
const VALID_STAGES = ["plan", "assets", "stage3"];

function handleRoute() {
  const hash = window.location.hash.replace("#", "") || "plan";
  const activeStage = VALID_STAGES.includes(hash) ? hash : "plan";

  document.querySelectorAll(".stage-view").forEach((el) => el.classList.add("hidden"));
  document.getElementById(`stage-${activeStage}`).classList.remove("hidden");

  document.querySelectorAll(".nav-link").forEach((link) => {
    link.classList.toggle("active", link.dataset.stage === activeStage);
  });

  if (activeStage === "plan") {
    updatePlanChart();
  } else if (activeStage === "assets") {
    renderAssetsStage();
  }
}

/* ============================================================================
   STAGE 1: THE PLAN
   ============================================================================ */
function renderPlanSliders() {
  const container = document.getElementById("plan-sliders");
  container.innerHTML = "";

  POSITION_TYPES.forEach((pos) => {
    const isCash = Boolean(pos.isRemainder);
    const value = isCash ? getCashAllocation() : state.plan[pos.key];

    const row = document.createElement("div");
    row.className = `slider-row${isCash ? " is-default" : ""}`;

    row.innerHTML = `
      <div class="slider-row-top">
        <span class="slider-label-group">
          <span class="color-dot" style="background:${pos.color}"></span>
          <span>${pos.label}${isCash ? " (Auto Remainder)" : ""}</span>
        </span>
        <span class="slider-value" id="plan-val-${pos.key}">${value}%</span>
      </div>
      <input
        type="range"
        id="plan-slider-${pos.key}"
        min="0"
        max="100"
        step="1"
        value="${value}"
        ${isCash ? "disabled" : ""}
      />
    `;

    container.appendChild(row);

    if (!isCash) {
      const slider = row.querySelector("input");
      slider.addEventListener("input", (e) => {
        onPlanSliderChange(pos.key, parseInt(e.target.value, 10), slider);
      });
    }
  });
}

function onPlanSliderChange(key, requestedVal, sliderEl) {
  const otherSum = NON_CASH_POSITIONS
    .filter((p) => p.key !== key)
    .reduce((acc, p) => acc + (state.plan[p.key] || 0), 0);

  const maxAllowed = 100 - otherSum;
  const clamped = Math.max(0, Math.min(requestedVal, maxAllowed));

  state.plan[key] = clamped;
  sliderEl.value = clamped;
  document.getElementById(`plan-val-${key}`).textContent = `${clamped}%`;

  const cash = getCashAllocation();
  document.getElementById("plan-slider-cash").value = cash;
  document.getElementById("plan-val-cash").textContent = `${cash}%`;

  updatePlanChart("none");
  StorageService.save(state);
}

function updatePlanChart(mode) {
  const labels = POSITION_TYPES.map((p) => p.label);
  const data = POSITION_TYPES.map((p) => (p.isRemainder ? getCashAllocation() : state.plan[p.key]));
  const colors = POSITION_TYPES.map((p) => p.color);

  if (!planChart) {
    planChart = createDonutChart(document.getElementById("plan-chart"), labels, data, colors);
  } else {
    planChart.data.labels = labels;
    planChart.data.datasets[0].data = data;
    planChart.update(mode);
  }
}

/* ============================================================================
   STAGE 2: ASSETS BY POSITION TYPE
   ============================================================================ */
function initPositionDropdown() {
  const select = document.getElementById("position-select");
  select.innerHTML = "";

  NON_CASH_POSITIONS.forEach((pos) => {
    const opt = document.createElement("option");
    opt.value = pos.key;
    opt.textContent = pos.label;
    select.appendChild(opt);
  });

  select.value = state.ui.selectedPosition;
  select.addEventListener("change", (e) => {
    state.ui.selectedPosition = e.target.value;
    StorageService.save(state);
    clearTickerError();
    renderAssetsStage();
  });
}

function getActiveAssetGroup() {
  return state.assets[state.ui.selectedPosition];
}

function recalcDefaultTicker(group) {
  if (!group.tickers.length) {
    group.defaultTicker = null;
    return;
  }

  // Ensure a valid default ticker exists
  if (!group.tickers.some((t) => t.symbol === group.defaultTicker)) {
    group.defaultTicker = group.tickers[0].symbol;
  }

  const nonDefaultSum = group.tickers
    .filter((t) => t.symbol !== group.defaultTicker)
    .reduce((acc, t) => acc + t.allocation, 0);

  const defObj = group.tickers.find((t) => t.symbol === group.defaultTicker);
  defObj.allocation = Math.max(0, 100 - nonDefaultSum);
}

function renderAssetsStage() {
  const posMeta = NON_CASH_POSITIONS.find((p) => p.key === state.ui.selectedPosition);
  const group = getActiveAssetGroup();
  recalcDefaultTicker(group);

  document.getElementById("assets-panel-title").textContent = `${posMeta.label} Tickers`;
  document.getElementById("assets-plan-weight").textContent =
    `Plan Weight: ${state.plan[posMeta.key]}%`;

  const container = document.getElementById("assets-sliders");
  container.innerHTML = "";

  if (!group.tickers.length) {
    container.innerHTML = `
      <div class="empty-state">
        No tickers in <strong>${posMeta.label}</strong> yet. Add a ticker above to begin.
      </div>
    `;
    updateAssetsChart();
    return;
  }

  group.tickers.forEach((ticker, idx) => {
    const isDefault = ticker.symbol === group.defaultTicker;
    const color = getTickerColor(idx);

    const row = document.createElement("div");
    row.className = `slider-row${isDefault ? " is-default" : ""}`;

    row.innerHTML = `
      <div class="slider-row-top">
        <span class="slider-label-group">
          <span class="color-dot" style="background:${color}"></span>
          <span>${ticker.symbol}</span>
        </span>
        <div class="ticker-actions">
          <label class="default-radio-label" title="Absorbs remaining % to equal 100%">
            <input
              type="radio"
              name="default-ticker"
              value="${ticker.symbol}"
              ${isDefault ? "checked" : ""}
            />
            Default
          </label>
          <span class="slider-value" id="asset-val-${ticker.symbol}">${ticker.allocation}%</span>
          <button type="button" class="btn-delete" title="Remove ${ticker.symbol}">&times;</button>
        </div>
      </div>
      <input
        type="range"
        id="asset-slider-${ticker.symbol}"
        min="0"
        max="100"
        step="1"
        value="${ticker.allocation}"
        ${isDefault ? "disabled" : ""}
      />
    `;

    // Slider input handler (non-default only)
    const slider = row.querySelector('input[type="range"]');
    if (!isDefault) {
      slider.addEventListener("input", (e) => {
        onAssetSliderChange(ticker.symbol, parseInt(e.target.value, 10), slider);
      });
    }

    // Default radio change handler
    row.querySelector('input[type="radio"]').addEventListener("change", () => {
      group.defaultTicker = ticker.symbol;
      recalcDefaultTicker(group);
      StorageService.save(state);
      renderAssetsStage();
    });

    // Delete button handler
    row.querySelector(".btn-delete").addEventListener("click", () => {
      group.tickers = group.tickers.filter((t) => t.symbol !== ticker.symbol);
      recalcDefaultTicker(group);
      StorageService.save(state);
      renderAssetsStage();
    });

    container.appendChild(row);
  });

  updateAssetsChart();
}

function onAssetSliderChange(symbol, requestedVal, sliderEl) {
  const group = getActiveAssetGroup();
  const otherNonDefaultSum = group.tickers
    .filter((t) => t.symbol !== symbol && t.symbol !== group.defaultTicker)
    .reduce((acc, t) => acc + t.allocation, 0);

  const maxAllowed = 100 - otherNonDefaultSum;
  const clamped = Math.max(0, Math.min(requestedVal, maxAllowed));

  const target = group.tickers.find((t) => t.symbol === symbol);
  target.allocation = clamped;

  sliderEl.value = clamped;
  document.getElementById(`asset-val-${symbol}`).textContent = `${clamped}%`;

  recalcDefaultTicker(group);
  const defObj = group.tickers.find((t) => t.symbol === group.defaultTicker);
  if (defObj) {
    document.getElementById(`asset-slider-${defObj.symbol}`).value = defObj.allocation;
    document.getElementById(`asset-val-${defObj.symbol}`).textContent = `${defObj.allocation}%`;
  }

  updateAssetsChart("none");
  StorageService.save(state);
}

function updateAssetsChart(mode) {
  const group = getActiveAssetGroup();
  const captionEl = document.getElementById("assets-chart-caption");

  let labels, data, colors;
  if (!group.tickers.length) {
    labels = ["Unallocated"];
    data = [100];
    colors = ["#334155"];
    captionEl.textContent = "Add a ticker to allocate this position";
  } else {
    labels = group.tickers.map((t) => t.symbol);
    data = group.tickers.map((t) => t.allocation);
    colors = group.tickers.map((_, i) => getTickerColor(i));
    captionEl.textContent = "Position Total: 100%";
  }

  if (!assetsChart) {
    assetsChart = createDonutChart(document.getElementById("assets-chart"), labels, data, colors);
  } else {
    assetsChart.data.labels = labels;
    assetsChart.data.datasets[0].data = data;
    assetsChart.data.datasets[0].backgroundColor = colors;
    assetsChart.update(mode);
  }
}

function showTickerError(msg) {
  const el = document.getElementById("ticker-error");
  el.textContent = msg;
  el.classList.remove("hidden");
}

function clearTickerError() {
  document.getElementById("ticker-error").classList.add("hidden");
}

/* ============================================================================
   EVENT LISTENERS & INITIALIZATION
   ============================================================================ */
function initEvents() {
  window.addEventListener("hashchange", handleRoute);

  // Stage 1 Reset
  document.getElementById("reset-plan-btn").addEventListener("click", () => {
    state.plan = structuredClone(DEFAULT_STATE.plan);
    StorageService.save(state);
    renderPlanSliders();
    updatePlanChart();
  });

  // Stage 2 Add Ticker
  document.getElementById("add-ticker-form").addEventListener("submit", (e) => {
    e.preventDefault();
    clearTickerError();

    const input = document.getElementById("ticker-input");
    const symbol = input.value.trim().toUpperCase().replace(/[^A-Z0-9.\-]/g, "");

    if (!symbol) {
      showTickerError("Please enter a valid ticker symbol.");
      return;
    }

    const group = getActiveAssetGroup();
    if (group.tickers.some((t) => t.symbol === symbol)) {
      showTickerError(`${symbol} is already in this position type.`);
      return;
    }

    const isFirst = group.tickers.length === 0;
    group.tickers.push({ symbol, allocation: isFirst ? 100 : 0 });
    if (isFirst) group.defaultTicker = symbol;

    input.value = "";
    recalcDefaultTicker(group);
    StorageService.save(state);
    renderAssetsStage();
  });

  // Export JSON
  document.getElementById("export-btn").addEventListener("click", () => {
    const blob = new Blob([JSON.stringify(state, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "portfolio-plan-backup.json";
    a.click();
    URL.revokeObjectURL(url);
  });

  // Import JSON
  document.getElementById("import-input").addEventListener("change", (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const imported = JSON.parse(reader.result);
        state = StorageService.mergeWithDefaults(imported);
        StorageService.save(state);
        renderPlanSliders();
        updatePlanChart();
        document.getElementById("position-select").value = state.ui.selectedPosition;
        renderAssetsStage();
      } catch {
        alert("Invalid JSON backup file.");
      }
      e.target.value = "";
    };
    reader.readAsText(file);
  });
}

document.addEventListener("DOMContentLoaded", () => {
  initPositionDropdown();
  renderPlanSliders();
  initEvents();
  handleRoute();
});