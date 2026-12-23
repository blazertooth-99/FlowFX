import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { createCaptionQueue, discoverPythonRuntime } from "./job-queue.mjs";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DEFAULT_ROOT = path.resolve(__dirname, "..");
const DEFAULT_PORT = Number(process.env.PORT || 4173);
const DEFAULT_MAX_UPLOAD_BYTES = 250 * 1024 * 1024;

const ALLOWED_MEDIA_EXTS = new Set([
  ".mp4",
  ".mov",
  ".mkv",
  ".webm",
  ".wav",
  ".mp3",
  ".m4a",
  ".flac",
  ".ogg",
]);

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".setting": "text/plain; charset=utf-8",
  ".srt": "application/x-subrip; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".webp": "image/webp",
  ".mp4": "video/mp4",
  ".wav": "audio/wav",
  ".mp3": "audio/mpeg",
};

function sendJson(res, status, obj) {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(obj));
}

function readJsonBody(req, limitBytes = 2 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    let body = "";
    let size = 0;
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > limitBytes) {
        reject(Object.assign(new Error("JSON payload too large"), { statusCode: 413 }));
        req.destroy();
        return;
      }
      body += chunk.toString();
    });
    req.on("end", () => {
      try {
        resolve(body ? JSON.parse(body) : {});
      } catch {
        reject(Object.assign(new Error("Invalid JSON request body"), { statusCode: 400 }));
      }
    });
    req.on("error", reject);
  });
}

function sanitizeUploadFilename(rawName) {
  const base = path.basename(String(rawName || "").replace(/\\/g, "/"));
  const ext = path.extname(base).toLowerCase();
  if (!ALLOWED_MEDIA_EXTS.has(ext)) {
    return null;
  }
  const stem = path
    .basename(base, ext)
    .replace(/[^A-Za-z0-9._-]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 64) || "media";
  return { fileName: `${Date.now()}-${stem}${ext}`, ext };
}

export function createFlowFXServer(options = {}) {
  const rootDir = options.rootDir || DEFAULT_ROOT;
  const captionsDir = options.captionsDir || path.join(rootDir, "dist", "captions");
  const uploadsDir = path.join(captionsDir, "uploads");
  const maxUploadBytes = Number(options.maxUploadBytes ?? DEFAULT_MAX_UPLOAD_BYTES);
  const activeSseResponses = new Set();

  function runPythonBridge(payload) {
    return new Promise((resolve) => {
      const py = discoverPythonRuntime(rootDir);
      if (!py.available) {
        resolve({ available: false, reason: "Python runtime not found in PATH or .venv" });
        return;
      }

      const scriptPath = path.join(rootDir, "bridge", "resolve_bridge.py");
      const child = spawn(py.cmd, [...py.prefixArgs, scriptPath], {
        cwd: rootDir,
        windowsHide: true,
      });
      let stdout = "";
      let stderr = "";

      child.stdout.on("data", (chunk) => (stdout += chunk.toString()));
      child.stderr.on("data", (chunk) => (stderr += chunk.toString()));
      child.on("error", () => resolve({ available: false, reason: "Python not executable" }));
      child.on("close", (code) => {
        try {
          const parsed = JSON.parse(stdout.trim());
          resolve({ available: code === 0 && parsed.ok, result: parsed });
        } catch {
          resolve({ available: false, reason: stderr.trim() || "Resolve bridge unavailable" });
        }
      });

      child.stdin.write(JSON.stringify(payload));
      child.stdin.end();
    });
  }

  const captionQueue = createCaptionQueue({
    rootDir,
    captionsDir,
    runResolveBridge: runPythonBridge,
    sampleStepDelayMs: options.sampleStepDelayMs,
  });

  function resolveSafePath(urlPath) {
    const clean = decodeURIComponent(urlPath.split("?")[0]);
    const mapped =
      clean === "/"
        ? "/panel/index.html"
        : clean.startsWith("/panel/") || clean.startsWith("/library/") || clean.startsWith("/bridge/")
          ? clean
          : `/panel${clean}`;
    const abs = path.resolve(rootDir, `.${mapped}`);
    if (!abs.startsWith(rootDir)) return null;
    return abs;
  }

  const server = http.createServer(async (req, res) => {
    const parsedUrl = new URL(req.url || "/", "http://127.0.0.1");
    const pathname = parsedUrl.pathname;

    if (pathname === "/api/status" && req.method === "GET") {
      const bridge = await runPythonBridge({ action: "status" });
      if (bridge.available && bridge.result?.data) {
        return sendJson(res, 200, { mode: "resolve", ...bridge.result.data });
      }
      return sendJson(res, 200, {
        connected: false,
        mode: "preview",
        product: "Preview Mode (Resolve not detected)",
        timeline: "Demo_Timeline_24fps",
        fps: "24",
        playhead: "00:01:14:08",
        note: bridge.reason || bridge.result?.error || "Running local browser preview",
      });
    }

    if (pathname === "/api/apply" && req.method === "POST") {
      try {
        const payload = await readJsonBody(req);
        const bridge = await runPythonBridge({ action: "apply", ...payload });
        if (bridge.available) {
          return sendJson(res, 200, { ok: true, mode: "resolve", data: bridge.result.data });
        }
        return sendJson(res, 200, {
          ok: true,
          mode: "preview",
          data: {
            simulated: true,
            message: `Prepared ${payload.name} (${payload.durationSec}s) for Resolve playhead 00:01:14:08`,
            payload,
          },
        });
      } catch (err) {
        return sendJson(res, err.statusCode || 400, { ok: false, error: err.message });
      }
    }

    if (pathname === "/api/caption/env" && req.method === "GET") {
      const env = await captionQueue.probeEnvironment();
      return sendJson(res, 200, env);
    }

    if (pathname === "/api/caption/upload" && req.method === "POST") {
      const safe = sanitizeUploadFilename(req.headers["x-file-name"]);
      if (!safe) {
        req.resume();
        return sendJson(res, 400, {
          ok: false,
          error: `Unsupported file type. Allowed: ${[...ALLOWED_MEDIA_EXTS].join(", ")}`,
        });
      }

      fs.mkdirSync(uploadsDir, { recursive: true });
      const destPath = path.resolve(uploadsDir, safe.fileName);
      if (!destPath.startsWith(uploadsDir)) {
        req.resume();
        return sendJson(res, 400, { ok: false, error: "Invalid upload filename." });
      }

      let bytes = 0;
      let aborted = false;
      const ws = fs.createWriteStream(destPath);

      req.on("data", (chunk) => {
        if (aborted) return;
        bytes += chunk.length;
        if (bytes > maxUploadBytes) {
          aborted = true;
          ws.destroy();
          fs.rmSync(destPath, { force: true });
          sendJson(res, 413, {
            ok: false,
            error: `Upload exceeds maximum size of ${Math.round(maxUploadBytes / (1024 * 1024)) || 1} MB.`,
          });
          req.resume();
          return;
        }
        ws.write(chunk);
      });

      req.on("end", () => {
        if (aborted) return;
        ws.end(() => {
          if (bytes === 0) {
            fs.rmSync(destPath, { force: true });
            return sendJson(res, 400, { ok: false, error: "Uploaded file is empty." });
          }
          return sendJson(res, 200, {
            ok: true,
            fileName: safe.fileName,
            filePath: destPath,
            sizeBytes: bytes,
          });
        });
      });

      req.on("error", () => {
        ws.destroy();
        fs.rmSync(destPath, { force: true });
      });
      return;
    }

    if (pathname === "/api/caption/jobs" && req.method === "GET") {
      return sendJson(res, 200, { ok: true, jobs: captionQueue.listJobs() });
    }

    if (pathname === "/api/caption/jobs" && req.method === "POST") {
      try {
        const body = await readJsonBody(req);
        const job = captionQueue.createJob(body);
        return sendJson(res, 202, { ok: true, job });
      } catch (err) {
        return sendJson(res, err.statusCode || 400, { ok: false, error: err.message });
      }
    }

    const jobMatch = pathname.match(/^\/api\/caption\/jobs\/([^/]+)(?:\/(stream|rebuild|cancel|apply|download))?$/);
    if (jobMatch) {
      const jobId = decodeURIComponent(jobMatch[1]);
      const subAction = jobMatch[2] || null;

      if (!subAction && req.method === "GET") {
        const job = captionQueue.getJob(jobId);
        if (!job) return sendJson(res, 404, { ok: false, error: "Job not found" });
        return sendJson(res, 200, { ok: true, job });
      }

      if (subAction === "stream" && req.method === "GET") {
        const current = captionQueue.getJob(jobId);
        if (!current) return sendJson(res, 404, { ok: false, error: "Job not found" });

        res.writeHead(200, {
          "Content-Type": "text/event-stream; charset=utf-8",
          "Cache-Control": "no-cache",
          Connection: "keep-alive",
        });

        activeSseResponses.add(res);
        const sendEvent = (snapshot) => {
          res.write(`event: job\ndata: ${JSON.stringify(snapshot)}\n\n`);
          if (["completed", "failed", "cancelled"].includes(snapshot.status)) {
            cleanup();
            res.end();
          }
        };

        const heartbeat = setInterval(() => {
          res.write(": ping\n\n");
        }, 15000);

        let unsubscribe = () => {};
        const cleanup = () => {
          clearInterval(heartbeat);
          unsubscribe();
          activeSseResponses.delete(res);
        };

        req.on("close", cleanup);
        unsubscribe = captionQueue.subscribeJob(jobId, sendEvent);
        sendEvent(current);
        return;
      }

      if (subAction === "rebuild" && req.method === "POST") {
        try {
          const body = await readJsonBody(req);
          const job = captionQueue.rebuildJob(jobId, body);
          return sendJson(res, 200, { ok: true, job });
        } catch (err) {
          return sendJson(res, err.statusCode || 400, { ok: false, error: err.message });
        }
      }

      if (subAction === "cancel" && req.method === "POST") {
        try {
          const job = captionQueue.cancelJob(jobId);
          return sendJson(res, 200, { ok: true, job });
        } catch (err) {
          return sendJson(res, err.statusCode || 400, { ok: false, error: err.message });
        }
      }

      if (subAction === "apply" && req.method === "POST") {
        const job = captionQueue.getJob(jobId);
        if (!job || !job.artifacts?.settingPath) {
          return sendJson(res, 404, { ok: false, error: "Completed caption macro not found for this job." });
        }
        const bridge = await runPythonBridge({
          action: "apply_caption",
          filePath: job.artifacts.settingPath,
          durationSec: job.durationSec,
          preset: job.preset,
        });
        if (bridge.available) {
          return sendJson(res, 200, { ok: true, mode: "resolve", data: bridge.result.data });
        }
        return sendJson(res, 200, {
          ok: true,
          mode: "preview",
          data: {
            simulated: true,
            expectedDurationSec: job.durationSec,
            message: `Prepared ${job.artifacts.settingFile} (${job.cues.length} cues, ${job.durationSec.toFixed(2)}s). Download .setting or .srt to drag into Resolve.`,
          },
        });
      }

      if (subAction === "download" && req.method === "GET") {
        const format = parsedUrl.searchParams.get("format") || "setting";
        const artifact = captionQueue.getArtifactPath(jobId, format);
        if (!artifact || !fs.existsSync(artifact.filePath)) {
          return sendJson(res, 404, { ok: false, error: "Caption artifact not found." });
        }
        res.writeHead(200, {
          "Content-Type": artifact.mime,
          "Content-Disposition": `attachment; filename="${artifact.fileName}"`,
        });
        fs.createReadStream(artifact.filePath).pipe(res);
        return;
      }
    }

    const filePath = resolveSafePath(pathname);
    if (!filePath || !fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
      res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("Not found");
      return;
    }

    const ext = path.extname(filePath).toLowerCase();
    res.writeHead(200, { "Content-Type": MIME[ext] || "application/octet-stream" });
    fs.createReadStream(filePath).pipe(res);
  });

  function dispose() {
    captionQueue.dispose();
    for (const sseRes of activeSseResponses) {
      try {
        sseRes.end();
      } catch {
        // Ignore already closed stream
      }
    }
    activeSseResponses.clear();
  }

  return { server, captionQueue, dispose };
}

const isEntrypoint = process.argv[1] && path.resolve(process.argv[1]) === __filename;
if (isEntrypoint) {
  const { server } = createFlowFXServer();
  server.listen(DEFAULT_PORT, "127.0.0.1", () => {
    console.log(`FlowFX Studio panel preview running at http://127.0.0.1:${DEFAULT_PORT}`);
  });
}
