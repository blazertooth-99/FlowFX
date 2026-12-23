#!/usr/bin/env python3
"""Local audio extraction to 16 kHz mono PCM WAV for FlowFX Whisper workers."""

from __future__ import annotations

import json
import os
import shutil
import subprocess
import sys
from pathlib import Path
from typing import Any, Dict, List, Optional

ROOT_DIR = Path(__file__).resolve().parent.parent
if str(ROOT_DIR) not in sys.path:
    sys.path.insert(0, str(ROOT_DIR))


def ensure_ffmpeg() -> str:
    ffmpeg_bin = shutil.which("ffmpeg")
    if not ffmpeg_bin:
        raise RuntimeError(
            "FFmpeg not found in PATH. Install FFmpeg and restart FlowFX."
        )
    return ffmpeg_bin


def probe_wav_duration(wav_path: Path) -> float:
    ffprobe_bin = shutil.which("ffprobe")
    if ffprobe_bin:
        proc = subprocess.run(
            [
                ffprobe_bin,
                "-v",
                "error",
                "-show_entries",
                "format=duration",
                "-of",
                "default=noprint_wrappers=1:nokey=1",
                str(wav_path),
            ],
            capture_output=True,
            text=True,
            check=False,
        )
        if proc.returncode == 0 and proc.stdout.strip():
            try:
                return round(float(proc.stdout.strip()), 3)
            except ValueError:
                pass

    # Fallback for 16 kHz mono 16-bit PCM WAV (32,000 bytes/sec after 44-byte header)
    byte_size = max(0, wav_path.stat().st_size - 44)
    return round(byte_size / 32000.0, 3)


def extract_from_file(
    input_path: str | Path,
    output_wav: str | Path,
    start_sec: Optional[float] = None,
    end_sec: Optional[float] = None,
) -> Dict[str, Any]:
    ffmpeg_bin = ensure_ffmpeg()
    src = Path(input_path).resolve()
    if not src.is_file():
        raise FileNotFoundError(f"Audio/video source file not found: {src}")

    out = Path(output_wav).resolve()
    out.parent.mkdir(parents=True, exist_ok=True)

    cmd: List[str] = [ffmpeg_bin, "-y"]
    if start_sec is not None and start_sec > 0:
        cmd.extend(["-ss", f"{float(start_sec):.3f}"])
    if end_sec is not None and end_sec > 0:
        cmd.extend(["-to", f"{float(end_sec):.3f}"])

    cmd.extend(
        [
            "-i",
            str(src),
            "-vn",
            "-ac",
            "1",
            "-ar",
            "16000",
            "-c:a",
            "pcm_s16le",
            str(out),
        ]
    )

    proc = subprocess.run(cmd, capture_output=True, text=True, check=False)
    if proc.returncode != 0 or not out.is_file():
        err_tail = (proc.stderr or "").strip().splitlines()[-3:]
        raise RuntimeError(f"FFmpeg audio extraction failed: {' | '.join(err_tail)}")

    duration_sec = probe_wav_duration(out)
    return {
        "wavPath": str(out),
        "durationSec": duration_sec,
        "timelineOffsetSec": 0.0,
        "sourceMode": "file",
        "sourceName": src.name,
    }


def extract_from_resolve(
    output_wav: str | Path,
    track_index: int = 1,
    use_in_out: bool = True,
) -> Dict[str, Any]:
    ffmpeg_bin = ensure_ffmpeg()
    from bridge.resolve_bridge import get_timeline_audio_meta, load_resolve

    resolve = load_resolve()
    pm = resolve.GetProjectManager()
    project = pm.GetCurrentProject() if pm else None
    timeline = project.GetCurrentTimeline() if project else None
    if not project or not timeline:
        raise RuntimeError("No active project or timeline is open in DaVinci Resolve.")

    meta = get_timeline_audio_meta(
        project=project,
        timeline=timeline,
        track_index=track_index,
        use_in_out=use_in_out,
    )
    segments = meta.get("segments") or []
    if not segments:
        raise RuntimeError(
            f"No online audio clips found on timeline track A{track_index}."
        )

    out = Path(output_wav).resolve()
    out.parent.mkdir(parents=True, exist_ok=True)

    # Single continuous clip starting at Mark-In can be trimmed directly without a filter graph
    if len(segments) == 1 and float(segments[0].get("relativeStartSec", 0.0)) <= 0.01:
        seg = segments[0]
        src_path = Path(seg["filePath"])
        if not src_path.is_file():
            raise FileNotFoundError(f"Timeline audio clip is offline: {src_path}")
        res = extract_from_file(
            src_path,
            out,
            start_sec=seg.get("sourceStartSec"),
            end_sec=seg.get("sourceEndSec"),
        )
        res.update(
            {
                "sourceMode": "resolve",
                "sourceName": meta.get("timeline") or src_path.name,
                "fps": meta.get("fps", 24.0),
                "timelineOffsetSec": float(meta.get("timelineOffsetSec", 0.0)),
            }
        )
        return res

    # Mix multiple timeline audio clips into one 16 kHz mono WAV at their timeline offsets
    cmd: List[str] = [ffmpeg_bin, "-y"]
    filter_parts: List[str] = []
    mix_labels: List[str] = []

    for idx, seg in enumerate(segments):
        src_path = Path(seg["filePath"])
        if not src_path.is_file():
            raise FileNotFoundError(f"Timeline audio clip is offline: {src_path}")

        src_start = max(0.0, float(seg.get("sourceStartSec", 0.0)))
        src_dur = max(0.05, float(seg.get("durationSec", 0.5)))
        delay_ms = max(0, int(round(float(seg.get("relativeStartSec", 0.0)) * 1000)))

        cmd.extend(["-ss", f"{src_start:.3f}", "-t", f"{src_dur:.3f}", "-i", str(src_path)])
        label = f"a{idx}"
        filter_parts.append(
            f"[{idx}:a]aformat=sample_fmts=s16:sample_rates=16000:channel_layouts=mono,"
            f"adelay={delay_ms}|{delay_ms}[{label}]"
        )
        mix_labels.append(f"[{label}]")

    filter_graph = (
        ";".join(filter_parts)
        + f";{''.join(mix_labels)}amix=inputs={len(mix_labels)}:normalize=0[aout]"
    )
    cmd.extend(
        [
            "-filter_complex",
            filter_graph,
            "-map",
            "[aout]",
            "-ac",
            "1",
            "-ar",
            "16000",
            "-c:a",
            "pcm_s16le",
            str(out),
        ]
    )

    proc = subprocess.run(cmd, capture_output=True, text=True, check=False)
    if proc.returncode != 0 or not out.is_file():
        err_tail = (proc.stderr or "").strip().splitlines()[-3:]
        raise RuntimeError(f"FFmpeg timeline mix failed: {' | '.join(err_tail)}")

    return {
        "wavPath": str(out),
        "durationSec": probe_wav_duration(out),
        "sourceMode": "resolve",
        "sourceName": meta.get("timeline") or "Resolve Timeline",
        "fps": meta.get("fps", 24.0),
        "timelineOffsetSec": float(meta.get("timelineOffsetSec", 0.0)),
    }


if __name__ == "__main__":
    if len(sys.argv) < 3:
        print(json.dumps({"ok": False, "error": "Usage: audio_extractor.py <input> <out.wav>"}))
        sys.exit(1)
    try:
        result = extract_from_file(sys.argv[1], sys.argv[2])
        print(json.dumps({"ok": True, "data": result}))
    except Exception as exc:
        print(json.dumps({"ok": False, "error": str(exc)}))
        sys.exit(1)
