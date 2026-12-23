# Phase 2 Design: Auto Caption and Motion Graphics Expansion

Date: 2026-12-23
Project: FlowFX Studio (DaVinci Resolve Studio Plugin Toolkit)
Status: Approved

## 1. Intent and Scope

Phase 2 turns FlowFX from a static preset launcher into an offline-first editing workbench with two new capabilities:

1. **Auto Caption (Local Whisper -> Fusion Text+):** Extract audio from an active DaVinci Resolve timeline or a local audio/video file, transcribe Indonesian and English speech with word-level timestamps via `faster-whisper`, preview and edit caption cues in the panel, and export editable animated Fusion `Text+` `.setting` macros plus `.srt` subtitles.
2. **Motion Graphics Expansion:** Grow the bundled Fusion motion template library from 4 basic titles to 16 duration-scalable templates across Titles, Lower Thirds, Social Callouts, Badges, and Progress Bars, packaged into `dist/FlowFX-Starter-Pack.drfx`.

### Goals

- Run and verify the full caption pipeline end to end on this Windows machine (FFmpeg + NVIDIA RTX 4050 6 GB), both when DaVinci Resolve Studio is open and when testing locally without Resolve.
- Keep all transcription, caption building, and template rendering 100% offline.
- Make every caption output editable in DaVinci Resolve (Fusion `Text+` macro with exposed Inspector parameters plus standard `.srt`).
- Rebuild the `Caption` tab and `Motion` preview cards under a documented `DESIGN.md` following Taste Skill dashboard craft and `antislop` (During mode).

### Non-Goals

- Phase 3 AI Rotoscope (`Roto` tab stays an honest coming-soon spec).
- Cloud speech-to-text APIs or external hosted services.
- Bundling third-party copyrighted media, fonts, or audio assets.

### Anti-Goals

- Placebo controls that show fake progress or fabricated transcripts when a user submits a real audio file.
- Uneditable burned-in video subtitles instead of native Fusion `Text+` / `.srt`.
- Cluttered AI dashboard clichés (stat cards with invented numbers, glowing decorative dots, nested bordered cards).

## 2. Constraints

- Runtime environment on current machine: Node `v26.15.0`, `ffmpeg` on PATH, NVIDIA GeForce RTX 4050 Laptop GPU (`6141 MiB` VRAM).
- Python runtime is not yet configured in PATH (`python.exe` points to WindowsApps alias), so the server must probe multiple candidate interpreters (`.venv\Scripts\python.exe`, `python`, `py -3`, `python3`), report real installation readiness via API, and never crash when Python or `faster-whisper` is absent.
- Zero external npm runtime dependencies are currently installed in `package.json`; keep the Node server and template/caption builders dependency-free using built-in Node APIs (`node:http`, `node:fs`, `node:child_process`, `node:test`).
- Fusion `.setting` files must follow DaVinci Resolve Lua table syntax (`GroupOperator`, `TextPlus`, `Background`, `RectangleMask`, `Merge`, `Transform`, `AnimCurves`) and scale cleanly when trimmed on the Edit page.

## 3. Approaches Considered

### Approach A: Dual-Source Pipeline + Node Caption Builder + 16 Motion Templates (Selected)

- Audio source supports both active Resolve timeline extraction and local audio/video file upload from the panel.
- Python worker (`workers/caption_worker.py`) handles `ffmpeg` audio normalization and `faster-whisper` word-level transcription (CUDA with CPU fallback), emitting NDJSON progress events.
- Node module (`scripts/caption-builder.mjs`) handles phrase grouping, `.srt` generation, and animated Fusion `Text+` `.setting` generation so switching presets or editing cue text rebuilds outputs instantly without re-running Whisper.
- Explicit "Run Sample Preview" button uses a labeled bilingual (ID/EN) sample transcript to exercise the real caption builder and file exports even before Python/`faster-whisper` is installed.
- `scripts/generate-templates.mjs` expands `MOTION_SPECS` to 16 Fusion templates across 5 categories.

Trade-off: Adds a lightweight file upload endpoint and sequential job queue in `dev-server.mjs`, in exchange for full local end-to-end testability without requiring Resolve to be open.

### Approach B: Resolve-Only Timeline Pipeline (Rejected)

- Only extracts audio from an open Resolve timeline and writes captions directly via Resolve Scripting API.
- Rejected because none of the transcription or Fusion output flow can be exercised or verified locally without DaVinci Resolve Studio running.

### Approach C: Native `whisper.cpp` Binary From Node (Rejected)

- Invokes a compiled `whisper-cli` GGML binary instead of Python `faster-whisper`.
- Rejected because `faster-whisper` (CTranslate2 CUDA) provides stronger Indonesian/English word-level timestamp alignment and directly aligns with Phase 3's Python GPU worker architecture.

## 4. Architecture and Component Contracts

### 4.1 Local Audio Extractor (`workers/audio_extractor.py`)

Normalizes input audio to mono 16 kHz 16-bit PCM WAV (`pcm_s16le`) for Whisper accuracy.

- `extract_from_file(input_path, output_wav, start_sec=None, end_sec=None)`:
  - Validates input file exists and `ffmpeg` is available via `shutil.which("ffmpeg")`.
  - Runs `ffmpeg -y` with optional `-ss` / `-to`, `-vn -ac 1 -ar 16000 -c:a pcm_s16le`.
  - Probes duration via `ffprobe` (fallback: WAV header byte length / `32000`).
  - Returns `{ wavPath, durationSec, sourceMode: "file", sourceName }`.
- `extract_from_resolve(output_wav, track_index=1, use_in_out=True)`:
  - Calls helper logic from `bridge/resolve_bridge.py` (`get_timeline_audio_segments`) to collect active timeline name, FPS, and audio track clip paths + source in/out offsets.
  - Single clip: direct `ffmpeg` trim and convert.
  - Multiple clips: builds an `ffmpeg` concat/adelay filter graph to mix clips onto a single 16 kHz mono WAV matching timeline timing.
  - Raises a clear, actionable error if Resolve is closed, timeline has no audio clips, or clip source files are offline.

### 4.2 Transcription Worker (`workers/caption_worker.py`)

Invoked by the Node job runner as a child process. Communicates over stdout using one JSON object per line (NDJSON).

- Probe mode: `python workers/caption_worker.py --probe`
  - Outputs one JSON object:
    `{ "pythonVersion": "...", "ffmpeg": true|false, "fasterWhisper": true|false, "cuda": true|false, "gpuName": "..."|null, "recommendedDevice": "cuda"|"cpu" }`
- Transcribe mode: `python workers/caption_worker.py --config <job-config.json>`
  - Config fields: `jobId`, `sourceMode` (`"file"` | `"resolve"`), `inputPath`, `outputDir`, `language` (`"auto"` | `"id"` | `"en"`), `model` (`"small"` | `"medium"` | `"base"` | `"tiny"`), `trackIndex`, `useInOut`.
  - Progress events:
    - `{"event":"progress","stage":"extract","percent":10,"message":"Extracting 16 kHz mono audio via FFmpeg"}`
    - `{"event":"progress","stage":"transcribe","percent":20..92,"message":"Transcribing segment 4/12 (id)"}` (percentage derived from `segment.end / durationSec`)
    - `{"event":"complete","transcriptPath":"...","detectedLanguage":"id","durationSec":18.4,"wordCount":46}`
    - `{"event":"error","stage":"...","error":"Human-readable reason and fix"}`
  - Uses `WhisperModel(model, device=device, compute_type="float16" if device=="cuda" else "int8")` with automatic retry on `cpu` (`int8`) if CUDA initialization fails.
  - Calls `model.transcribe(wav_path, language=None if lang=="auto" else lang, word_timestamps=True, vad_filter=True)`.
  - Writes `transcript.json` in `outputDir`:
    `{ "language": "id", "durationSec": 18.4, "words": [{ "word": "Halo", "start": 0.12, "end": 0.45, "probability": 0.96 }] }`.
- Dependencies documented in `workers/requirements.txt`: `faster-whisper>=1.0.3`, optional CUDA runtime libraries (`nvidia-cublas-cu12`, `nvidia-cudnn-cu12`) with Windows `os.add_dll_directory()` bootstrapping in `caption_worker.py` so CUDA works on RTX 4050 without manual system-wide cuDNN installation.
- Offline model policy: supports an optional `localModelsDir` / `FLOWFX_WHISPER_MODELS_DIR` and `localOnly` flag (`local_files_only=True`). Default behavior allows one-time local HuggingFace cache download when the user installs `faster-whisper` and runs their first job, then runs 100% offline from cache; when `localOnly` is enabled, refuses network fetches and reports the missing local model path.
- Provisioning Python `.venv` and downloading Whisper weights is deferred to user setup; Phase 2 delivers the complete worker, environment probe, `workers/requirements.txt`, and full local verification via Sample Preview, unit tests, and API/browser tests.

### 4.3 Caption Phrase Grouper and Fusion Text+ Builder (`scripts/caption-builder.mjs`)

Pure ES module in Node.js (zero external deps, unit tested with `node --test`).

- `groupWordsIntoCues(words, options)`:
  - Options: `aspect` (`"16:9"` | `"9:16"`, default `"16:9"`), `maxWordsPerCue` (default `4` for `16:9`, `3` for `9:16`, clamped `1..8`), `maxCharsPerLine` (default `28` for `16:9`, `16` for `9:16`), `pauseGapSec` (default `0.45`).
  - Splits cues when word count reaches `maxWordsPerCue`, character length exceeds `maxCharsPerLine`, gap from previous word exceeds `pauseGapSec`, or previous word ends with sentence punctuation (`.`, `?`, `!`).
  - Returns array of cues: `{ id: "cue-1", index: 0, start, end, text, words: [{ word, start, end }] }`.
- `buildSrt(cues, options)`:
  - Formats valid SubRip `.srt` (`HH:MM:SS,mmm --> HH:MM:SS,mmm`) with UTF-8 output.
  - Supports `offsetSec` (default `0`; set to Resolve Mark-In timeline offset when extracted from a mid-timeline In/Out range so `.srt` aligns to timeline timecode).
- `buildCaptionFusionSetting(cues, options)`:
  - Options: `preset` (`"pop-highlight"` | `"karaoke"` | `"minimal-clean"`), `aspect` (`"16:9"` | `"9:16"`), `highlightColor` (hex string, default `"#f59e0b"` for Pop Highlight, `"#14b8a6"` for Karaoke), `fps` (default `24`), `jobName`.
  - Uses `UseFrameFormatSettings = 1` on `TextPlus` (never hardcoded 1920x1080) so captions scale cleanly on both 16:9 and 9:16 vertical Reels/Shorts timelines.
  - Timing stays 0-based relative to the start of the Fusion Composition clip.
  - Generates a valid DaVinci Resolve Fusion `GroupOperator` macro (`FlowFX_Caption_<Preset>`) containing:
    - Live Resolve Inspector controls: `Font`, `Font Size`, `Vertical Position (Y)`, `Base Text Color`, `Box Opacity` (for Pop Highlight).
    - **Per-word color highlighting strategy (builder call):** Uses Fusion's native `CharacterLevelStyling` modifier baked with frame-keyframed per-word RGB color and scale ranges on proportional `Open Sans` (avoiding kerning drift). Because `CharacterLevelStyling` bakes RGB keyframes per word, `Highlight Color` is selected in the FlowFX panel UI and rebuilt instantaneously via `/rebuild` rather than exposed as a broken single-color Inspector picker.
    - `captionText = TextPlus` driven by a deterministic Lua `StyledText` cue lookup expression + `CharacterLevelStyling` word-highlight keyframes.
    - `captionTransform = Transform` with a frame-accurate Lua expression on `Size` (and vertical lift for Karaoke) anchored to each cue's start frame.
    - Preset visual definitions (font sizes adjust automatically for `9:16` vertical framing):
      1. `pop-highlight` (**Pop Highlight**): Bold uppercase/title display, `Open Sans` Bold, `Size = 0.072` (`0.058` on 9:16), `Y = 0.22` (`0.26` on 9:16), dark slate backing shading (`ShadingElement` 2), active word highlighted via `CharacterLevelStyling` in chosen `highlightColor` (default `#f59e0b`), snappy scale pop (`0.88 -> 1.06 -> 1.0` over first 4 frames).
      2. `karaoke` (**Karaoke**): Word-by-word color sweep via `CharacterLevelStyling` (spoken words white, active word in `highlightColor` default `#14b8a6`, upcoming words dimmed), `Open Sans` Bold, `Size = 0.066` (`0.054` on 9:16), `Y = 0.20` (`0.25` on 9:16), subtle vertical lift (`+0.008`) per word switch.
      3. `minimal-clean` (**Minimal Clean**): `Open Sans` SemiBold, `Size = 0.052` (`0.044` on 9:16), `Y = 0.14` (`0.20` on 9:16), subtle drop shadow (`ShadingElement` 3), smooth opacity fade in/out over 3 frames, no box background.
- `getSampleTranscript()`:
  - Deterministic bilingual Indonesian + English sample word list (6 seconds, ~18 words, explicitly tagged `isSample: true`) used only when the user clicks "Run Sample Preview".

### 4.4 Job Queue and Server API (`scripts/job-queue.mjs`, `scripts/dev-server.mjs`, `bridge/resolve_bridge.py`, `bridge/workflow_integration.js`)

- **Job storage:** `dist/captions/<jobId>/` holds `config.json`, `transcript.json`, `cues.json`, `captions.srt`, and `captions-<preset>.setting`. `dist/` is gitignored.
- **Sequential queue:** One active transcription job runs at a time to avoid GPU VRAM contention on 6 GB laptops; additional jobs sit in `queued` state until their turn.
- **Python interpreter discovery:** Checks in order:
  1. `process.env.FLOWFX_PYTHON`
  2. `<ROOT>/.venv/Scripts/python.exe` (Windows) or `<ROOT>/.venv/bin/python` (POSIX)
  3. `python`, `py -3`, `python3` (verified by actually running `-c "import sys; print(sys.version)"` so WindowsApps stubs are detected as unavailable rather than crashing silently).
- **HTTP API endpoints in `scripts/dev-server.mjs`:**
  - `GET /api/caption/env`: Returns `{ pythonAvailable, pythonPath, ffmpegAvailable, fasterWhisperAvailable, cudaAvailable, gpuName, resolveConnected, installHint }`.
  - `POST /api/caption/upload`: Streams raw request body (max 250 MB) to `dist/captions/uploads/<timestamp>-<safeName>`. Validates extension (`.mp4`, `.mov`, `.mkv`, `.webm`, `.wav`, `.mp3`, `.m4a`, `.flac`, `.ogg`). Returns `{ ok: true, filePath, fileName, sizeBytes }`.
  - `POST /api/caption/jobs`: Enqueues a caption job (`sourceMode`: `"file"` | `"resolve"` | `"sample"`, `filePath`, `language`, `model`, `preset`, `maxWordsPerCue`, `fps`). Returns `202 { ok: true, job }`.
  - `GET /api/caption/jobs`: Returns `{ ok: true, jobs: [...] }` (most recent 15 jobs).
  - `GET /api/caption/jobs/:id`: Returns full job state including `cues` and artifact paths.
  - `GET /api/caption/jobs/:id/stream`: SSE stream (`text/event-stream`) emitting `job` snapshots on every progress tick, rebuild, or completion, plus heartbeat comments every 15s.
  - `POST /api/caption/jobs/:id/rebuild`: Accepts `{ preset, maxWordsPerCue, fps, cues? }`. Rebuilds `cues.json`, `captions.srt`, and `captions-<preset>.setting` in Node immediately and returns updated job.
  - `POST /api/caption/jobs/:id/cancel`: Kills active child process if running and marks job `cancelled`.
  - `POST /api/caption/jobs/:id/apply`: Calls `resolve_bridge.py` with `action: "apply_caption"` (inserts Fusion Composition and pastes `captions-<preset>.setting`), or returns honest offline preview response if Resolve is not connected.
  - `GET /api/caption/jobs/:id/download?format=setting|srt|json`: Serves the generated artifact with `Content-Disposition: attachment`.
- **Resolve bridge additions (`bridge/resolve_bridge.py`):**
  - `action = "extract_audio_meta"`: Reads active timeline name, FPS, Mark-In/Out timeline offset (`timelineOffsetSec`), and audio track clip file paths + offsets.
  - `action = "apply_caption"`: Moves playhead to Mark-In (if extracted from In/Out) or keeps current playhead, inserts a Fusion Composition via `InsertFusionCompositionIntoTimeline()`, and pastes `captions-<preset>.setting`. Because DaVinci Resolve's Scripting API inserts a fixed default-duration (~5s) Fusion Composition and exposes no resize method, the response includes `{ insertedAt, expectedDurationSec, actionNote }` so the UI explicitly instructs the editor to drag-extend the Fusion clip to `expectedDurationSec` (or import the matching `.srt` file directly onto a Resolve Subtitle Track).

### 4.5 Motion Graphics Library Expansion (`scripts/generate-templates.mjs`)

Expand `MOTION_SPECS` from 4 to 16 Fusion `.setting` templates, automatically packaged by `scripts/build-drfx.mjs` into `Edit/Titles/FlowFX/` inside `dist/FlowFX-Starter-Pack.drfx`.

Builder archetypes in `scripts/generate-templates.mjs`:
1. `title` (3 presets):
   - `Pop Impact Title` (existing)
   - `Reels Center Hook` (existing)
   - `Split Kinetic Headline` (new: primary + secondary line staggered reveal)
2. `lower_third` (4 presets):
   - `Lower Third Clean` (existing)
   - `Lower Third Accent Bar` (new: vertical amber bar + slide-in name and role)
   - `Lower Third Pill Tag` (new: rounded dark backing card + name/role text)
   - `Lower Third Broadcast Line` (new: horizontal wipe divider + two-line speaker label)
3. `callout` (3 presets):
   - `Kinetic Callout` (existing)
   - `Social Handle Card` (new: `@handle` badge card with accent dot + pop-up entrance)
   - `Subscribe CTA Banner` (new: compact lower bar with label and action pill)
4. `badge` (3 presets):
   - `Live Status Badge` (new: solid status pill + crisp text)
   - `Chapter Number Badge` (new: framed `01 / INTRO` chapter marker)
   - `Corner Stamp Tag` (new: upper-right framed editorial tag)
5. `progress_bar` (3 presets):
   - `Top Edge Progress Bar` (new: full-width 8px top bar animating width `0 -> 1` via `AnimCurves` Duration)
   - `Bottom Accent Progress` (new: lower-edge bar with subtle track background)
   - `Chapter Step Progress` (new: thicker rounded lower-third progress meter with label)

Every archetype uses valid Fusion nodes (`Background`, `RectangleMask`, `TextPlus`, `Merge`, `Transform`, `AnimCurves` with `Source = "Duration"`), sets `UseFrameFormatSettings = 1` (aspect-safe across 16:9 and 9:16 Reels/Shorts timelines instead of hardcoded 1920x1080), exposes clean Inspector controls (`Title Text`, `Subtitle Text` where applicable, `Font Size`, `Accent Color`), and gets a matching visual preview class in `panel/styles.css` + `panel/app.js` so each card previews its actual geometry (lower-third bar, badge tag, progress fill, or kinetic title).

## 5. UI Design Direction (`DESIGN.md` + Taste Skill + antislop During)

A dedicated `DESIGN.md` will be added at the repository root capturing the visual system:

- **Design Read:** `Reading this as: dockable DaVinci Resolve plugin workbench for video editors, in a dark studio instrument style, dial ENERGY 2 / RHYTHM 2 / MOTION 2.`
- **Palette (2 core + 1 accent + neutrals, WCAG AA >= 4.5:1 verified):**
  - Ground/surfaces: `#111318` (canvas), `#181b22` (panel), `#20242d` (surface), `#2a2f3a` (raised control), `#373e4c` (border).
  - Ink: `#f1f4f9` (primary, >14:1 on panel), `#a5b0c4` (secondary, >7:1 on panel), `#8b96ab` (muted text upgraded from `#78849a` to guarantee >=4.5:1 AA on `#20242d`!).
  - Deliberate accent: `#f59e0b` (amber, `#111318` ink on amber).
  - Semantic status only: `#14b8a6` (teal timing/playhead), `#22c55e` (connected/completed), `#f87171` (error).
- **Typography:** `Plus Jakarta Sans` (fallback `Segoe UI`, system-ui) for controls and copy; `JetBrains Mono` strictly for timecodes, durations, and file paths.
- **Taste Skill Dashboard Rules for the `Caption` Tab:**
  1. **Start inside the task:** Place a live Caption Preview Stage at the top of the `Caption` tab with a `16:9` / `9:16` aspect toggle showing real rendered text in the selected preset (`Pop Highlight`, `Karaoke`, or `Minimal Clean`) and chosen `Highlight Color`, paired with a Play/Pause preview toggle (stops under `prefers-reduced-motion: reduce`).
  2. **Visual choice buttons preview the real difference:** The 3 style buttons display distinct mini typographic specimens (box highlight, word-sweep underline, clean minimal subtitle) instead of identical text chips.
  3. **Flat hierarchy, no nested boxes:** Group Environment, Source, Style, Progress/Queue, and Cue Editor using clean hairline dividers and deliberate spacing instead of bordered cards stacked inside bordered cards.
  4. **Honest environment readout:** Compact single-row readiness strip from `/api/caption/env` (FFmpeg, Whisper worker, Device, Resolve). If `faster-whisper` is not installed, show the exact install command (`pip install -r workers/requirements.txt`) right beside the status without hiding the Sample Preview workflow.
  5. **Real controls and 3 complete UI states:**
     - Empty state: Explains how to start (upload audio/video, connect Resolve timeline, or click "Run Sample Preview").
     - Running state: Real stage name, percentage bar, elapsed status, and working `Cancel` button; job queue list shows queued/completed/cancelled/failed jobs with ability to load any completed job into the cue editor.
     - Error state: Displays exact worker/upload error text and recovery action.
     - Cue editor: Displays real timestamped cues (`00:00.12 - 00:01.40`), inline text editing, live word-per-cue slider (`2..6`), instant `Rebuild` (no re-transcription), plus working `Apply to Timeline`, `View .setting`, `Download .setting`, and `Download .srt`.
  6. **Accessibility & Responsive Reflow:**
     - Native `<button>`, `<label for>`, `aria-live="polite"` on progress/status, `:focus-visible` 2px amber ring, Escape closes modals, `cursor: pointer` on enabled controls, `44px` minimum tap targets.
     - Reflows cleanly across narrow Resolve dock (`360px`), standard dock (`480px`), and wider desktop browser viewports (`>= 960px`, optional side-by-side layout when wide enough) with zero horizontal scroll.

## 6. Verification Plan

1. **Automated Unit Tests (`node --test`):**
   - `tests/caption-builder.test.mjs`: Tests `groupWordsIntoCues` (Indonesian/English punctuation, pause gaps, max words/chars), `buildSrt` timecode formatting, `buildCaptionFusionSetting` output structure for all 3 presets (`pop-highlight`, `karaoke`, `minimal-clean`).
   - `tests/templates-and-queue.test.mjs`: Verifies `npm run generate` produces 32 transitions, 20 effects, and 16 motion templates across 5 categories, every `.setting` file has balanced braces and valid `GroupOperator`, and `build:drfx` packages all 68 `.setting` files into `dist/FlowFX-Starter-Pack.drfx`.
   - API integration test against `dev-server.mjs`: Tests `/api/caption/env`, `/api/caption/jobs` (sample mode), SSE/status completion, `/rebuild` after cue edit, and `/download?format=setting` + `/download?format=srt`.
2. **Contrast & Browser Verification:**
   - Verify all text/background hex pairs meet WCAG AA (4.5:1 normal, 3:1 large/UI).
   - Start local preview server, inspect rendered UI and click through every control in `Motion` (16 presets across 5 categories) and `Caption` (source switch, style preview, Sample Preview job progress, cue edit + rebuild, modal view `.setting`, downloads, mobile/narrow width reflow, zero console errors).
   - Run Taste Skill local check (`look.mjs`) if Chromium/Edge is available, or verify via built-in browser inspection and report exact results.

## 7. Left to the Builder

- Exact Lua helper expression structure inside `captionText` so long transcripts avoid Resolve expression character limits (e.g., compact cue lookup table in `FrameRenderScript` vs inline `StyledText` expression; builder must verify balanced Lua syntax and test with multi-cue Indonesian + English strings including quotes/apostrophes).
- Exact CSS keyframe definitions for the 12 new Motion Graphics preview thumbnails in `panel/styles.css`.
- Exact SSE reconnection/fallback polling interval in `panel/app.js` if SSE closes unexpectedly.
