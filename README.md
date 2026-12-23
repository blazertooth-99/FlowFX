# FlowFX (MVP - Phase 1)

Modular offline editing toolkit plugin for DaVinci Resolve Studio. Built on native Fusion `.setting` / `.drfx` macros (with CapCut-inspired transition and effect archetypes), a local asset indexer, and the DaVinci Resolve Scripting API.

## Architecture

- `scripts/generate-templates.mjs` generates DaVinci Resolve Fusion `.setting` macros (using `AnimCurves` so durations adapt automatically on the Edit page) and writes `library/manifest.json`.
- `scripts/build-drfx.mjs` packages the generated macros into `dist/FlowFX-Starter-Pack.drfx` for one-click install into DaVinci Resolve.
- `bridge/resolve_bridge.py` connects to DaVinci Resolve Studio via `DaVinciResolveScript` to apply Fusion macros, insert overlays with automatic `CompositeMode`, and drop SFX at the playhead.
- `bridge/workflow_integration.js` provides the Electron / Workflow Integration adapter with an automatic offline Preview Mode when opened outside DaVinci Resolve.
- `panel/` contains the dockable UI matching the Figma wireframe.

## Quick Start

```bash
# 1. Generate all Fusion .setting templates, manifest.json, and the .drfx installer
npm run build

# 2. Preview and test the dockable panel in your browser
npm run dev
```

Open `http://localhost:4173` to test search, category filters, hover motion previews, inspector controls, and inspect bridge payloads.

## Installing into DaVinci Resolve

### Option A: One-click `.drfx` pack (works in Free & Studio)
1. Run `npm run build`.
2. Double-click `dist/FlowFX-Starter-Pack.drfx`.
3. Open DaVinci Resolve -> **Effects** -> **Video Transitions -> FlowFX** and **Effects -> FlowFX**.

### Option B: Dockable Workflow Integration Panel (DaVinci Resolve Studio)
1. Copy or symlink this folder into DaVinci Resolve's Workflow Integration Plugins directory:
   - Windows: `C:\ProgramData\Blackmagic Design\DaVinci Resolve\Support\Workflow Integration Plugins\FlowFX`
   - macOS: `/Library/Application Support/Blackmagic Design/DaVinci Resolve/Workflow Integration Plugins/FlowFX`
2. Restart DaVinci Resolve Studio and open **Workspace -> Workflow Integration -> FlowFX**.

## Adding Your Own Overlays & SFX

Place royalty-free `.mp4`/`.mov` files into `library/overlays/` and `.wav`/`.mp3` files into `library/sfx/`, then re-run `npm run generate` so they are indexed automatically into `library/manifest.json`.
