import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, "..");
const PORT = Number(process.env.PORT || 4173);

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".setting": "text/plain; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".webp": "image/webp",
  ".mp4": "video/mp4",
  ".wav": "audio/wav",
  ".mp3": "audio/mpeg",
};

function runPythonBridge(payload) {
  return new Promise((resolve) => {
    const scriptPath = path.join(ROOT, "bridge", "resolve_bridge.py");
    const child = spawn("python", [scriptPath], { cwd: ROOT });
    let stdout = "";
    let stderr = "";

    child.stdout.on("data", (chunk) => (stdout += chunk.toString()));
    child.stderr.on("data", (chunk) => (stderr += chunk.toString()));
    child.on("error", () => resolve({ available: false, reason: "Python not found in PATH" }));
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

function sendJson(res, status, obj) {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(obj));
}

function resolveSafePath(urlPath) {
  const clean = decodeURIComponent(urlPath.split("?")[0]);
  const mapped = clean === "/" ? "/panel/index.html" : clean.startsWith("/panel/") || clean.startsWith("/library/") || clean.startsWith("/bridge/") ? clean : `/panel${clean}`;
  const abs = path.resolve(ROOT, `.${mapped}`);
  if (!abs.startsWith(ROOT)) return null;
  return abs;
}

const server = http.createServer(async (req, res) => {
  if (req.url === "/api/status" && req.method === "GET") {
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

  if (req.url === "/api/apply" && req.method === "POST") {
    let body = "";
    req.on("data", (c) => (body += c.toString()));
    req.on("end", async () => {
      try {
        const payload = JSON.parse(body || "{}");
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
        return sendJson(res, 400, { ok: false, error: err.message });
      }
    });
    return;
  }

  const filePath = resolveSafePath(req.url || "/");
  if (!filePath || !fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("Not found");
    return;
  }

  const ext = path.extname(filePath).toLowerCase();
  res.writeHead(200, { "Content-Type": MIME[ext] || "application/octet-stream" });
  fs.createReadStream(filePath).pipe(res);
});

server.listen(PORT, "127.0.0.1", () => {
  console.log(`FlowFX Studio panel preview running at http://127.0.0.1:${PORT}`);
});
