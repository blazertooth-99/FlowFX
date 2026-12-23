#!/usr/bin/env python3
"""
FlowFX Studio - DaVinci Resolve Studio Scripting API Bridge

Invoked by the FlowFX Workflow Integration panel (or CLI) with a JSON action payload.
Requires DaVinci Resolve Studio with External Scripting enabled.
"""

import json
import os
import sys
import time
from pathlib import Path


def load_resolve():
    """Locate and connect to DaVinciResolveScript across Windows/macOS/Linux."""
    default_module_paths = [
        r"C:\ProgramData\Blackmagic Design\DaVinci Resolve\Support\Developer\Scripting\Modules",
        "/Library/Application Support/Blackmagic Design/DaVinci Resolve/Developer/Scripting/Modules",
        "/opt/resolve/Developer/Scripting/Modules",
    ]
    for mod_path in default_module_paths:
        if os.path.isdir(mod_path) and mod_path not in sys.path:
            sys.path.append(mod_path)

    try:
        import DaVinciResolveScript as dvr  # type: ignore
    except ImportError as exc:
        raise RuntimeError(
            "DaVinciResolveScript module not found. Ensure DaVinci Resolve Studio is installed."
        ) from exc

    resolve = dvr.scriptapp("Resolve")
    if not resolve:
        raise RuntimeError(
            "Unable to connect to DaVinci Resolve Studio. Open Resolve and enable External Scripting."
        )
    return resolve


def get_or_create_bin(media_pool, bin_name: str):
    root = media_pool.GetRootFolder()
    for folder in root.GetSubFolderList() or []:
        if folder.GetName() == bin_name:
            media_pool.SetCurrentFolder(folder)
            return folder
    created = media_pool.AddSubFolder(root, bin_name)
    if created:
        media_pool.SetCurrentFolder(created)
    return created or root


def get_status(resolve):
    pm = resolve.GetProjectManager()
    project = pm.GetCurrentProject() if pm else None
    timeline = project.GetCurrentTimeline() if project else None
    return {
        "connected": True,
        "product": resolve.GetProductName(),
        "version": resolve.GetVersionString(),
        "project": project.GetName() if project else None,
        "timeline": timeline.GetName() if timeline else None,
        "fps": timeline.GetSetting("timelineFrameRate") if timeline else None,
        "playhead": timeline.GetCurrentTimecode() if timeline else None,
    }


def apply_fusion_macro(resolve, project, timeline, payload, root_dir: Path):
    rel_path = payload.get("filePath")
    if not rel_path:
        raise ValueError("Missing filePath in payload.")

    macro_path = (root_dir / rel_path).resolve()
    if not macro_path.is_file():
        raise FileNotFoundError(f"Fusion macro not found: {macro_path}")

    kind = payload.get("kind", "fusion_transition")
    item = timeline.InsertFusionCompositionIntoTimeline()
    if not item:
        raise RuntimeError("Failed to insert Fusion Composition at playhead.")

    # Give Resolve a brief moment to instantiate the Fusion composition
    time.sleep(0.35)
    fu = resolve.Fusion()
    comp = fu.GetCurrentComp() if fu else None
    if not comp:
        raise RuntimeError(
            "Inserted Fusion Composition, but no active Fusion comp was returned. Open the Fusion page or retry."
        )

    macro_data = fu.readfile(str(macro_path))
    if not macro_data:
        raise RuntimeError(f"Could not read macro file: {macro_path}")

    comp.StartUndo(f"FlowFX Apply {payload.get('name', 'Macro')}")
    comp.Paste(macro_data)
    comp.EndUndo()

    return {
        "applied": True,
        "kind": kind,
        "timelineItem": item.GetName(),
        "playhead": timeline.GetCurrentTimecode(),
        "macroPath": str(macro_path),
    }


def apply_media_asset(project, timeline, payload, root_dir: Path):
    rel_path = payload.get("filePath")
    if not rel_path:
        raise ValueError("Missing filePath in payload.")

    asset_path = (root_dir / rel_path).resolve()
    if not asset_path.is_file():
        raise FileNotFoundError(f"Asset file not found: {asset_path}")

    media_pool = project.GetMediaPool()
    bin_name = "FlowFX_Overlays" if payload.get("kind") == "video_overlay" else "FlowFX_SFX"
    get_or_create_bin(media_pool, bin_name)

    imported = media_pool.ImportMedia([str(asset_path)])
    if not imported:
        raise RuntimeError(f"Failed to import media asset: {asset_path}")

    clip = imported[0]
    track_index = int(payload.get("trackIndex", 2))
    appended = media_pool.AppendToTimeline([{"mediaPoolItem": clip, "trackIndex": track_index}])
    if not appended:
        raise RuntimeError("Failed to append asset to timeline.")

    timeline_item = appended[0]
    blend_mode = payload.get("blendMode")
    if payload.get("kind") == "video_overlay" and blend_mode:
        timeline_item.SetProperty("CompositeMode", blend_mode)

    return {
        "applied": True,
        "kind": payload.get("kind"),
        "assetPath": str(asset_path),
        "blendMode": blend_mode,
        "trackIndex": track_index,
        "playhead": timeline.GetCurrentTimecode(),
    }


def main():
    root_dir = Path(__file__).resolve().parent.parent
    raw = sys.stdin.read().strip() if not sys.argv[1:] else sys.argv[1]
    request = json.loads(raw) if raw else {"action": "status"}
    action = request.get("action", "status")

    try:
        resolve = load_resolve()
        if action == "status":
            print(json.dumps({"ok": True, "data": get_status(resolve)}))
            return

        pm = resolve.GetProjectManager()
        project = pm.GetCurrentProject()
        timeline = project.GetCurrentTimeline() if project else None
        if not project or not timeline:
            raise RuntimeError("No active project or timeline is open in DaVinci Resolve.")

        if action == "apply":
            kind = request.get("kind")
            if kind in ("fusion_transition", "fusion_effect", "fusion_title"):
                res = apply_fusion_macro(resolve, project, timeline, request, root_dir)
            elif kind in ("video_overlay", "audio_sfx"):
                res = apply_media_asset(project, timeline, request, root_dir)
            else:
                raise ValueError(f"Unsupported kind: {kind}")

            print(json.dumps({"ok": True, "data": res}))
            return

        raise ValueError(f"Unknown action: {action}")
    except Exception as exc:
        print(json.dumps({"ok": False, "error": str(exc)}))
        sys.exit(1)


if __name__ == "__main__":
    main()
