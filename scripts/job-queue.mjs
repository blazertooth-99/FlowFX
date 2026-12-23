import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { spawn, spawnSync } from "node:child_process";
import {
  CAPTION_PRESETS,
  getSampleTranscript,
  groupWordsIntoCues,
  buildSrt,
  buildCaptionFusionSetting,
} from "./caption-builder.mjs";

const VALID_PRESETS = new Set(CAPTION_PRESETS.map((p) => p.id));
const VALID_MODELS = new Set(["tiny", "base", "small", "medium"]);
const VALID_LANGS = new Set(["auto", "id", "en"]);
const MAX_HISTORY = 15;

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function runSyncCommand(cmd, args, timeout = 2500) {
  try {
    const res = spawnSync(cmd, args, {
      encoding: "utf8",
      timeout,
      windowsHide: true,
    });
    return {
      ok: !res.error && res.status === 0,
      stdout: (res.stdout || "").trim(),
      stderr: (res.stderr || "").trim(),
    };
  } catch {
    return { ok: false, stdout: "", stderr: "" };
  }
}

export function discoverPythonRuntime(rootDir) {
  const candidates = [];
  if (process.env.FLOWFX_PYTHON) {
    candidates.push({ cmd: process.env.FLOWFX_PYTHON, args: [] });
  }
  const winVenv = path.join(rootDir, ".venv", "Scripts", "python.exe");
  const posixVenv = path.join(rootDir, ".venv", "bin", "python");
  if (fs.existsSync(winVenv)) candidates.push({ cmd: winVenv, args: [] });
  if (fs.existsSync(posixVenv)) candidates.push({ cmd: posixVenv, args: [] });
  candidates.push({ cmd: "python", args: [] });
  candidates.push({ cmd: "py", args: ["-3"] });
  candidates.push({ cmd: "python3", args: [] });

  for (const cand of candidates) {
    const check = runSyncCommand(cand.cmd, [...cand.args, "-c", "import sys; print(sys.version.split()[0])"]);
    if (check.ok && /^\d+\.\d+/.test(check.stdout)) {
      return {
        available: true,
        cmd: cand.cmd,
        prefixArgs: cand.args,
        version: check.stdout.split(/\s+/)[0],
      };
    }
  }

  return { available: false, cmd: null, prefixArgs: [], version: null };
}

function detectFfmpeg() {
  return runSyncCommand("ffmpeg", ["-version"], 2500).ok;
}

function detectGpuName() {
  const res = runSyncCommand("nvidia-smi", ["--query-gpu=name", "--format=csv,noheader"], 2500);
  if (res.ok && res.stdout) {
    return res.stdout.splitlines ? res.stdout.splitlines()[0] : res.stdout.split(/\r?\n/)[0].trim();
  }
  return null;
}

export function createCaptionQueue({
  rootDir,
  captionsDir,
  runResolveBridge,
  sampleStepDelayMs = 150,
}) {
  const baseDir = captionsDir || path.join(rootDir, "dist", "captions");
  fs.mkdirSync(baseDir, { recursive: true });

  const jobs = new Map();
  const jobOrder = [];
  const pendingIds = [];
  const subscribers = new Map();
  let runningJobId = null;
  let activeChild = null;
  let disposed = false;

  function emitJob(job) {
    const subs = subscribers.get(job.id);
    if (!subs) return;
    const snapshot = serializeJob(job);
    for (const fn of subs) {
      try {
        fn(snapshot);
      } catch {
        // Ignore broken listener
      }
    }
  }

  function serializeJob(job) {
    return {
      id: job.id,
      status: job.status,
      stage: job.stage,
      percent: job.percent,
      message: job.message,
      error: job.error,
      isSample: job.isSample,
      sourceMode: job.sourceMode,
      sourceName: job.sourceName,
      language: job.language,
      detectedLanguage: job.detectedLanguage,
      model: job.model,
      preset: job.preset,
      aspect: job.aspect,
      highlightColor: job.highlightColor,
      maxWordsPerCue: job.maxWordsPerCue,
      fps: job.fps,
      durationSec: job.durationSec,
      timelineOffsetSec: job.timelineOffsetSec,
      device: job.device,
      createdAt: job.createdAt,
      updatedAt: job.updatedAt,
      cueCount: job.cues.length,
      cues: job.cues,
      artifacts: job.artifacts,
    };
  }

  function writeCaptionOutputs(job) {
    const jobDir = path.join(baseDir, job.id);
    fs.mkdirSync(jobDir, { recursive: true });

    const cuesPath = path.join(jobDir, "cues.json");
    const srtPath = path.join(jobDir, "captions.srt");
    const settingName = `captions-${job.preset}.setting`;
    const settingPath = path.join(jobDir, settingName);

    const srtContent = buildSrt(job.cues, { offsetSec: job.timelineOffsetSec || 0 });
    const settingContent = buildCaptionFusionSetting(job.cues, {
      preset: job.preset,
      aspect: job.aspect,
      highlightColor: job.highlightColor,
      fps: job.fps,
      jobName: job.id,
    });

    fs.writeFileSync(cuesPath, JSON.stringify(job.cues, null, 2), "utf8");
    fs.writeFileSync(srtPath, srtContent, "utf8");
    fs.writeFileSync(settingPath, settingContent, "utf8");

    job.artifacts = {
      settingFile: settingName,
      settingPath,
      srtFile: "captions.srt",
      srtPath,
      cuesPath,
      downloadSettingUrl: `/api/caption/jobs/${job.id}/download?format=setting`,
      downloadSrtUrl: `/api/caption/jobs/${job.id}/download?format=srt`,
      downloadJsonUrl: `/api/caption/jobs/${job.id}/download?format=json`,
    };
  }

  async function probeEnvironment() {
    const py = discoverPythonRuntime(rootDir);
    const ffmpegAvailable = detectFfmpeg();
    let gpuName = detectGpuName();
    let fasterWhisperAvailable = false;
    let cudaAvailable = false;

    if (py.available) {
      const workerScript = path.join(rootDir, "workers", "caption_worker.py");
      const probeRes = runSyncCommand(py.cmd, [...py.prefixArgs, workerScript, "--probe"], 5000);
      if (probeRes.ok && probeRes.stdout) {
        try {
          const parsed = JSON.parse(probeRes.stdout);
          fasterWhisperAvailable = Boolean(parsed.fasterWhisper);
          cudaAvailable = Boolean(parsed.cuda);
          gpuName = parsed.gpuName || gpuName;
        } catch {
          // Keep defaults if probe output was malformed
        }
      }
    }

    let resolveConnected = false;
    if (runResolveBridge) {
      const status = await runResolveBridge({ action: "status" });
      resolveConnected = Boolean(status?.available);
    }

    const installHint = !py.available
      ? "Install Python 3.11+ and create .venv: python -m venv .venv && .venv\\Scripts\\pip install -r workers/requirements.txt"
      : !fasterWhisperAvailable
        ? "Install local Whisper worker: pip install -r workers/requirements.txt"
        : "Offline faster-whisper worker ready.";

    return {
      pythonAvailable: py.available,
      pythonVersion: py.version,
      pythonPath: py.cmd,
      ffmpegAvailable,
      fasterWhisperAvailable,
      cudaAvailable,
      gpuName,
      recommendedDevice: cudaAvailable ? "cuda" : "cpu",
      resolveConnected,
      installHint,
    };
  }

  async function processNext() {
    if (disposed || runningJobId || pendingIds.length === 0) return;

    const nextId = pendingIds.shift();
    const job = jobs.get(nextId);
    if (!job || job.status !== "queued") {
      processNext();
      return;
    }

    runningJobId = job.id;
    try {
      if (job.sourceMode === "sample") {
        await runSampleJob(job);
      } else {
        await runWorkerJob(job);
      }
    } catch (err) {
      if (job.status !== "cancelled") {
        job.status = "failed";
        job.stage = "error";
        job.error = err.message || String(err);
        job.message = job.error;
        job.updatedAt = new Date().toISOString();
        emitJob(job);
      }
    } finally {
      activeChild = null;
      runningJobId = null;
      if (!disposed) {
        setImmediate(() => processNext());
      }
    }
  }

  async function runSampleJob(job) {
    const stages = [
      { stage: "extract", percent: 20, message: "Preparing bilingual sample audio timing" },
      { stage: "transcribe", percent: 65, message: "Generating sample Indonesian + English word timestamps" },
      { stage: "build", percent: 90, message: "Building Fusion Text+ macro and SRT" },
    ];

    job.status = "running";
    for (const step of stages) {
      if (job.status === "cancelled" || disposed) return;
      job.stage = step.stage;
      job.percent = step.percent;
      job.message = step.message;
      job.updatedAt = new Date().toISOString();
      emitJob(job);
      await sleep(sampleStepDelayMs);
    }

    if (job.status === "cancelled" || disposed) return;

    const sample = getSampleTranscript();
    job.words = sample.words;
    job.isSample = true;
    job.detectedLanguage = sample.language;
    job.durationSec = sample.durationSec;
    job.timelineOffsetSec = 0;
    job.device = "sample";
    job.cues = groupWordsIntoCues(sample.words, {
      aspect: job.aspect,
      maxWordsPerCue: job.maxWordsPerCue,
    });

    const jobDir = path.join(baseDir, job.id);
    fs.mkdirSync(jobDir, { recursive: true });
    fs.writeFileSync(path.join(jobDir, "transcript.json"), JSON.stringify(sample, null, 2), "utf8");
    writeCaptionOutputs(job);

    job.status = "completed";
    job.stage = "done";
    job.percent = 100;
    job.message = `Sample preview ready (${job.cues.length} cues built)`;
    job.updatedAt = new Date().toISOString();
    emitJob(job);
  }

  async function runWorkerJob(job) {
    const py = discoverPythonRuntime(rootDir);
    if (!py.available) {
      throw new Error(
        "Python runtime not found. Install Python 3.11+ and run: pip install -r workers/requirements.txt"
      );
    }

    if (job.sourceMode === "file" && (!job.inputPath || !fs.existsSync(job.inputPath))) {
      throw new Error("Uploaded media file not found. Select an audio or video file first.");
    }

    const jobDir = path.join(baseDir, job.id);
    fs.mkdirSync(jobDir, { recursive: true });
    const configPath = path.join(jobDir, "config.json");
    fs.writeFileSync(
      configPath,
      JSON.stringify(
        {
          jobId: job.id,
          sourceMode: job.sourceMode,
          inputPath: job.inputPath || null,
          outputDir: jobDir,
          language: job.language,
          model: job.model,
          fps: job.fps,
          trackIndex: job.trackIndex || 1,
          useInOut: job.useInOut !== false,
          localOnly: Boolean(job.localOnly),
        },
        null,
        2
      ),
      "utf8"
    );

    job.status = "running";
    job.stage = "extract";
    job.percent = 5;
    job.message = "Starting local Whisper worker";
    job.updatedAt = new Date().toISOString();
    emitJob(job);

    const workerScript = path.join(rootDir, "workers", "caption_worker.py");
    await new Promise((resolve, reject) => {
      const child = spawn(py.cmd, [...py.prefixArgs, workerScript, "--config", configPath], {
        cwd: rootDir,
        windowsHide: true,
      });
      activeChild = child;

      let lineBuf = "";
      let stderrBuf = "";
      let completionPayload = null;
      let workerError = null;

      child.stdout.on("data", (chunk) => {
        lineBuf += chunk.toString();
        const lines = lineBuf.split(/\r?\n/);
        lineBuf = lines.pop() || "";

        for (const rawLine of lines) {
          const line = rawLine.trim();
          if (!line) continue;
          try {
            const msg = JSON.parse(line);
            if (msg.event === "progress" && job.status === "running") {
              job.stage = msg.stage || job.stage;
              job.percent = Math.min(95, Math.max(job.percent, Number(msg.percent ?? job.percent)));
              job.message = msg.message || job.message;
              job.updatedAt = new Date().toISOString();
              emitJob(job);
            } else if (msg.event === "complete") {
              completionPayload = msg;
            } else if (msg.event === "error") {
              workerError = msg.error || "Caption worker failed.";
            }
          } catch {
            // Ignore non-JSON stdout noise from underlying libraries
          }
        }
      });

      child.stderr.on("data", (chunk) => {
        stderrBuf += chunk.toString();
      });

      child.on("error", (err) => reject(err));
      child.on("close", (code) => {
        if (job.status === "cancelled") {
          resolve();
          return;
        }
        if (code !== 0 || workerError || !completionPayload) {
          const detail = workerError || stderrBuf.trim().split(/\r?\n/).slice(-2).join(" | ") || `Worker exited with code ${code}`;
          reject(new Error(detail));
          return;
        }

        try {
          const transcript = JSON.parse(fs.readFileSync(completionPayload.transcriptPath, "utf8"));
          job.words = transcript.words || [];
          job.isSample = false;
          job.detectedLanguage = transcript.language || job.language;
          job.durationSec = Number(transcript.durationSec || 0);
          job.timelineOffsetSec = Number(transcript.timelineOffsetSec || 0);
          job.fps = Number(transcript.fps || job.fps || 24);
          job.device = transcript.device || "cpu";

          job.stage = "build";
          job.percent = 95;
          job.message = "Building Fusion Text+ macro and SRT";
          job.updatedAt = new Date().toISOString();
          emitJob(job);

          job.cues = groupWordsIntoCues(job.words, {
            aspect: job.aspect,
            maxWordsPerCue: job.maxWordsPerCue,
          });
          writeCaptionOutputs(job);

          job.status = "completed";
          job.stage = "done";
          job.percent = 100;
          job.message = `Transcribed ${job.cues.length} cues (${job.detectedLanguage.toUpperCase()}, ${job.device.toUpperCase()})`;
          job.updatedAt = new Date().toISOString();
          emitJob(job);
          resolve();
        } catch (err) {
          reject(err);
        }
      });
    });
  }

  function createJob(params = {}) {
    const sourceMode = ["file", "resolve", "sample"].includes(params.sourceMode)
      ? params.sourceMode
      : "sample";
    const preset = params.preset || "pop-highlight";
    if (!VALID_PRESETS.has(preset)) {
      throw new Error(`Invalid preset: ${preset}`);
    }
    const model = params.model || "small";
    if (!VALID_MODELS.has(model)) {
      throw new Error(`Invalid Whisper model: ${model}`);
    }
    const language = params.language || "auto";
    if (!VALID_LANGS.has(language)) {
      throw new Error(`Invalid language: ${language}`);
    }
    const aspect = params.aspect === "9:16" ? "9:16" : "16:9";
    const presetMeta = CAPTION_PRESETS.find((p) => p.id === preset);

    const id = `cap-${Date.now().toString(36)}-${crypto.randomBytes(2).toString("hex")}`;
    const now = new Date().toISOString();

    const job = {
      id,
      status: "queued",
      stage: "queued",
      percent: 0,
      message: "Queued",
      error: null,
      isSample: sourceMode === "sample",
      sourceMode,
      inputPath: params.filePath || null,
      sourceName:
        sourceMode === "sample"
          ? "Bilingual Sample (ID + EN)"
          : sourceMode === "resolve"
            ? "Resolve Active Timeline"
            : path.basename(params.filePath || "Local Media"),
      language,
      detectedLanguage: null,
      model,
      preset,
      aspect,
      highlightColor: params.highlightColor || presetMeta.defaultHighlight,
      maxWordsPerCue: Math.max(1, Math.min(8, Number(params.maxWordsPerCue ?? (aspect === "9:16" ? 3 : 4)))),
      fps: Math.max(1, Number(params.fps ?? 24)),
      trackIndex: Math.max(1, Number(params.trackIndex ?? 1)),
      useInOut: params.useInOut !== false,
      localOnly: Boolean(params.localOnly),
      durationSec: 0,
      timelineOffsetSec: 0,
      device: null,
      words: [],
      cues: [],
      artifacts: null,
      createdAt: now,
      updatedAt: now,
    };

    jobs.set(id, job);
    jobOrder.unshift(id);
    while (jobOrder.length > MAX_HISTORY) {
      const staleId = jobOrder.pop();
      if (staleId && staleId !== runningJobId && !pendingIds.includes(staleId)) {
        jobs.delete(staleId);
      }
    }

    pendingIds.push(id);
    setImmediate(() => processNext());
    return serializeJob(job);
  }

  function getJob(id) {
    const job = jobs.get(id);
    return job ? serializeJob(job) : null;
  }

  function listJobs() {
    return jobOrder.map((id) => jobs.get(id)).filter(Boolean).map(serializeJob);
  }

  function rebuildJob(id, patch = {}) {
    const job = jobs.get(id);
    if (!job) {
      const err = new Error(`Job not found: ${id}`);
      err.statusCode = 404;
      throw err;
    }
    if (job.status !== "completed") {
      const err = new Error("Only completed caption jobs can be rebuilt.");
      err.statusCode = 400;
      throw err;
    }
    if (patch.preset !== undefined) {
      if (!VALID_PRESETS.has(patch.preset)) {
        const err = new Error(`Invalid preset: ${patch.preset}`);
        err.statusCode = 400;
        throw err;
      }
      job.preset = patch.preset;
    }
    if (patch.aspect !== undefined) {
      job.aspect = patch.aspect === "9:16" ? "9:16" : "16:9";
    }
    if (patch.highlightColor !== undefined && /^#[0-9a-fA-F]{6}$/.test(patch.highlightColor)) {
      job.highlightColor = patch.highlightColor;
    }
    if (patch.fps !== undefined) {
      job.fps = Math.max(1, Number(patch.fps));
    }

    if (Array.isArray(patch.cues)) {
      job.cues = patch.cues.map((c, idx) => ({
        id: c.id || `cue-${idx + 1}`,
        index: idx,
        start: Math.max(0, Number(c.start ?? 0)),
        end: Math.max(0.08, Number(c.end ?? 0.5)),
        text: String(c.text ?? "").trim(),
        words: Array.isArray(c.words) ? c.words : [],
      }));
    } else if (patch.maxWordsPerCue !== undefined || patch.aspect !== undefined) {
      if (patch.maxWordsPerCue !== undefined) {
        job.maxWordsPerCue = Math.max(1, Math.min(8, Number(patch.maxWordsPerCue)));
      }
      if (job.words.length > 0) {
        job.cues = groupWordsIntoCues(job.words, {
          aspect: job.aspect,
          maxWordsPerCue: job.maxWordsPerCue,
        });
      }
    }

    writeCaptionOutputs(job);
    job.message = `Rebuilt ${job.preset} (${job.aspect}, ${job.cues.length} cues)`;
    job.updatedAt = new Date().toISOString();
    emitJob(job);
    return serializeJob(job);
  }

  function cancelJob(id) {
    const job = jobs.get(id);
    if (!job) {
      const err = new Error(`Job not found: ${id}`);
      err.statusCode = 404;
      throw err;
    }

    if (job.status === "completed" || job.status === "failed" || job.status === "cancelled") {
      return serializeJob(job);
    }

    const qIdx = pendingIds.indexOf(id);
    if (qIdx >= 0) {
      pendingIds.splice(qIdx, 1);
    }

    job.status = "cancelled";
    job.stage = "cancelled";
    job.message = "Job cancelled";
    job.updatedAt = new Date().toISOString();

    if (runningJobId === id && activeChild) {
      try {
        activeChild.kill();
      } catch {
        // Process already exited
      }
    }

    emitJob(job);
    return serializeJob(job);
  }

  function subscribeJob(id, listener) {
    if (!subscribers.has(id)) {
      subscribers.set(id, new Set());
    }
    subscribers.get(id).add(listener);
    return () => {
      const set = subscribers.get(id);
      if (set) {
        set.delete(listener);
        if (set.size === 0) subscribers.delete(id);
      }
    };
  }

  function getArtifactPath(id, format) {
    const job = jobs.get(id);
    if (!job || !job.artifacts) return null;
    if (format === "setting") {
      return { filePath: job.artifacts.settingPath, fileName: job.artifacts.settingFile, mime: "text/plain; charset=utf-8" };
    }
    if (format === "srt") {
      return { filePath: job.artifacts.srtPath, fileName: job.artifacts.srtFile, mime: "application/x-subrip; charset=utf-8" };
    }
    if (format === "json") {
      return { filePath: job.artifacts.cuesPath, fileName: "cues.json", mime: "application/json; charset=utf-8" };
    }
    return null;
  }

  function dispose() {
    disposed = true;
    pendingIds.length = 0;
    if (activeChild) {
      try {
        activeChild.kill();
      } catch {
        // Ignore already closed child
      }
    }
    subscribers.clear();
  }

  return {
    probeEnvironment,
    createJob,
    getJob,
    listJobs,
    rebuildJob,
    cancelJob,
    subscribeJob,
    getArtifactPath,
    dispose,
  };
}
