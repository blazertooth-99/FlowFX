import {
  getBridgeStatus,
  applyPresetToTimeline,
  fetchMacroSource,
  getCaptionEnv,
  uploadCaptionMedia,
  createCaptionJob,
  listCaptionJobs,
  rebuildCaptionJob,
  cancelCaptionJob,
  applyCaptionJob,
  fetchCaptionArtifactText,
  subscribeCaptionJob,
} from "/bridge/workflow_integration.js";

const DEFAULT_STAGE_WORDS = [
  { word: "Halo", start: 0.12, end: 0.45 },
  { word: "semua,", start: 0.48, end: 0.85 },
  { word: "auto", start: 0.9, end: 1.2 },
  { word: "caption", start: 1.22, end: 1.65 },
  { word: "FlowFX!", start: 1.68, end: 2.2 },
];

const state = {
  manifest: null,
  activeModule: "transition",
  activeCategory: "All",
  search: "",
  selectedId: null,
  bridge: null,
  caption: {
    env: null,
    envLoaded: false,
    sourceMode: "file",
    uploadedFilePath: null,
    uploadedFileName: null,
    preset: "pop-highlight",
    aspect: "16:9",
    highlightColor: "#f59e0b",
    maxWordsPerCue: 4,
    language: "auto",
    model: "small",
    jobs: [],
    activeJob: null,
    unsubscribe: null,
    playingPreview: false,
    previewTimer: null,
    previewWordIdx: 1,
    rebuildTimer: null,
  },
};

const els = {
  panelShell: document.getElementById("panel-shell"),
  panelBody: document.getElementById("panel-body"),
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
  // Caption workbench elements
  capStageFrame: document.getElementById("caption-stage-frame"),
  capStageTc: document.getElementById("caption-stage-tc"),
  capPreviewLine: document.getElementById("caption-preview-line"),
  capPlayToggle: document.getElementById("caption-play-toggle"),
  capAspectHint: document.getElementById("caption-aspect-hint"),
  capStylePicker: document.getElementById("caption-style-picker"),
  capColorSwatches: document.getElementById("caption-color-swatches"),
  capMaxWords: document.getElementById("caption-max-words"),
  capMaxWordsVal: document.getElementById("caption-max-words-val"),
  capEnvStrip: document.getElementById("caption-env-strip"),
  capEnvHint: document.getElementById("caption-env-hint"),
  capRefreshEnvBtn: document.getElementById("caption-refresh-env-btn"),
  capFileSource: document.getElementById("caption-file-source"),
  capResolveSource: document.getElementById("caption-resolve-source"),
  capFileInput: document.getElementById("caption-file-input"),
  capFileStatus: document.getElementById("caption-file-status"),
  capLanguage: document.getElementById("caption-language"),
  capModel: document.getElementById("caption-model"),
  capGenerateBtn: document.getElementById("caption-generate-btn"),
  capSampleBtn: document.getElementById("caption-sample-btn"),
  capProgressBlock: document.getElementById("caption-progress-block"),
  capProgressMsg: document.getElementById("caption-progress-msg"),
  capProgressPct: document.getElementById("caption-progress-pct"),
  capProgressBar: document.getElementById("caption-progress-bar"),
  capProgressFill: document.getElementById("caption-progress-fill"),
  capJobMeta: document.getElementById("caption-job-meta"),
  capCancelBtn: document.getElementById("caption-cancel-btn"),
  capCueCount: document.getElementById("caption-cue-count"),
  capResetCuesBtn: document.getElementById("caption-reset-cues-btn"),
  capErrorState: document.getElementById("caption-error-state"),
  capEmptyState: document.getElementById("caption-empty-state"),
  capCueList: document.getElementById("caption-cue-list"),
  capExportBar: document.getElementById("caption-export-bar"),
  capApplyBtn: document.getElementById("caption-apply-btn"),
  capViewSettingBtn: document.getElementById("caption-view-setting-btn"),
  capDlSetting: document.getElementById("caption-dl-setting"),
  capDlSrt: document.getElementById("caption-dl-srt"),
  capActionFeedback: document.getElementById("caption-action-feedback"),
  capQueueBlock: document.getElementById("caption-queue-block"),
  capQueueCount: document.getElementById("caption-queue-count"),
  capQueueList: document.getElementById("caption-queue-list"),
};

function escapeHtml(text) {
  return String(text ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function formatShortTime(sec) {
  const s = Math.max(0, Number(sec || 0));
  const mins = Math.floor(s / 60);
  const rem = (s % 60).toFixed(2).padStart(5, "0");
  return `${String(mins).padStart(2, "0")}:${rem}`;
}

function renderMotionPreviewMarkup(item) {
  const arch = item.previewArchetype;
  const title = escapeHtml(item.sampleText || item.name);
  const sub = escapeHtml(item.subtitleText || "");
  const animClass = `anim-${item.previewAnim || "pop-title"}`;

  if (arch === "title-pop" || arch === "title-hook") {
    return `<div class="motion-stage"><div class="mg-el mg-${arch} ${animClass}">${title}</div></div>`;
  }
  if (arch === "title-split") {
    return `<div class="motion-stage"><div class="mg-el mg-title-split ${animClass}"><strong>${title}</strong><span>${sub}</span></div></div>`;
  }
  if (arch && arch.startsWith("lower-third-")) {
    return `<div class="motion-stage"><div class="mg-el mg-lower-third mg-${arch} ${animClass}"><strong>${title}</strong><span>${sub}</span></div></div>`;
  }
  if (arch && arch.startsWith("callout-")) {
    return `<div class="motion-stage"><div class="mg-el mg-callout mg-${arch} ${animClass}"><strong>${title}</strong>${sub ? `<span>${sub}</span>` : ""}</div></div>`;
  }
  if (arch && arch.startsWith("badge-")) {
    return `<div class="motion-stage"><div class="mg-el mg-badge mg-${arch} ${animClass}">${title}</div></div>`;
  }
  if (arch && arch.startsWith("progress-")) {
    const labelMarkup = arch === "progress-step" ? `<span class="mg-progress-label">${title}</span>` : "";
    return `<div class="motion-stage"><div class="mg-progress-wrap mg-${arch}">${labelMarkup}<div class="mg-progress-track"><div class="mg-progress-fill ${animClass}"></div></div></div></div>`;
  }
  return `<div class="preview-clip ${animClass}">CLIP</div>`;
}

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
  const isCustomPanel = isPhase2 || isPhase3;

  els.panelShell.classList.toggle("wide-workbench", isPhase2);
  els.toolbar.hidden = isCustomPanel;
  els.inspector.hidden = isCustomPanel;
  els.phase2Panel.hidden = !isPhase2;
  els.phase3Panel.hidden = !isPhase3;

  if (isPhase2) {
    els.presetGrid.innerHTML = "";
    els.emptyState.hidden = true;
    if (!state.caption.envLoaded) {
      refreshCaptionEnvironment();
    }
    renderCaptionWorkbench();
    return;
  }

  stopCaptionPreviewLoop();

  if (isPhase3) {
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
    const stageContent =
      item.module === "motion"
        ? renderMotionPreviewMarkup(item)
        : `<div class="preview-clip anim-${item.previewAnim || "pull-in"}">CLIP</div>`;

    card.innerHTML = `
      <div class="preview-stage">${stageContent}</div>
      <div class="card-title">${escapeHtml(item.name)}</div>
      <div class="card-meta">
        <span>${escapeHtml(item.category)} | ${escapeHtml(item.format)}</span>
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

// Caption workbench rendering and interactions
function getPreviewCueWords() {
  const job = state.caption.activeJob;
  if (job && Array.isArray(job.cues) && job.cues.length > 0) {
    const allTokens = [];
    for (const cue of job.cues) {
      const tokens = String(cue.text || "").trim().split(/\s+/).filter(Boolean);
      const span = Math.max(0.1, Number(cue.end || 1) - Number(cue.start || 0));
      const step = tokens.length > 0 ? span / tokens.length : span;
      tokens.forEach((word, idx) => {
        allTokens.push({
          word,
          start: Number(cue.start || 0) + idx * step,
          cueText: cue.text,
          cueWords: tokens,
          wordInCue: idx,
        });
      });
    }
    if (allTokens.length > 0) return allTokens;
  }

  return DEFAULT_STAGE_WORDS.map((w, idx) => ({
    word: w.word,
    start: w.start,
    cueWords: DEFAULT_STAGE_WORDS.map((d) => d.word),
    wordInCue: idx,
  }));
}

function renderCaptionStage() {
  const cap = state.caption;
  els.capStageFrame.classList.toggle("aspect-16-9", cap.aspect === "16:9");
  els.capStageFrame.classList.toggle("aspect-9-16", cap.aspect === "9:16");
  els.capAspectHint.textContent =
    cap.aspect === "9:16" ? "9:16 Reels, max 16 chars" : "16:9 landscape, max 28 chars";

  els.capPreviewLine.className = `caption-preview-line preset-${cap.preset}`;
  els.capPreviewLine.style.setProperty("--cap-hl", cap.highlightColor);

  const tokens = getPreviewCueWords();
  const safeIdx = cap.previewWordIdx % tokens.length;
  const current = tokens[safeIdx];
  els.capStageTc.textContent = formatShortTime(current.start);

  els.capPreviewLine.innerHTML = current.cueWords
    .map((word, idx) => {
      const cls =
        cap.preset === "minimal-clean"
          ? "cap-word"
          : idx === current.wordInCue
            ? "cap-word active"
            : cap.preset === "karaoke" && idx > current.wordInCue
              ? "cap-word upcoming"
              : "cap-word";
      return `<span class="${cls}">${escapeHtml(word)}</span>`;
    })
    .join("");

  els.capPlayToggle.textContent = cap.playingPreview ? "Pause preview" : "Play preview";
  els.capPlayToggle.setAttribute("aria-pressed", String(cap.playingPreview));
}

function stopCaptionPreviewLoop() {
  state.caption.playingPreview = false;
  if (state.caption.previewTimer) {
    clearInterval(state.caption.previewTimer);
    state.caption.previewTimer = null;
  }
  if (els.capPlayToggle) {
    els.capPlayToggle.textContent = "Play preview";
    els.capPlayToggle.setAttribute("aria-pressed", "false");
  }
}

function toggleCaptionPreviewLoop() {
  if (state.caption.playingPreview) {
    stopCaptionPreviewLoop();
    return;
  }
  const reducedMotion = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (reducedMotion) {
    state.caption.previewWordIdx += 1;
    renderCaptionStage();
    els.capActionFeedback.textContent = "Reduced motion active: stepped preview forward one word.";
    return;
  }

  state.caption.playingPreview = true;
  renderCaptionStage();
  state.caption.previewTimer = setInterval(() => {
    state.caption.previewWordIdx += 1;
    renderCaptionStage();
  }, 420);
}

function renderCaptionEnv() {
  const env = state.caption.env;
  if (!env) return;

  const items = [
    { label: `FFmpeg: ${env.ffmpegAvailable ? "OK" : "Missing"}`, ok: env.ffmpegAvailable },
    { label: `Python: ${env.pythonAvailable ? env.pythonVersion : "Not found"}`, ok: env.pythonAvailable },
    { label: `Whisper: ${env.fasterWhisperAvailable ? "Installed" : "Not installed"}`, ok: env.fasterWhisperAvailable },
    { label: `Device: ${env.cudaAvailable ? env.gpuName || "CUDA" : env.gpuName ? `${env.gpuName} (CPU fallback)` : "CPU"}`, ok: env.cudaAvailable },
  ];

  els.capEnvStrip.innerHTML = items
    .map((item) => `<span class="env-item ${item.ok ? "ok" : "warn"}">${escapeHtml(item.label)}</span>`)
    .join("");

  if (!env.fasterWhisperAvailable && env.installHint) {
    els.capEnvHint.hidden = false;
    els.capEnvHint.textContent = env.installHint;
  } else {
    els.capEnvHint.hidden = true;
  }
}

function renderCaptionWorkbench({ preserveCueInputs = false } = {}) {
  const cap = state.caption;
  renderCaptionStage();
  renderCaptionEnv();

  // Sync style, aspect, swatch, source buttons
  for (const btn of els.capStylePicker.querySelectorAll(".style-choice")) {
    const active = btn.dataset.preset === cap.preset;
    btn.classList.toggle("active", active);
    btn.setAttribute("aria-pressed", String(active));
  }
  for (const btn of els.phase2Panel.querySelectorAll("[data-aspect]")) {
    const active = btn.dataset.aspect === cap.aspect;
    btn.classList.toggle("active", active);
    btn.setAttribute("aria-pressed", String(active));
  }
  for (const btn of els.capColorSwatches.querySelectorAll(".swatch-btn")) {
    const active = btn.dataset.color === cap.highlightColor;
    btn.classList.toggle("active", active);
    btn.setAttribute("aria-pressed", String(active));
  }
  for (const btn of els.phase2Panel.querySelectorAll("[data-source]")) {
    const active = btn.dataset.source === cap.sourceMode;
    btn.classList.toggle("active", active);
    btn.setAttribute("aria-pressed", String(active));
  }

  els.capFileSource.hidden = cap.sourceMode !== "file";
  els.capResolveSource.hidden = cap.sourceMode !== "resolve";
  els.capMaxWords.value = String(cap.maxWordsPerCue);
  els.capMaxWordsVal.textContent = String(cap.maxWordsPerCue);

  const job = cap.activeJob;
  const isRunning = job && (job.status === "queued" || job.status === "running");

  els.capProgressBlock.hidden = !job;
  if (job) {
    els.capProgressMsg.textContent = job.message || job.stage;
    els.capProgressPct.textContent = `${job.percent ?? 0}%`;
    els.capProgressBar.setAttribute("aria-valuenow", String(job.percent ?? 0));
    els.capProgressFill.style.width = `${job.percent ?? 0}%`;
    els.capJobMeta.textContent = `${job.sourceName}${job.isSample ? " (Sample)" : ""}`;
    els.capCancelBtn.hidden = !isRunning;
  }

  els.capResetCuesBtn.hidden = !(job && job.status === "completed" && job.manuallyEdited);

  // Error, empty, and cue list states
  if (job && job.status === "failed") {
    els.capErrorState.hidden = false;
    els.capErrorState.textContent = `Caption job failed: ${job.error || "Unknown error"}`;
    els.capEmptyState.hidden = true;
    els.capCueList.hidden = true;
    els.capExportBar.hidden = true;
    els.capCueCount.textContent = "0 cues";
  } else if (job && job.status === "completed" && Array.isArray(job.cues) && job.cues.length > 0) {
    els.capErrorState.hidden = true;
    els.capEmptyState.hidden = true;
    els.capCueList.hidden = false;
    els.capExportBar.hidden = false;
    els.capCueCount.textContent = `${job.cues.length} cues${job.isSample ? " (sample)" : ""}`;

    els.capDlSetting.href = job.artifacts.downloadSettingUrl;
    els.capDlSetting.download = job.artifacts.settingFile;
    els.capDlSrt.href = job.artifacts.downloadSrtUrl;
    els.capDlSrt.download = job.artifacts.srtFile;

    if (!preserveCueInputs) {
      renderCueInputs(job);
    }
  } else {
    els.capErrorState.hidden = true;
    els.capEmptyState.hidden = Boolean(isRunning);
    els.capCueList.hidden = true;
    els.capExportBar.hidden = true;
    els.capCueCount.textContent = "0 cues";
  }

  // Recent jobs queue list
  els.capQueueBlock.hidden = cap.jobs.length === 0;
  els.capQueueCount.textContent = String(cap.jobs.length);
  els.capQueueList.innerHTML = "";
  for (const item of cap.jobs) {
    const row = document.createElement("button");
    row.type = "button";
    row.className = `job-row${job && item.id === job.id ? " active" : ""}`;
    row.innerHTML = `
      <span>${escapeHtml(item.sourceName)} (${escapeHtml(item.preset)})</span>
      <span class="job-status ${escapeHtml(item.status)}">${escapeHtml(item.status)}</span>
    `;
    row.addEventListener("click", () => {
      selectCaptionJob(item);
    });
    els.capQueueList.appendChild(row);
  }
}

function renderCueInputs(job) {
  els.capCueList.innerHTML = "";
  job.cues.forEach((cue, idx) => {
    const row = document.createElement("div");
    row.className = "cue-row";

    const time = document.createElement("span");
    time.className = "cue-time";
    time.textContent = `${formatShortTime(cue.start)}-${formatShortTime(cue.end)}`;

    const input = document.createElement("input");
    input.type = "text";
    input.className = "cue-input";
    input.value = cue.text;
    input.setAttribute("aria-label", `Caption cue ${idx + 1} text`);
    input.addEventListener("input", () => {
      job.cues[idx].text = input.value;
      job.cues[idx].words = [];
      job.manuallyEdited = true;
      renderCaptionStage();
      scheduleCaptionRebuild({ cues: job.cues }, { preserveCueInputs: true });
    });

    row.appendChild(time);
    row.appendChild(input);
    els.capCueList.appendChild(row);
  });
}

function upsertJobInList(snapshot) {
  const list = state.caption.jobs;
  const idx = list.findIndex((j) => j.id === snapshot.id);
  if (idx >= 0) {
    list[idx] = snapshot;
  } else {
    list.unshift(snapshot);
  }
}

function selectCaptionJob(job) {
  if (state.caption.rebuildTimer) {
    clearTimeout(state.caption.rebuildTimer);
    state.caption.rebuildTimer = null;
  }
  if (state.caption.unsubscribe) {
    state.caption.unsubscribe();
    state.caption.unsubscribe = null;
  }
  state.caption.activeJob = job;
  state.caption.preset = job.preset || state.caption.preset;
  state.caption.aspect = job.aspect || state.caption.aspect;
  state.caption.highlightColor = job.highlightColor || state.caption.highlightColor;
  state.caption.maxWordsPerCue = job.maxWordsPerCue || state.caption.maxWordsPerCue;
  state.caption.previewWordIdx = 0;

  if (job.status === "queued" || job.status === "running") {
    const targetId = job.id;
    state.caption.unsubscribe = subscribeCaptionJob(
      targetId,
      (snapshot) => {
        upsertJobInList(snapshot);
        if (state.caption.activeJob?.id === targetId) {
          state.caption.activeJob = snapshot;
          renderCaptionWorkbench();
        }
      },
      (err) => {
        els.capActionFeedback.textContent = `Stream error: ${err.message}`;
      }
    );
  }
  renderCaptionWorkbench();
}

function scheduleCaptionRebuild(patch, { preserveCueInputs = false } = {}) {
  const job = state.caption.activeJob;
  if (!job || job.status !== "completed") return;
  const targetId = job.id;

  if (state.caption.rebuildTimer) {
    clearTimeout(state.caption.rebuildTimer);
  }
  state.caption.rebuildTimer = setTimeout(async () => {
    try {
      const updated = await rebuildCaptionJob(targetId, patch);
      upsertJobInList(updated);
      if (state.caption.activeJob?.id !== targetId) return;
      state.caption.activeJob = updated;
      els.capActionFeedback.textContent = `Rebuilt ${updated.artifacts.settingFile} (${updated.cues.length} cues).`;
      renderCaptionWorkbench({ preserveCueInputs });
    } catch (err) {
      els.capActionFeedback.textContent = `Rebuild error: ${err.message}`;
    }
  }, 180);
}

async function refreshCaptionEnvironment(refresh = false) {
  try {
    const [env, jobs] = await Promise.all([getCaptionEnv({ refresh }), listCaptionJobs()]);
    state.caption.env = env;
    state.caption.envLoaded = true;
    state.caption.jobs = jobs;
    if (!state.caption.activeJob && jobs.length > 0) {
      state.caption.activeJob = jobs[0];
    }
    renderCaptionWorkbench();
  } catch (err) {
    els.capEnvStrip.innerHTML = `<span class="env-item warn">Probe error: ${escapeHtml(err.message)}</span>`;
  }
}

async function startCaptionJob(sourceMode) {
  const cap = state.caption;
  els.capActionFeedback.textContent = "";

  if (sourceMode === "file" && !cap.uploadedFilePath) {
    els.capErrorState.hidden = false;
    els.capErrorState.textContent = "Choose a local audio or video file first, or click Run Sample Preview.";
    return;
  }

  try {
    els.capErrorState.hidden = true;
    const job = await createCaptionJob({
      sourceMode,
      filePath: sourceMode === "file" ? cap.uploadedFilePath : null,
      language: cap.language,
      model: cap.model,
      preset: cap.preset,
      aspect: cap.aspect,
      highlightColor: cap.highlightColor,
      maxWordsPerCue: cap.maxWordsPerCue,
      fps: Number.parseFloat(String(state.bridge?.fps || "24")) || 24,
    });
    upsertJobInList(job);
    selectCaptionJob(job);
  } catch (err) {
    els.capErrorState.hidden = false;
    els.capErrorState.textContent = `Could not start caption job: ${err.message}`;
  }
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

// Module tab switching (click + ARIA roving arrow keys)
function activateModuleTab(btn) {
  for (const t of els.tabs.querySelectorAll(".tab-btn")) {
    const selected = t === btn;
    t.setAttribute("aria-selected", String(selected));
    t.tabIndex = selected ? 0 : -1;
  }
  els.panelBody.setAttribute("aria-labelledby", btn.id);
  state.activeModule = btn.dataset.module;
  state.activeCategory = "All";
  state.search = "";
  els.searchInput.value = "";
  render();
}

els.tabs.addEventListener("click", (e) => {
  const btn = e.target.closest(".tab-btn");
  if (!btn) return;
  activateModuleTab(btn);
});

els.tabs.addEventListener("keydown", (e) => {
  if (!["ArrowRight", "ArrowLeft", "Home", "End"].includes(e.key)) return;
  const tabBtns = [...els.tabs.querySelectorAll(".tab-btn")];
  const idx = tabBtns.indexOf(document.activeElement);
  if (idx < 0) return;
  e.preventDefault();
  let nextIdx = idx;
  if (e.key === "ArrowRight") nextIdx = (idx + 1) % tabBtns.length;
  else if (e.key === "ArrowLeft") nextIdx = (idx - 1 + tabBtns.length) % tabBtns.length;
  else if (e.key === "Home") nextIdx = 0;
  else if (e.key === "End") nextIdx = tabBtns.length - 1;
  tabBtns[nextIdx].focus();
  activateModuleTab(tabBtns[nextIdx]);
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
  if (state.activeModule === "caption") {
    els.capViewSettingBtn.focus();
  } else {
    els.viewMacroBtn.focus();
  }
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

// Caption workbench event wiring
els.phase2Panel.addEventListener("click", (e) => {
  const aspectBtn = e.target.closest("[data-aspect]");
  if (aspectBtn) {
    state.caption.aspect = aspectBtn.dataset.aspect;
    state.caption.maxWordsPerCue = state.caption.aspect === "9:16" ? 3 : 4;
    renderCaptionWorkbench();
    scheduleCaptionRebuild({
      aspect: state.caption.aspect,
      maxWordsPerCue: state.caption.maxWordsPerCue,
    });
    return;
  }

  const sourceBtn = e.target.closest("[data-source]");
  if (sourceBtn) {
    state.caption.sourceMode = sourceBtn.dataset.source;
    renderCaptionWorkbench();
    return;
  }
});

els.capPlayToggle.addEventListener("click", toggleCaptionPreviewLoop);

els.capStylePicker.addEventListener("click", (e) => {
  const btn = e.target.closest(".style-choice");
  if (!btn) return;
  state.caption.preset = btn.dataset.preset;
  renderCaptionWorkbench();
  scheduleCaptionRebuild({ preset: state.caption.preset });
});

els.capColorSwatches.addEventListener("click", (e) => {
  const btn = e.target.closest(".swatch-btn");
  if (!btn) return;
  state.caption.highlightColor = btn.dataset.color;
  renderCaptionWorkbench();
  scheduleCaptionRebuild({ highlightColor: state.caption.highlightColor });
});

els.capMaxWords.addEventListener("input", (e) => {
  state.caption.maxWordsPerCue = Number(e.target.value);
  els.capMaxWordsVal.textContent = String(state.caption.maxWordsPerCue);
  scheduleCaptionRebuild({ maxWordsPerCue: state.caption.maxWordsPerCue });
});

els.capLanguage.addEventListener("change", (e) => {
  state.caption.language = e.target.value;
});

els.capModel.addEventListener("change", (e) => {
  state.caption.model = e.target.value;
});

els.capRefreshEnvBtn.addEventListener("click", () => refreshCaptionEnvironment(true));

els.capResetCuesBtn.addEventListener("click", () => {
  scheduleCaptionRebuild({
    resetFromTranscript: true,
    aspect: state.caption.aspect,
    maxWordsPerCue: state.caption.maxWordsPerCue,
  });
});

els.capFileInput.addEventListener("change", async (e) => {
  const file = e.target.files?.[0];
  if (!file) return;
  els.capFileStatus.textContent = `Uploading ${file.name}...`;
  els.capErrorState.hidden = true;
  try {
    const uploaded = await uploadCaptionMedia(file);
    state.caption.uploadedFilePath = uploaded.filePath;
    state.caption.uploadedFileName = file.name;
    const kb = (uploaded.sizeBytes / 1024).toFixed(1);
    els.capFileStatus.textContent = `Ready: ${file.name} (${kb} KB)`;
  } catch (err) {
    state.caption.uploadedFilePath = null;
    els.capFileStatus.textContent = "Upload failed.";
    els.capErrorState.hidden = false;
    els.capErrorState.textContent = err.message;
  }
});

els.capGenerateBtn.addEventListener("click", () => startCaptionJob(state.caption.sourceMode));
els.capSampleBtn.addEventListener("click", () => startCaptionJob("sample"));

els.capCancelBtn.addEventListener("click", async () => {
  const job = state.caption.activeJob;
  if (!job) return;
  try {
    const updated = await cancelCaptionJob(job.id);
    upsertJobInList(updated);
    state.caption.activeJob = updated;
    renderCaptionWorkbench();
  } catch (err) {
    els.capActionFeedback.textContent = `Cancel error: ${err.message}`;
  }
});

els.capViewSettingBtn.addEventListener("click", async () => {
  const job = state.caption.activeJob;
  if (!job || !job.artifacts) return;
  try {
    const code = await fetchCaptionArtifactText(job.id, "setting");
    els.macroModalTitle.textContent = `Caption Macro (${job.preset}, ${job.aspect})`;
    els.macroPath.textContent = job.artifacts.settingFile;
    els.macroCode.textContent = code;
    els.macroModal.hidden = false;
    els.closeModalBtn.focus();
  } catch (err) {
    els.capActionFeedback.textContent = `View error: ${err.message}`;
  }
});

els.capApplyBtn.addEventListener("click", async () => {
  const job = state.caption.activeJob;
  if (!job) return;
  els.capApplyBtn.disabled = true;
  els.capActionFeedback.textContent = "Applying caption macro...";
  try {
    const res = await applyCaptionJob(job.id);
    if (res.mode === "resolve") {
      els.capActionFeedback.textContent = res.data.actionNote || `Applied at ${res.data.insertedAt}`;
    } else {
      els.capActionFeedback.textContent = `[Preview] ${res.data.message}`;
    }
  } catch (err) {
    els.capActionFeedback.textContent = `Apply error: ${err.message}`;
  } finally {
    els.capApplyBtn.disabled = false;
  }
});

// Keyboard shortcuts: Ctrl+K for search, Escape to close modal, Tab focus trap inside modal
document.addEventListener("keydown", (e) => {
  if (!els.macroModal.hidden && e.key === "Tab") {
    const focusables = [els.closeModalBtn, els.copyMacroBtn];
    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
    return;
  }

  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
    e.preventDefault();
    if (!els.toolbar.hidden) {
      els.searchInput.focus();
      els.searchInput.select();
    }
  } else if (e.key === "Escape") {
    if (!els.macroModal.hidden) {
      els.macroModal.hidden = true;
      if (state.activeModule === "caption") {
        els.capViewSettingBtn.focus();
      } else {
        els.viewMacroBtn.focus();
      }
    } else if (document.activeElement === els.searchInput && state.search) {
      state.search = "";
      els.searchInput.value = "";
      render();
    }
  }
});

init();
