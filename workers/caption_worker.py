#!/usr/bin/env python3
"""Offline faster-whisper caption worker emitting NDJSON progress events."""

from __future__ import annotations

import argparse
import json
import os
import shutil
import site
import subprocess
import sys
from pathlib import Path
from typing import Any, Dict, List, Optional

ROOT_DIR = Path(__file__).resolve().parent.parent
if str(ROOT_DIR) not in sys.path:
    sys.path.insert(0, str(ROOT_DIR))

from workers.audio_extractor import extract_from_file, extract_from_resolve


_DLL_HANDLES: List[Any] = []


def emit(payload: Dict[str, Any]) -> None:
    print(json.dumps(payload, ensure_ascii=False), flush=True)


def bootstrap_windows_cuda_dlls() -> List[str]:
    """Register pip-installed NVIDIA CUDA/cuDNN bin directories on Windows."""
    added: List[str] = []
    if sys.platform != "win32" or not hasattr(os, "add_dll_directory"):
        return added

    search_roots = list(site.getsitepackages())
    user_site = site.getusersitepackages()
    if user_site:
        search_roots.append(user_site)

    for root in search_roots:
        nvidia_dir = Path(root) / "nvidia"
        if not nvidia_dir.is_dir():
            continue
        for bin_dir in nvidia_dir.glob("*/bin"):
            if bin_dir.is_dir():
                _DLL_HANDLES.append(os.add_dll_directory(str(bin_dir)))
                added.append(str(bin_dir))
    return added


def detect_gpu_name() -> Optional[str]:
    smi = shutil.which("nvidia-smi")
    if not smi:
        return None
    proc = subprocess.run(
        [smi, "--query-gpu=name", "--format=csv,noheader"],
        capture_output=True,
        text=True,
        check=False,
    )
    if proc.returncode == 0 and proc.stdout.strip():
        return proc.stdout.strip().splitlines()[0].strip()
    return None


def run_probe() -> Dict[str, Any]:
    bootstrap_windows_cuda_dlls()
    ffmpeg_ok = bool(shutil.which("ffmpeg"))
    faster_whisper_ok = False
    cuda_ok = False

    try:
        import faster_whisper  # noqa: F401
        faster_whisper_ok = True
    except ImportError:
        faster_whisper_ok = False

    try:
        import ctranslate2
        cuda_ok = ctranslate2.get_cuda_device_count() > 0
    except Exception:
        cuda_ok = False

    return {
        "pythonVersion": sys.version.split()[0],
        "ffmpeg": ffmpeg_ok,
        "fasterWhisper": faster_whisper_ok,
        "cuda": cuda_ok,
        "gpuName": detect_gpu_name(),
        "recommendedDevice": "cuda" if cuda_ok else "cpu",
    }


def load_whisper_model(
    model_size: str,
    device: str,
    local_only: bool,
    download_root: Optional[str],
):
    from faster_whisper import WhisperModel

    compute_type = "float16" if device == "cuda" else "int8"
    try:
        return WhisperModel(
            model_size,
            device=device,
            compute_type=compute_type,
            download_root=download_root,
            local_files_only=local_only,
        ), device
    except Exception as exc:
        if device == "cuda":
            emit(
                {
                    "event": "progress",
                    "stage": "transcribe",
                    "percent": 18,
                    "message": f"CUDA unavailable ({exc}); falling back to CPU int8",
                }
            )
            return WhisperModel(
                model_size,
                device="cpu",
                compute_type="int8",
                download_root=download_root,
                local_files_only=local_only,
            ), "cpu"
        raise


def run_job(config: Dict[str, Any]) -> None:
    bootstrap_windows_cuda_dlls()
    probe = run_probe()
    if not probe["fasterWhisper"]:
        raise RuntimeError(
            "faster-whisper is not installed in this Python environment. "
            "Run: pip install -r workers/requirements.txt"
        )
    if not probe["ffmpeg"]:
        raise RuntimeError("FFmpeg not found in PATH. Install FFmpeg and restart FlowFX.")

    output_dir = Path(config["outputDir"]).resolve()
    output_dir.mkdir(parents=True, exist_ok=True)
    wav_path = output_dir / "source_16k.wav"

    source_mode = config.get("sourceMode", "file")
    emit(
        {
            "event": "progress",
            "stage": "extract",
            "percent": 10,
            "message": "Extracting 16 kHz mono audio via FFmpeg",
        }
    )

    if source_mode == "resolve":
        audio_info = extract_from_resolve(
            wav_path,
            track_index=int(config.get("trackIndex", 1)),
            use_in_out=bool(config.get("useInOut", True)),
        )
    else:
        audio_info = extract_from_file(config["inputPath"], wav_path)

    duration_sec = max(0.1, float(audio_info.get("durationSec", 1.0)))
    model_size = config.get("model", "small")
    language = config.get("language", "auto")
    local_only = bool(config.get("localOnly", False))
    models_dir = config.get("localModelsDir") or os.environ.get("FLOWFX_WHISPER_MODELS_DIR") or None

    device = probe["recommendedDevice"]
    emit(
        {
            "event": "progress",
            "stage": "transcribe",
            "percent": 20,
            "message": f"Loading Whisper {model_size} on {device.upper()}",
        }
    )

    model, active_device = load_whisper_model(model_size, device, local_only, models_dir)
    segments_iter, info = model.transcribe(
        str(wav_path),
        language=None if language == "auto" else language,
        word_timestamps=True,
        vad_filter=True,
    )

    detected_lang = getattr(info, "language", None) or (language if language != "auto" else "id")
    words: List[Dict[str, Any]] = []
    seg_count = 0

    for seg in segments_iter:
        seg_count += 1
        if seg.words:
            for w in seg.words:
                token = (w.word or "").strip()
                if not token:
                    continue
                words.append(
                    {
                        "word": token,
                        "start": round(float(w.start), 3),
                        "end": round(float(w.end), 3),
                        "probability": round(float(getattr(w, "probability", 1.0)), 3),
                    }
                )
        else:
            # Fallback if a segment lacks word-level timings
            tokens = (seg.text or "").strip().split()
            if tokens:
                span = max(0.1, float(seg.end) - float(seg.start))
                step = span / len(tokens)
                for idx, token in enumerate(tokens):
                    words.append(
                        {
                            "word": token,
                            "start": round(float(seg.start) + idx * step, 3),
                            "end": round(float(seg.start) + (idx + 1) * step, 3),
                            "probability": 1.0,
                        }
                    )

        pct = min(92, max(24, int(20 + (float(seg.end) / duration_sec) * 72)))
        emit(
            {
                "event": "progress",
                "stage": "transcribe",
                "percent": pct,
                "message": f"Transcribing segment {seg_count} ({detected_lang}, {active_device.upper()})",
            }
        )

    transcript = {
        "isSample": False,
        "language": detected_lang,
        "durationSec": duration_sec,
        "timelineOffsetSec": float(audio_info.get("timelineOffsetSec", 0.0)),
        "fps": float(audio_info.get("fps", config.get("fps", 24))),
        "device": active_device,
        "model": model_size,
        "words": words,
    }
    transcript_path = output_dir / "transcript.json"
    transcript_path.write_text(json.dumps(transcript, indent=2, ensure_ascii=False), encoding="utf-8")

    emit(
        {
            "event": "complete",
            "transcriptPath": str(transcript_path),
            "detectedLanguage": detected_lang,
            "durationSec": duration_sec,
            "timelineOffsetSec": transcript["timelineOffsetSec"],
            "wordCount": len(words),
            "device": active_device,
        }
    )


def main() -> None:
    parser = argparse.ArgumentParser(description="FlowFX faster-whisper caption worker")
    parser.add_argument("--probe", action="store_true", help="Probe local Python, FFmpeg, Whisper, and CUDA")
    parser.add_argument("--config", type=str, help="Path to JSON job config file")
    args = parser.parse_args()

    if args.probe:
        print(json.dumps(run_probe(), ensure_ascii=False))
        return

    if not args.config:
        emit({"event": "error", "stage": "init", "error": "Missing --config argument."})
        sys.exit(1)

    try:
        config = json.loads(Path(args.config).read_text(encoding="utf-8"))
        run_job(config)
    except Exception as exc:
        emit({"event": "error", "stage": "worker", "error": str(exc)})
        sys.exit(1)


if __name__ == "__main__":
    main()
