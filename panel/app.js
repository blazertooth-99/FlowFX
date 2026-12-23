import {
  getBridgeStatus,
  applyPresetToTimeline,
  fetchMacroSource,
} from "/bridge/workflow_integration.js";

const state = {
  manifest: null,
  activeModule: "transition",
  activeCategory: "All",
  search: "",
  selectedId: null,
  bridge: null,
};

const els = {
  bridgeDot: document.getElementById("bridge-dot"),
  bridgeLabel: document.getElementById("bridge-label"),
  tabs: document.getElementById("module-tabs"),
  toolbar: document.getElementById("library-toolbar"),
  searchInput: document.getElementById("search-input"),
  categoryChips: document.getElementById("category-chips"),
  loadingState: document.getElementById("loading-state"),
  errorState: document.getElementById("error-state"),
  emptyState: document.getElementById("empty-state"),
  emptyMessage: document.getElementById("empty-message"),
  resetFiltersBtn: document.getElementById("reset-filters-btn"),
  presetGrid: document.getElementById("preset-grid"),
  phase2Panel: document.getElementById("phase2-panel"),
  phase3Panel: document.getElementById("phase3-panel"),
  inspector: document.getElementById("inspector"),
  inspTitle: document.getElementById("insp-title"),
  inspRef: document.getElementById("insp-ref"),
  inspPlayhead: document.getElementById("insp-playhead"),
  durationSlider: document.getElementById("duration-slider"),
  durationValue: document.getElementById("duration-value"),
  syncSfxToggle: document.getElementById("sync-sfx-toggle"),
  syncSfxText: document.getElementById("sync-sfx-text"),
  viewMacroBtn: document.getElementById("view-macro-btn"),
  applyBtn: document.getElementById("apply-btn"),
  activityBar: document.getElementById("activity-bar"),
  macroModal: document.getElementById("macro-modal"),
  macroModalTitle: document.getElementById("macro-modal-title"),
  macroCode: document.getElementById("macro-code"),
  macroPath: document.getElementById("macro-path"),
  closeModalBtn: document.getElementById("close-modal-btn"),
  copyMacroBtn: document.getElementById("copy-macro-btn"),
};

function getModuleItems() {
  if (!state.manifest) return [];
  return state.manifest.items.filter((i) => i.module === state.activeModule);
}

function getFilteredItems() {
  const q = state.search.trim().toLowerCase();
  return getModuleItems().filter((item) => {
    const matchCat = state.activeCategory === "All" || item.category === state.activeCategory;
    const matchSearch =
      !q ||
      item.name.toLowerCase().includes(q) ||
      item.category.toLowerCase().includes(q) ||
      (item.capcutReference || "").toLowerCase().includes(q);
    return matchCat && matchSearch;
  });
}

function getSelectedItem() {
  if (!state.manifest || !state.selectedId) return null;
  return state.manifest.items.find((i) => i.id === state.selectedId) || null;
}

function renderCategories() {
  const items = getModuleItems();
  const categories = ["All", ...new Set(items.map((i) => i.category))];
  if (!categories.includes(state.activeCategory)) {
    state.activeCategory = "All";
  }

  els.categoryChips.innerHTML = "";
  for (const cat of categories) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = `chip-btn${cat === state.activeCategory ? " active" : ""}`;
    btn.textContent = cat;
    btn.addEventListener("click", () => {
      state.activeCategory = cat;
      render();
    });
    els.categoryChips.appendChild(btn);
  }
}

function renderInspector() {
  const item = getSelectedItem();
  if (!item) {
    els.inspTitle.textContent = "Select a preset";
    els.inspRef.textContent = "Pick any card above to inspect and apply.";
    els.viewMacroBtn.disabled = true;
    els.applyBtn.disabled = true;
    return;
  }

  els.inspTitle.textContent = item.name;
  els.inspRef.textContent = `${item.capcutReference} | ${item.format}`;
  els.durationSlider.value = String(item.defaultDurationSec ?? 0.45);
  els.durationValue.textContent = `${Number(els.durationSlider.value).toFixed(2)}s`;

  if (item.defaultSfx) {
    els.syncSfxToggle.disabled = false;
    els.syncSfxText.textContent = `Sync ${item.defaultSfx}`;
  } else if (item.blendMode) {
    els.syncSfxToggle.disabled = true;
    els.syncSfxText.textContent = `Blend: ${item.blendMode}`;
  } else {
    els.syncSfxToggle.disabled = true;
    els.syncSfxText.textContent = "No bundled SFX";
  }

  els.viewMacroBtn.disabled = item.format !== ".setting";
  els.applyBtn.disabled = false;
}

function render() {
  const isPhase2 = state.activeModule === "caption";
  const isPhase3 = state.activeModule === "roto";
  const isRoadmap = isPhase2 || isPhase3;

  els.toolbar.hidden = isRoadmap;
  els.inspector.hidden = isRoadmap;
  els.phase2Panel.hidden = !isPhase2;
  els.phase3Panel.hidden = !isPhase3;

  if (isRoadmap) {
    els.presetGrid.innerHTML = "";
    els.emptyState.hidden = true;
    return;
  }

  renderCategories();
  const items = getFilteredItems();

  if (items.length === 0) {
    els.presetGrid.innerHTML = "";
    els.emptyState.hidden = false;
    if (state.activeModule === "overlay" || state.activeModule === "sfx") {
      els.emptyMessage.textContent =
        state.activeModule === "overlay"
          ? "No overlay files indexed yet. Drop royalty-free .mp4/.mov clips in library/overlays/ and run npm run generate."
          : "No SFX files indexed yet. Drop royalty-free .wav/.mp3 files in library/sfx/ and run npm run generate.";
      els.resetFiltersBtn.hidden = !state.search && state.activeCategory === "All";
    } else {
      els.emptyMessage.textContent = "No presets match your current search or category.";
      els.resetFiltersBtn.hidden = false;
    }
    state.selectedId = null;
    renderInspector();
    return;
  }

  els.emptyState.hidden = true;
  if (!items.some((i) => i.id === state.selectedId)) {
    state.selectedId = items[0].id;
  }

  els.presetGrid.innerHTML = "";
  for (const item of items) {
    const card = document.createElement("button");
    card.type = "button";
    card.className = `preset-card${item.id === state.selectedId ? " selected" : ""}`;
    card.setAttribute("aria-pressed", String(item.id === state.selectedId));
    card.innerHTML = `
      <div class="preview-stage">
        <div class="preview-clip anim-${item.previewAnim || "pull-in"}">CLIP</div>
      </div>
      <div class="card-title">${item.name}</div>
      <div class="card-meta">
        <span>${item.category} · ${item.format}</span>
        <span class="card-dur">${Number(item.defaultDurationSec).toFixed(2)}s</span>
      </div>
    `;
    card.addEventListener("click", () => {
      state.selectedId = item.id;
      render();
    });
    els.presetGrid.appendChild(card);
  }

  renderInspector();
}

async function init() {
  els.loadingState.hidden = false;
  els.errorState.hidden = true;

  try {
    const [status, manifestRes] = await Promise.all([
      getBridgeStatus(),
      fetch("/library/manifest.json"),
    ]);

    state.bridge = status;
    els.bridgeDot.classList.toggle("connected", Boolean(status.connected));
    els.bridgeLabel.textContent = status.connected
      ? `Resolve ${status.version || "Studio"} Connected`
      : "Preview Mode (Offline)";
    els.inspPlayhead.textContent = `${status.playhead || "00:01:14:08"} | V2`;

    if (!manifestRes.ok) {
      throw new Error("library/manifest.json not found. Run `npm run generate` first.");
    }
    state.manifest = await manifestRes.json();
    els.loadingState.hidden = true;
    els.activityBar.textContent = `Loaded ${state.manifest.items.length} local items | Offline ready`;
    render();
  } catch (err) {
    els.loadingState.hidden = true;
    els.errorState.hidden = false;
    els.errorState.textContent = `Startup error: ${err.message}`;
  }
}

// Module tab switching
els.tabs.addEventListener("click", (e) => {
  const btn = e.target.closest(".tab-btn");
  if (!btn) return;
  for (const t of els.tabs.querySelectorAll(".tab-btn")) {
    t.setAttribute("aria-selected", String(t === btn));
  }
  state.activeModule = btn.dataset.module;
  state.activeCategory = "All";
  state.search = "";
  els.searchInput.value = "";
  render();
});

els.searchInput.addEventListener("input", (e) => {
  state.search = e.target.value;
  render();
});

els.resetFiltersBtn.addEventListener("click", () => {
  state.search = "";
  state.activeCategory = "All";
  els.searchInput.value = "";
  render();
});

els.durationSlider.addEventListener("input", (e) => {
  els.durationValue.textContent = `${Number(e.target.value).toFixed(2)}s`;
});

els.viewMacroBtn.addEventListener("click", async () => {
  const item = getSelectedItem();
  if (!item) return;
  try {
    const code = await fetchMacroSource(item.filePath);
    els.macroModalTitle.textContent = `${item.name} (${item.format})`;
    els.macroPath.textContent = item.filePath;
    els.macroCode.textContent = code;
    els.macroModal.hidden = false;
    els.closeModalBtn.focus();
  } catch (err) {
    els.activityBar.textContent = `Error: ${err.message}`;
  }
});

els.closeModalBtn.addEventListener("click", () => {
  els.macroModal.hidden = true;
  els.viewMacroBtn.focus();
});

els.copyMacroBtn.addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText(els.macroCode.textContent || "");
    els.copyMacroBtn.textContent = "Copied!";
    setTimeout(() => (els.copyMacroBtn.textContent = "Copy Fusion Macro"), 1400);
  } catch {
    els.activityBar.textContent = "Clipboard unavailable in this context.";
  }
});

els.applyBtn.addEventListener("click", async () => {
  const item = getSelectedItem();
  if (!item) return;
  els.applyBtn.disabled = true;
  els.activityBar.textContent = `Applying ${item.name}...`;

  try {
    const res = await applyPresetToTimeline({
      id: item.id,
      name: item.name,
      kind: item.kind,
      filePath: item.filePath,
      blendMode: item.blendMode || null,
      durationSec: Number(els.durationSlider.value),
      syncSfx: !els.syncSfxToggle.disabled && els.syncSfxToggle.checked ? item.defaultSfx : null,
    });
    if (res.mode === "resolve") {
      els.activityBar.textContent = `Applied ${item.name} at ${res.data.playhead}`;
    } else {
      els.activityBar.textContent = `[Preview] ${res.data.message}`;
    }
  } catch (err) {
    els.activityBar.textContent = `Apply failed: ${err.message}`;
  } finally {
    els.applyBtn.disabled = false;
  }
});

// Keyboard shortcuts: Ctrl+K for search, Escape to close modal or clear search
document.addEventListener("keydown", (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
    e.preventDefault();
    if (!els.toolbar.hidden) {
      els.searchInput.focus();
      els.searchInput.select();
    }
  } else if (e.key === "Escape") {
    if (!els.macroModal.hidden) {
      els.macroModal.hidden = true;
      els.viewMacroBtn.focus();
    } else if (document.activeElement === els.searchInput && state.search) {
      state.search = "";
      els.searchInput.value = "";
      render();
    }
  }
});

init();
