#!/usr/bin/env python3
"""
FlowFX Studio - DaVinci Resolve Studio Scripting API Bridge

Invoked by the FlowFX Workflow Integration panel (or CLI) with a JSON action payload.
Requires DaVinci Resolve Studio with External Scripting enabled.
"""

import json
import os
import re
import sys
import time
from pathlib import Path


def parse_fps(raw, default: float = 24.0) -> float:
    match = re.match(r"^\s*(\d+(?:\.\d+)?)", str(raw or ""))
    if not match:
        return default
    val = float(match.group(1))
    return val if val > 0 else default


def frames_to_timecode(total_frames: int, fps: float) -> str:
    rate = max(1, int(round(fps)))
    frames = max(0, int(total_frames))
    f = frames % rate
    total_sec = frames // rate
    s = total_sec % 60
    m = (total_sec // 60) % 60
    h = total_sec // 3600
    return f"{h:02d}:{m:02d}:{s:02d}:{f:02d}"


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


def get_timeline_audio_meta(project, timeline, track_index: int = 1, use_in_out: bool = True):
    fps = parse_fps(timeline.GetSetting("timelineFrameRate"), 24.0)

    start_frame = int(timeline.GetStartFrame())
    end_frame = int(timeline.GetEndFrame())
    in_out_start = start_frame
    in_out_end = end_frame

    if use_in_out and hasattr(timeline, "GetMarkInOut"):
        marks = timeline.GetMarkInOut() or {}
        audio_marks = marks.get("audio") or marks.get("video") or {}
        if isinstance(audio_marks, dict):
            if audio_marks.get("in") is not None:
                in_out_start = start_frame + int(audio_marks["in"])
            if audio_marks.get("out") is not None:
                in_out_end = start_frame + int(audio_marks["out"])

    items = timeline.GetItemListInTrack("audio", int(track_index)) or []
    segments = []
    for item in items:
        item_start = int(item.GetStart())
        item_end = int(item.GetEnd())
        if item_end <= in_out_start or item_start >= in_out_end:
            continue

        mp_item = item.GetMediaPoolItem()
        if not mp_item:
            continue
        file_path = mp_item.GetClipProperty("File Path")
        if not file_path:
            continue

        clip_left_offset = int(item.GetLeftOffset()) if hasattr(item, "GetLeftOffset") else 0
        overlap_start = max(item_start, in_out_start)
        overlap_end = min(item_end, in_out_end)
        trim_in_frames = clip_left_offset + (overlap_start - item_start)
        dur_frames = max(1, overlap_end - overlap_start)

        segments.append(
            {
                "name": item.GetName(),
                "filePath": file_path,
                "sourceStartSec": round(trim_in_frames / fps, 3),
                "sourceEndSec": round((trim_in_frames + dur_frames) / fps, 3),
                "durationSec": round(dur_frames / fps, 3),
                "relativeStartSec": round((overlap_start - in_out_start) / fps, 3),
            }
        )

    return {
        "project": project.GetName(),
        "timeline": timeline.GetName(),
        "fps": fps,
        "timelineOffsetSec": round(max(0, in_out_start - start_frame) / fps, 3),
        "trackIndex": int(track_index),
        "segments": segments,
    }


def apply_caption_macro(resolve, project, timeline, payload, root_dir: Path):
    rel_path = payload.get("filePath")
    if not rel_path:
        raise ValueError("Missing filePath in payload.")

    captions_root = (root_dir / "dist" / "captions").resolve()
    macro_path = Path(rel_path)
    if not macro_path.is_absolute():
        macro_path = (root_dir / rel_path).resolve()
    else:
        macro_path = macro_path.resolve()

    if os.path.commonpath([str(captions_root), str(macro_path)]) != str(captions_root):
        raise ValueError("Caption macro path must reside inside dist/captions.")
    if not macro_path.is_file():
        raise FileNotFoundError(f"Caption macro not found: {macro_path}")

    timeline_offset = float(payload.get("timelineOffsetSec") or 0.0)
    if timeline_offset > 0 and hasattr(timeline, "SetCurrentTimecode"):
        fps = parse_fps(timeline.GetSetting("timelineFrameRate"), 24.0)
        target_frame = int(timeline.GetStartFrame()) + int(round(timeline_offset * fps))
        timeline.SetCurrentTimecode(frames_to_timecode(target_frame, fps))

    item = timeline.InsertFusionCompositionIntoTimeline()
    if not item:
        raise RuntimeError("Failed to insert Fusion Composition at playhead.")

    time.sleep(0.35)
    fu = resolve.Fusion()
    comp = fu.GetCurrentComp() if fu else None
    if not comp:
        raise RuntimeError(
            "Inserted Fusion Composition, but no active Fusion comp was returned. Open the Fusion page or retry."
        )

    macro_data = fu.readfile(str(macro_path))
    if not macro_data:
        raise RuntimeError(f"Could not read caption macro file: {macro_path}")

    comp.StartUndo("FlowFX Apply Auto Captions")
    comp.Paste(macro_data)
    comp.EndUndo()

    expected_duration = float(payload.get("durationSec") or 0)
    return {
        "applied": True,
        "timelineItem": item.GetName(),
        "insertedAt": timeline.GetCurrentTimecode(),
        "expectedDurationSec": round(expected_duration, 2),
        "macroPath": str(macro_path),
        "actionNote": (
            f"Extend the inserted Fusion Composition clip on the Edit page to {expected_duration:.2f}s "
            "(Resolve API inserts a fixed default-length generator), or import the matching .srt onto a Subtitle Track."
        ),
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

        if action == "extract_audio_meta":
            res = get_timeline_audio_meta(
                project,
                timeline,
                track_index=int(request.get("trackIndex", 1)),
                use_in_out=bool(request.get("useInOut", True)),
            )
            print(json.dumps({"ok": True, "data": res}))
            return

        if action == "apply_caption":
            res = apply_caption_macro(resolve, project, timeline, request, root_dir)
            print(json.dumps({"ok": True, "data": res}))
            return

        raise ValueError(f"Unknown action: {action}")
    except Exception as exc:
        print(json.dumps({"ok": False, "error": str(exc)}))
        sys.exit(1)


if __name__ == "__main__":
    main()
