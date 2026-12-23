# Phase 2: Auto Caption and Motion Graphics Expansion Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build the offline Auto Caption pipeline (audio extraction, `faster-whisper` worker, Fusion `Text+` and `.srt` builder, sequential job queue with SSE progress, interactive `Caption` workbench tab) and expand the Motion Graphics Fusion library from 4 to 16 aspect-safe `.setting` templates packaged into `dist/FlowFX-Starter-Pack.drfx`.

**Architecture:** Node.js (`v26.15.0`, zero external npm runtime deps) hosts the caption phrase grouper, Fusion `Text+` `.setting` builder, `.srt` exporter, sequential job queue, HTTP/SSE endpoints, and procedural Motion Graphics generator. Python handles local `ffmpeg` audio normalization, `faster-whisper` transcription with Windows CUDA DLL bootstrapping, and DaVinci Resolve Scripting API actions, emitting NDJSON progress to Node while degrading cleanly when Python or Resolve is absent.

**Tech Stack:** Node.js ES Modules (`node:http`, `node:fs`, `node:child_process`, `node:test`), Python 3 (`faster-whisper`, `ffmpeg`, `DaVinciResolveScript`), Fusion Lua `.setting` macros, Vanilla HTML/CSS/JS panel.

**Spec:** `docs/superpowers/specs/2026-12-23-phase2-caption-motion-design.md`

## Global Constraints

- Node `v26.15.0` with zero external npm runtime dependencies (`package.json` stays dependency-free).
- All UI copy, docs, and comments must contain zero em dashes (`R-02`), zero decorative emoji, zero fabricated numbers, and zero placebo controls (`R-26`, `R-36`).
- All text/background pairs must pass WCAG AA (`>= 4.5:1` normal text, `>= 3:1` large text and interactive boundaries, `R-25`).
- All interactive controls must use native semantics, `cursor: pointer`, visible `:focus-visible`, `44px` minimum tap targets, `prefers-reduced-motion` compliance, and complete empty/loading/error states (`R-03`, `R-27`, `R-32`, `R-39`).
- All Fusion `.setting` caption and motion templates must use `UseFrameFormatSettings = 1` (never hardcoded `1920x1080`) and balanced Lua table syntax.
- `dist/` remains gitignored; `dist/captions/` stores generated job artifacts and uploads locally.

## Review Focus

1. **Special characters and quotes in bilingual speech (Indonesian/English):** Cues containing apostrophes (`I'm`, `Jum'at`), double quotes, backslashes, or newlines must be escaped cleanly in Lua `StyledText` expressions without breaking Fusion `.setting` syntax or brace balance. (Pinned in Task 2)
2. **Oversized or disallowed uploads and path traversal:** `POST /api/caption/upload` must reject unsupported file extensions (`.exe`, `.txt`), sanitize filenames against `../` traversal, and abort payloads exceeding `250 MB` with `413`. (Pinned in Task 4)
3. **Mid-timeline Mark-In offset alignment:** When a Resolve In/Out selection starts at `60.5s`, `buildCaptionFusionSetting()` must remain `0`-based relative to the Fusion clip start while `buildSrt()` shifts timestamps by `+60.5s`. (Pinned in Task 2)
4. **WindowsApps Python alias stub and missing `faster-whisper`:** Probing Python on Windows where `python.exe` is an inaccessible WindowsApps alias must report `pythonAvailable: false` gracefully instead of crashing the server or hanging `/api/caption/env`. (Pinned in Task 4)
5. **Cancellation and rebuild safety on active or missing jobs:** Cancelling a queued/running job must transition it to `cancelled` without corrupting subsequent queued jobs, and `/rebuild` on an unknown job ID or invalid preset must return `404`/`400` cleanly. (Pinned in Task 4)

---

### Task 1: Design Direction (`DESIGN.md`) and Test Runner Setup

**Files:**
- Create: `DESIGN.md`
- Modify: `package.json`

**Interfaces:**
- Produces: `npm test` script executing `node --test tests/*.test.mjs`; documented color, typography, spacing, and dial tokens in `DESIGN.md` consumed by Task 6.

- [ ] **Step 1: Add `test` script to `package.json`**

Add `"test": "node --test tests/*.test.mjs"` to `scripts` in `package.json`.

- [ ] **Step 2: Write `DESIGN.md` at repository root**

Include:
- Design Read: `Reading this as: dockable DaVinci Resolve plugin workbench for video editors, in a dark studio instrument style, dial ENERGY 2 / RHYTHM 2 / MOTION 2.`
- Exact `:root` color tokens (`#111318`, `#181b22`, `#20242d`, `#2a2f3a`, `#373e4c`, `#f1f4f9`, `#a5b0c4`, `#8b96ab`, `#f59e0b`, `#fbbf24`, `#14b8a6`, `#22c55e`, `#f87171`) with computed WCAG contrast notes.
- Typography roles (`Plus Jakarta Sans` UI copy; `JetBrains Mono` strictly for timecodes, durations, and file paths).
- Layout rules (hairline dividers over nested boxes, live preview paired directly above visual preset choices, honest environment readout, responsive dock `360px` / `480px` / desktop `>= 960px`, reduced motion rules).
- One-line written reasons (`R-31`) for palette, typography, spacing, preview cards, and motion.

- [ ] **Step 3: Verify contrast ratios mathematically**

Run a short Node one-liner using WCAG 2.x luminance formula to verify `#f1f4f9`, `#a5b0c4`, `#8b96ab` against `#181b22` and `#20242d`, plus `#111318` on `#f59e0b`.
Expected: All pairs `>= 4.5:1` (or adjust `#8b96ab` upward if needed before finalizing `DESIGN.md`).

- [ ] **Step 4: Commit**

```bash
git add DESIGN.md package.json
git commit -m "docs: add DESIGN.md visual direction and wire npm test script"
```

---

### Task 2: Caption Phrase Grouper, SRT Exporter, and Fusion Text+ Macro Builder

**Files:**
- Create: `scripts/caption-builder.mjs`
- Create: `tests/caption-builder.test.mjs`

**Interfaces:**
- Produces in `scripts/caption-builder.mjs`:
  - `CAPTION_PRESETS`: metadata array for `pop-highlight`, `karaoke`, `minimal-clean`.
  - `getSampleTranscript() -> { isSample: true, language: "id", durationSec: number, words: Array<{ word: string, start: number, end: number, probability: number }> }`
  - `groupWordsIntoCues(words, options?: { aspect?: "16:9"|"9:16", maxWordsPerCue?: number, maxCharsPerLine?: number, pauseGapSec?: number }) -> Array<{ id: string, index: number, start: number, end: number, text: string, words: Array<{ word: string, start: number, end: number }> }>`
  - `buildSrt(cues, options?: { offsetSec?: number }) -> string`
  - `buildCaptionFusionSetting(cues, options?: { preset?: "pop-highlight"|"karaoke"|"minimal-clean", aspect?: "16:9"|"9:16", highlightColor?: string, fps?: number, jobName?: string }) -> string`
  - `validateLuaBraceBalance(source: string) -> { balanced: boolean, depth: number }`

- [ ] **Step 1: Write failing tests in `tests/caption-builder.test.mjs`**

Tests to include:
1. `groupWordsIntoCues` splits on `maxWordsPerCue`, `maxCharsPerLine` (`28` for `16:9`, `16` for `9:16`), `pauseGapSec > 0.45`, and terminal punctuation (`.`, `?`, `!`).
2. `buildSrt` formats `HH:MM:SS,mmm --> HH:MM:SS,mmm` accurately and applies `offsetSec` (e.g., `+60.5s` for Resolve Mark-In offset) while clamping negative starts to `0`.
3. `buildCaptionFusionSetting` outputs balanced Fusion Lua braces, `UseFrameFormatSettings = 1` (no hardcoded `Width = 1920`), `CharacterLevelStyling` keyframes for `pop-highlight` and `karaoke`, 0-based cue timing even when cues have timeline metadata, and distinct preset structure for all 3 presets (`pop-highlight`, `karaoke`, `minimal-clean`) across both `16:9` and `9:16`.
4. **Review Focus #1:** Escapes quotes (`"Jum'at"`, `"I'm"`), backslashes (`\`), and newlines cleanly inside Lua strings without breaking `validateLuaBraceBalance`.
5. `getSampleTranscript()` returns non-empty bilingual ID/EN words marked `isSample: true` with strictly monotonic timestamps.

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test tests/caption-builder.test.mjs`
Expected: FAIL with module not found (`ERR_MODULE_NOT_FOUND`).

- [ ] **Step 3: Implement `scripts/caption-builder.mjs`**

Implement `CAPTION_PRESETS`, `getSampleTranscript`, `groupWordsIntoCues`, `buildSrt`, `buildCaptionFusionSetting`, and `validateLuaBraceBalance`.
- Hex-to-normalized-RGB helper converts `highlightColor` (e.g., `#f59e0b`) into `{ r, g, b }` floats for `CharacterLevelStyling`.
- Lua string escaping sanitizes `\`, `"`, `\n`, `\r`.
- `pop-highlight` includes `ShadingElement` 2 dark slate backing (`Box Opacity` exposed), `Size = 0.072` (`0.058` on `9:16`), `Y = 0.22` (`0.26` on `9:16`), and frame-based scale pop expression on `Transform.Size`.
- `karaoke` includes word-level `CharacterLevelStyling` sweep keyframes and subtle vertical lift expression on `Transform.Center`.
- `minimal-clean` uses `Open Sans` SemiBold, `Size = 0.052` (`0.044` on `9:16`), `Y = 0.14` (`0.20` on `9:16`), subtle shadow shading, and 3-frame fade opacity expression.
- Exposed live Inspector controls: `Font`, `Font Size`, `Vertical Position (Y)`, `Base Text Color`, plus `Box Opacity` on `pop-highlight`.

- [ ] **Step 4: Run tests to verify they pass**

Run: `npm test`
Expected: All tests in `tests/caption-builder.test.mjs` PASS with 0 failures.

- [ ] **Step 5: Commit**

```bash
git add scripts/caption-builder.mjs tests/caption-builder.test.mjs
git commit -m "feat: add caption phrase grouper, SRT exporter, and Fusion Text+ macro builder"
```

---

### Task 3: Audio Extractor, `faster-whisper` Worker, and Resolve Bridge Extensions

**Files:**
- Create: `workers/audio_extractor.py`
- Create: `workers/caption_worker.py`
- Create: `workers/requirements.txt`
- Modify: `bridge/resolve_bridge.py`
- Create: `tests/workers-static.test.mjs`

**Interfaces:**
- Produces:
  - `workers/audio_extractor.py`: `extract_from_file(input_path, output_wav, start_sec=None, end_sec=None)` and `extract_from_resolve(output_wav, track_index=1, use_in_out=True)`
  - `workers/caption_worker.py`: CLI supporting `--probe` (returns JSON readiness object) and `--config <path>` (streams NDJSON `progress` / `complete` / `error` events and writes `transcript.json`)
  - `bridge/resolve_bridge.py`: adds `action == "extract_audio_meta"` (returns `{ timeline, fps, timelineOffsetSec, segments }`) and `action == "apply_caption"` (inserts Fusion Composition, pastes `.setting`, returns `{ applied, insertedAt, expectedDurationSec, actionNote, macroPath }`)
  - `workers/requirements.txt`: pins `faster-whisper>=1.0.3` and documents optional Windows CUDA packages (`nvidia-cublas-cu12`, `nvidia-cudnn-cu12`)

- [ ] **Step 1: Write failing contract tests in `tests/workers-static.test.mjs`**

Tests to verify:
1. `workers/audio_extractor.py`, `workers/caption_worker.py`, `workers/requirements.txt`, and `bridge/resolve_bridge.py` exist and expose the required CLI flags (`--probe`, `--config`), functions (`extract_from_file`, `extract_from_resolve`, `bootstrap_windows_cuda_dlls`, `get_timeline_audio_meta`, `apply_caption_macro`), and Resolve actions (`extract_audio_meta`, `apply_caption`).
2. `workers/audio_extractor.py` handles `ffmpeg` PCM `16000` Hz mono conversion flags (`-ac`, `1`, `-ar`, `16000`, `pcm_s16le`).
3. `workers/caption_worker.py` respects `localOnly` / `local_files_only` and emits NDJSON `progress`, `complete`, `error` events.
4. Direct `ffmpeg` CLI smoke test in Node (generating a 1-second silent WAV via `ffmpeg -f lavfi -i anullsrc=r=16000:cl=mono -t 1`) confirms local `ffmpeg` normalization works on this machine.

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test tests/workers-static.test.mjs`
Expected: FAIL because `workers/` files and new `resolve_bridge.py` actions do not exist yet.

- [ ] **Step 3: Implement `workers/requirements.txt`, `workers/audio_extractor.py`, `workers/caption_worker.py`, and extend `bridge/resolve_bridge.py`**

- `workers/audio_extractor.py`:
  - `extract_from_file`: checks `shutil.which("ffmpeg")`, builds trim args when `start_sec`/`end_sec` set, writes 16 kHz mono WAV, probes duration with `ffprobe` (fallback WAV byte math).
  - `extract_from_resolve`: invokes `bridge.resolve_bridge` helper `get_timeline_audio_meta`, handles single clip trim or multi-clip `ffmpeg` concat/adelay mix, surfaces `timelineOffsetSec` and actionable errors if Resolve is closed or clips offline.
- `workers/caption_worker.py`:
  - `bootstrap_windows_cuda_dlls()`: scans `site-packages/nvidia/*/bin` and calls `os.add_dll_directory()` on Windows when available.
  - `--probe`: checks `sys.version`, `ffmpeg`, `faster_whisper` import, `ctranslate2.get_cuda_device_count()`, and `nvidia-smi` GPU name.
  - `--config <path>`: runs extraction -> `WhisperModel(..., local_files_only=local_only, download_root=models_dir)` with CUDA-to-CPU fallback -> streams NDJSON progress per segment -> writes `transcript.json` with word timestamps.
- `bridge/resolve_bridge.py`:
  - Add `get_timeline_audio_meta(project, timeline, track_index, use_in_out)` and `apply_caption_macro(resolve, project, timeline, payload, root_dir)`.
  - Wire `extract_audio_meta` and `apply_caption` in `main()`.

- [ ] **Step 4: Run tests to verify they pass**

Run: `npm test`
Expected: All tests in `tests/caption-builder.test.mjs` and `tests/workers-static.test.mjs` PASS.

- [ ] **Step 5: Commit**

```bash
git add workers/audio_extractor.py workers/caption_worker.py workers/requirements.txt bridge/resolve_bridge.py tests/workers-static.test.mjs
git commit -m "feat: add local audio extractor, faster-whisper worker, and Resolve caption bridge actions"
```

---

### Task 4: Sequential Job Queue, Caption HTTP/SSE API, and Frontend Bridge Adapter

**Files:**
- Create: `scripts/job-queue.mjs`
- Modify: `scripts/dev-server.mjs`
- Modify: `bridge/workflow_integration.js`
- Create: `tests/caption-api.test.mjs`

**Interfaces:**
- Consumes: `scripts/caption-builder.mjs` (`groupWordsIntoCues`, `buildSrt`, `buildCaptionFusionSetting`, `getSampleTranscript`, `CAPTION_PRESETS`)
- Produces:
  - `scripts/job-queue.mjs`: `createCaptionQueue({ rootDir, runResolveBridge })` returning `{ probeEnvironment, createJob, getJob, listJobs, rebuildJob, cancelJob, subscribeJob, getArtifactPath, dispose }`
  - `scripts/dev-server.mjs`: exports `createFlowFXServer({ rootDir })` (so tests bind ephemeral port `0` without port conflicts) and starts listening only when invoked directly as entrypoint; serves `/api/caption/env`, `/api/caption/upload`, `/api/caption/jobs`, `/api/caption/jobs/:id`, `/api/caption/jobs/:id/stream`, `/api/caption/jobs/:id/rebuild`, `/api/caption/jobs/:id/cancel`, `/api/caption/jobs/:id/apply`, `/api/caption/jobs/:id/download`.
  - `bridge/workflow_integration.js`: adds `getCaptionEnv`, `uploadCaptionMedia`, `createCaptionJob`, `listCaptionJobs`, `getCaptionJob`, `rebuildCaptionJob`, `cancelCaptionJob`, `applyCaptionJob`, `subscribeCaptionJob`.

- [ ] **Step 1: Write failing API and queue tests in `tests/caption-api.test.mjs`**

Tests to include (against `createFlowFXServer` listening on `127.0.0.1:0` with a temp directory):
1. `GET /api/caption/env` returns `200` with boolean `ffmpegAvailable`, `pythonAvailable`, `fasterWhisperAvailable`, `resolveConnected`, and non-empty `installHint` without crashing when `python.exe` is an inaccessible WindowsApps alias (**Review Focus #4**).
2. `POST /api/caption/upload` accepts `.wav`/`.mp4` streams, sanitizes `../evil.wav` filenames, rejects `.exe`/`.txt` with `400`, and rejects oversized payloads (`> maxUploadBytes` configurable for fast test) with `413` (**Review Focus #2**).
3. `POST /api/caption/jobs` with `sourceMode: "sample"`, `preset: "pop-highlight"`, `aspect: "9:16"` completes through SSE `/stream` + `GET /api/caption/jobs/:id`, producing real `cues`, `captions.srt`, and `captions-pop-highlight.setting` files on disk.
4. `POST /api/caption/jobs/:id/rebuild` with edited cue text, `preset: "karaoke"`, and `highlightColor: "#14b8a6"` updates `.setting` and `.srt` immediately; returns `404` for unknown job ID and `400` for invalid preset (**Review Focus #5**).
5. `GET /api/caption/jobs/:id/download?format=setting` and `format=srt` return `200` with `Content-Disposition: attachment` and valid file contents.
6. `POST /api/caption/jobs/:id/cancel` marks a queued/running job `cancelled` cleanly without breaking subsequent jobs (**Review Focus #5**).

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test tests/caption-api.test.mjs`
Expected: FAIL with missing `scripts/job-queue.mjs` / `createFlowFXServer`.

- [ ] **Step 3: Implement `scripts/job-queue.mjs`, update `scripts/dev-server.mjs`, and extend `bridge/workflow_integration.js`**

- `scripts/job-queue.mjs`:
  - Probes Python safely by executing candidate commands (`FLOWFX_PYTHON`, `.venv/Scripts/python.exe`, `python`, `py -3`, `python3`) with `-c "import sys; print(sys.version)"` and timeout `2500ms`.
  - Runs jobs sequentially (`runningJobId` lock).
  - For `sourceMode === "sample"`: runs timed deterministic stages (`extract` -> `transcribe` -> `build`) over ~450ms using `getSampleTranscript()`, writes real `transcript.json`, `cues.json`, `captions.srt`, and `captions-<preset>.setting`, marks `isSample: true`.
  - For `sourceMode === "file"` or `"resolve"`: checks Python + `faster-whisper` availability first; if missing, fails cleanly with exact remediation (`pip install -r workers/requirements.txt`); otherwise spawns `caption_worker.py --config`, parses NDJSON lines to update progress and notify SSE subscribers, then invokes `caption-builder.mjs` to emit `.srt` and `.setting`.
  - `rebuildJob(id, patch)` re-groups or accepts edited `cues`, regenerates `captions.srt` and `captions-<preset>.setting` synchronously, and broadcasts updated snapshot.
- `scripts/dev-server.mjs`:
  - Refactor into `export function createFlowFXServer(options = {})` + `if (process.argv[1] === __filename) { ... }` guard.
  - Wire all `/api/caption/*` routes with strict path containment, extension whitelist, and `maxUploadBytes` enforcement (`250 * 1024 * 1024` default).
- `bridge/workflow_integration.js`:
  - Export typed helper wrappers for every `/api/caption/*` endpoint plus `EventSource` wrapper (`subscribeCaptionJob`) with clean teardown.

- [ ] **Step 4: Run tests to verify they pass**

Run: `npm test`
Expected: All tests across `caption-builder.test.mjs`, `workers-static.test.mjs`, and `caption-api.test.mjs` PASS.

- [ ] **Step 5: Commit**

```bash
git add scripts/job-queue.mjs scripts/dev-server.mjs bridge/workflow_integration.js tests/caption-api.test.mjs
git commit -m "feat: add sequential caption job queue, SSE API, and upload endpoints"
```

---

### Task 5: Expand Motion Graphics Library to 16 Aspect-Safe Templates and Rebuild DRFX

**Files:**
- Modify: `scripts/generate-templates.mjs`
- Create: `tests/templates-build.test.mjs`

**Interfaces:**
- Consumes: `validateLuaBraceBalance` from `scripts/caption-builder.mjs` (in test)
- Produces: 16 `.setting` files in `library/motion/`, updated `library/manifest.json` (`counts.motion === 16`), and rebuilt `dist/FlowFX-Starter-Pack.drfx` containing 32 transitions, 20 effects, and 16 motion titles (68 total).

- [ ] **Step 1: Write failing tests in `tests/templates-build.test.mjs`**

Tests to verify:
1. Running `node scripts/generate-templates.mjs` produces `manifest.counts.transition === 32`, `manifest.counts.effect === 20`, and `manifest.counts.motion === 16`.
2. Motion items span all 5 categories (`Titles`, `Lower Third`, `Social Callout`, `Badges`, `Progress Bars`).
3. Every generated `.setting` file in `library/motion/` has balanced braces, `GroupOperator`, `UseFrameFormatSettings = 1`, zero hardcoded `Width = 1920`, and a `previewArchetype` field in `manifest.json`.
4. Running `node scripts/build-drfx.mjs` succeeds and creates a non-empty `dist/FlowFX-Starter-Pack.drfx`.

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test tests/templates-build.test.mjs`
Expected: FAIL (`manifest.counts.motion` is `4`, expected `16`, and existing motion titles hardcode `Width = 1920`).

- [ ] **Step 3: Upgrade `buildMotionTitleSetting` and expand `MOTION_SPECS` to 16 presets in `scripts/generate-templates.mjs`**

Implement 5 Fusion node builders inside `buildMotionSetting(spec)`:
- `title` (3 presets: `Pop Impact Title`, `Reels Center Hook`, `Split Kinetic Headline`)
- `lower_third` (4 presets: `Lower Third Clean`, `Lower Third Accent Bar`, `Lower Third Pill Tag`, `Lower Third Broadcast Line`)
- `callout` (3 presets: `Kinetic Callout`, `Social Handle Card`, `Subscribe CTA Banner`)
- `badge` (3 presets: `Live Status Badge`, `Chapter Number Badge`, `Corner Stamp Tag`)
- `progress_bar` (3 presets: `Top Edge Progress Bar`, `Bottom Accent Progress`, `Chapter Step Progress`)

Ensure every builder sets `UseFrameFormatSettings = 1` on `Background`/`TextPlus` nodes, uses `AnimCurves` (`Source = "Duration"`), exposes clean Inspector controls (`Title Text`, `Subtitle Text` where present, `Font Size`, `Accent Color`), and adds `previewArchetype` + `sampleText` to `manifest.json`.

- [ ] **Step 4: Run `npm run build` and `npm test`**

Run: `npm run build; npm test`
Expected: `Generated 32 transitions, 20 effects, 16 motion titles...`, `Built dist\FlowFX-Starter-Pack.drfx ... with 32 transitions, 20 effects, 16 motion titles.`, and all tests PASS.

- [ ] **Step 5: Commit**

```bash
git add scripts/generate-templates.mjs library/motion library/manifest.json tests/templates-build.test.mjs
git commit -m "feat: expand motion graphics library to 16 aspect-safe Fusion templates"
```

---

### Task 6: Caption Workbench UI, Motion Preview Cards, Documentation, and Full Verification

**Files:**
- Modify: `panel/index.html`
- Modify: `panel/styles.css`
- Modify: `panel/app.js`
- Modify: `PROGRESS.md`
- Modify: `README.md`

**Interfaces:**
- Consumes: `DESIGN.md` tokens; `bridge/workflow_integration.js` caption functions; `library/manifest.json` (`previewArchetype`, `sampleText`).

- [ ] **Step 1: Upgrade `panel/index.html` for the interactive `Caption` workbench**

Replace static `#phase2-panel` roadmap content with the live Caption Workbench structure following `DESIGN.md` and Taste Skill dashboard rules:
1. **Live Caption Preview Stage** at the top with `16:9` / `9:16` toggle and Play/Pause preview button, rendering actual current cue words in the selected preset style and `Highlight Color`.
2. **Visual Style Picker** (3 `<button type="button">` cards for `Pop Highlight`, `Karaoke`, `Minimal Clean`, each rendering a real mini typographic specimen showing how that preset differs, plus compact `Highlight Color` swatches and `Words per line` slider `2..6`).
3. **Honest Environment Strip** showing real detected readiness (`FFmpeg`, `Whisper`, `Device`, `Resolve`) and exact install command if `faster-whisper` is missing.
4. **Source & Run Controls** (Source toggle: `Local File` vs `Resolve Timeline`; real `<input type="file">` with visible `<label>` and selected file readout; Language select `Auto / Indonesian / English`; Model select `small / medium / base / tiny`; primary `Generate Captions` button + secondary `Run Sample Preview` button clearly labeled as offline sample).
5. **Job Progress & Queue Strip** (live progress bar with stage text, percentage, `Cancel` button, and clickable recent jobs list).
6. **Cue Editor & Export Bar** (empty/loading/error states with cause and next action; editable timestamped cue list; `Apply to Timeline`, `View .setting`, `Download .setting`, and `Download .srt` buttons).

- [ ] **Step 2: Style the Caption Workbench and 16 Motion Preview Archetypes in `panel/styles.css`**

- Apply `DESIGN.md` tokens (`--text-muted: #8b96ab` for AA compliance).
- Use hairline dividers (`border-top: 1px solid var(--border)`) instead of nested bordered cards.
- Add distinct visual preview geometry for Motion cards (`lower-third-bar`, `lower-third-pill`, `lower-third-line`, `callout-social`, `callout-cta`, `badge-live`, `badge-chapter`, `badge-stamp`, `progress-top`, `progress-bottom`, `progress-step`, `title-split`).
- Add responsive breakpoints for narrow dock (`360px`), standard dock (`480px`), and wider browser viewports (`>= 960px`) with zero horizontal overflow and `44px` minimum tap targets.
- Gate non-essential preview animations under `@media (prefers-reduced-motion: no-preference)`.

- [ ] **Step 3: Wire live Caption Workbench logic and Motion preview rendering in `panel/app.js`**

- Render custom Motion card thumbnail geometry based on `item.previewArchetype` and `item.sampleText`.
- On switching to `Caption` tab (or init), load `getCaptionEnv()` and `listCaptionJobs()`.
- Wire file upload (`uploadCaptionMedia`), job creation (`createCaptionJob`), live SSE progress (`subscribeCaptionJob` with polling fallback), cancel (`cancelCaptionJob`), live caption stage animation loop (respecting `prefers-reduced-motion` and Play/Pause toggle), inline cue text editing + preset/aspect/highlightColor/maxWords instant `rebuildCaptionJob`, `View .setting` modal, direct file downloads, and `Apply to Timeline`.
- Keep all comments clean per `antislop-code` (no decorative banners, no obvious restatements).

- [ ] **Step 4: Update `PROGRESS.md` and `README.md`**

Check off completed Phase 2 items in `PROGRESS.md`, update generated library counts (`32 Transitions, 20 Effects, 16 Motion Graphics = 68 Fusion macros`), and add concise Python `faster-whisper` + CUDA setup steps in `README.md`.

- [ ] **Step 5: Run full verification (Antislop Delivery Gate + Taste Skill local check + `npm test` + `npm run build`)**

1. Run `npm run build` and `npm test` and confirm 100% pass.
2. Run a Node contrast audit script checking every color pair in `panel/styles.css`.
3. Start local preview server (`node scripts/dev-server.mjs`) and run interactive browser click-through (desktop + narrow mobile/dock widths) checking:
   - `Motion` tab: 16 templates, all 5 category chips, live geometry previews, `View .setting`, `Apply to Timeline`.
   - `Caption` tab: environment strip, `16:9` / `9:16` stage toggle, all 3 visual style buttons, `Run Sample Preview` live progress bar -> completed cues -> inline cue edit -> instant rebuild -> `View .setting` modal -> Escape close -> `.setting` & `.srt` download responses, and `Cancel`/error states.
   - Zero console errors and zero horizontal overflow across breakpoints.
4. Run `antislop` Delivery Gate checks (zero em dashes in UI copy, zero placebo controls, all 3 UI states, keyboard navigation).

- [ ] **Step 6: Commit**

```bash
git add panel/index.html panel/styles.css panel/app.js PROGRESS.md README.md
git commit -m "feat: wire interactive Caption workbench UI and 16 Motion Graphics previews"
```
