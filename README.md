# FlowFX Studio

Modular offline editing toolkit plugin for DaVinci Resolve Studio. Built on native Fusion `.setting` / `.drfx` macros, an offline `faster-whisper` Auto Caption pipeline, a local asset indexer, and the DaVinci Resolve Scripting API.

## Architecture

- `scripts/generate-templates.mjs` generates 68 DaVinci Resolve Fusion `.setting` macros (32 transitions, 20 effects, and 16 aspect-safe motion graphics using `UseFrameFormatSettings = 1` and `AnimCurves`) and writes `library/manifest.json`.
- `scripts/build-drfx.mjs` packages the generated macros into `dist/FlowFX-Starter-Pack.drfx` for one-click installation into DaVinci Resolve.
- `scripts/caption-builder.mjs` groups word-level transcripts into 16:9 or 9:16 cues and emits editable Fusion `Text+` `.setting` macros (`Pop Highlight`, `Karaoke`, `Minimal Clean`) plus `.srt` subtitles.
- `scripts/job-queue.mjs` and `scripts/dev-server.mjs` run a sequential caption job queue with file uploads, Server-Sent Events progress streaming, instant preset rebuilds, and offline Sample Preview.
- `workers/audio_extractor.py` and `workers/caption_worker.py` normalize local files or active Resolve timeline audio with FFmpeg and transcribe Indonesian and English speech locally with `faster-whisper` (CUDA GPU with CPU fallback).
- `bridge/resolve_bridge.py` and `bridge/workflow_integration.js` connect to DaVinci Resolve Studio via `DaVinciResolveScript` with automatic offline Preview Mode when Resolve is closed.
- `panel/` contains the dockable UI following `DESIGN.md`.

## Quick Start

```bash
# 1. Generate all 68 Fusion .setting templates, manifest.json, and dist/FlowFX-Starter-Pack.drfx
npm run build

# 2. Run automated unit and API tests
npm test

# 3. Preview and test the dockable panel in your browser
npm run dev
```

Open `http://127.0.0.1:4173` to test transitions, effects, 16 motion graphics previews, and the interactive Auto Caption workbench.

## Optional Local Whisper Setup (Real Audio Transcription)

Requires FFmpeg on `PATH` and Python 3.11+:

```powershell
python -m venv .venv
.\.venv\Scripts\activate
pip install -r workers/requirements.txt
```

For NVIDIA GPUs on Windows (such as RTX 4050) without system-wide cuDNN 9 installed, uncomment `nvidia-cublas-cu12` and `nvidia-cudnn-cu12` in `workers/requirements.txt` before installing. `workers/caption_worker.py` automatically registers their Windows DLL paths at startup.

## Installing into DaVinci Resolve

### Option A: One-click `.drfx` pack (works in Free and Studio)
1. Run `npm run build`.
2. Double-click `dist/FlowFX-Starter-Pack.drfx`.
3. Open DaVinci Resolve: **Effects > Video Transitions > FlowFX**, **Effects > FlowFX**, and **Titles > FlowFX**.

### Option B: Dockable Workflow Integration Panel (DaVinci Resolve Studio)
1. Copy or symlink this folder into DaVinci Resolve's Workflow Integration Plugins directory:
   - Windows: `C:\ProgramData\Blackmagic Design\DaVinci Resolve\Support\Workflow Integration Plugins\FlowFX`
   - macOS: `/Library/Application Support/Blackmagic Design/DaVinci Resolve/Workflow Integration Plugins/FlowFX`
2. Restart DaVinci Resolve Studio and open **Workspace > Workflow Integration > FlowFX**.

## Adding Your Own Overlays and SFX

Place royalty-free `.mp4`/`.mov` files into `library/overlays/` and `.wav`/`.mp3` files into `library/sfx/`, then re-run `npm run generate` so they are indexed automatically into `library/manifest.json`.
