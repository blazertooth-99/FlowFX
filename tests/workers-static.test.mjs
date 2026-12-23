import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";

const ROOT = path.resolve(import.meta.dirname, "..");

test("worker files and requirements.txt exist with required contracts", () => {
  const extractorPath = path.join(ROOT, "workers", "audio_extractor.py");
  const workerPath = path.join(ROOT, "workers", "caption_worker.py");
  const reqPath = path.join(ROOT, "workers", "requirements.txt");
  const bridgePath = path.join(ROOT, "bridge", "resolve_bridge.py");

  assert.equal(fs.existsSync(extractorPath), true, "workers/audio_extractor.py missing");
  assert.equal(fs.existsSync(workerPath), true, "workers/caption_worker.py missing");
  assert.equal(fs.existsSync(reqPath), true, "workers/requirements.txt missing");

  const extractorSrc = fs.readFileSync(extractorPath, "utf8");
  assert.match(extractorSrc, /def extract_from_file\(/);
  assert.match(extractorSrc, /def extract_from_resolve\(/);
  assert.match(extractorSrc, /16000/);
  assert.match(extractorSrc, /pcm_s16le/);
  assert.match(extractorSrc, /relativeStartSec[\s\S]*0\.01/);

  const workerSrc = fs.readFileSync(workerPath, "utf8");
  assert.match(workerSrc, /--probe/);
  assert.match(workerSrc, /--config/);
  assert.match(workerSrc, /def bootstrap_windows_cuda_dlls\(/);
  assert.match(workerSrc, /_DLL_HANDLES\.append\(/);
  assert.match(workerSrc, /local_files_only/);
  assert.match(workerSrc, /"event":\s*"progress"/);
  assert.match(workerSrc, /"event":\s*"complete"/);
  assert.match(workerSrc, /"event":\s*"error"/);
  // Whisper check must happen before audio extraction
  assert.ok(
    workerSrc.indexOf("fasterWhisper") < workerSrc.indexOf("extract_from_resolve("),
    "fasterWhisper check must run before audio extraction"
  );

  const reqSrc = fs.readFileSync(reqPath, "utf8");
  assert.match(reqSrc, /faster-whisper>=1\.0\.3/);

  const bridgeSrc = fs.readFileSync(bridgePath, "utf8");
  assert.match(bridgeSrc, /def get_timeline_audio_meta\(/);
  assert.match(bridgeSrc, /def apply_caption_macro\(/);
  assert.match(bridgeSrc, /"extract_audio_meta"/);
  assert.match(bridgeSrc, /"apply_caption"/);
  assert.match(bridgeSrc, /SetCurrentTimecode/);
  assert.match(bridgeSrc, /captions_root/);
  assert.match(bridgeSrc, /parse_fps/);
});

test("local ffmpeg normalizes audio into 16 kHz mono 16-bit PCM WAV", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "flowfx-ffmpeg-"));
  const outWav = path.join(tmpDir, "probe.wav");
  try {
    execFileSync(
      "ffmpeg",
      [
        "-y",
        "-f",
        "lavfi",
        "-i",
        "anullsrc=r=44100:cl=stereo",
        "-t",
        "0.5",
        "-vn",
        "-ac",
        "1",
        "-ar",
        "16000",
        "-c:a",
        "pcm_s16le",
        outWav,
      ],
      { stdio: "pipe" }
    );
    const stat = fs.statSync(outWav);
    assert.ok(stat.size > 15000, `Expected ~16044 byte WAV, got ${stat.size}`);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
