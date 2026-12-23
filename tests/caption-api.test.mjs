import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createFlowFXServer } from "../scripts/dev-server.mjs";

async function startTestServer(extraOpts = {}) {
  const tmpCaptionsDir = fs.mkdtempSync(path.join(os.tmpdir(), "flowfx-captions-"));
  const app = createFlowFXServer({
    captionsDir: tmpCaptionsDir,
    maxUploadBytes: extraOpts.maxUploadBytes ?? 64 * 1024,
    sampleStepDelayMs: 25,
    ...extraOpts,
  });

  await new Promise((resolve) => app.server.listen(0, "127.0.0.1", resolve));
  const { port } = app.server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  return {
    baseUrl,
    tmpCaptionsDir,
    async close() {
      app.dispose();
      await new Promise((resolve) => app.server.close(resolve));
      fs.rmSync(tmpCaptionsDir, { recursive: true, force: true });
    },
  };
}

test("GET /api/caption/env reports environment readiness gracefully without crashing", async () => {
  const srv = await startTestServer();
  try {
    const res = await fetch(`${srv.baseUrl}/api/caption/env`);
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(typeof body.ffmpegAvailable, "boolean");
    assert.equal(typeof body.pythonAvailable, "boolean");
    assert.equal(typeof body.fasterWhisperAvailable, "boolean");
    assert.equal(typeof body.resolveConnected, "boolean");
    assert.ok(typeof body.installHint === "string" && body.installHint.length > 0);
  } finally {
    await srv.close();
  }
});

test("POST /api/caption/upload sanitizes filenames, rejects invalid extensions, and enforces maxUploadBytes", async () => {
  const srv = await startTestServer({ maxUploadBytes: 1024 });
  try {
    // Disallowed extension -> 400
    const badExt = await fetch(`${srv.baseUrl}/api/caption/upload`, {
      method: "POST",
      headers: { "X-File-Name": "malware.exe" },
      body: Buffer.from("nope"),
    });
    assert.equal(badExt.status, 400);

    // Oversized payload -> 413
    const tooBig = await fetch(`${srv.baseUrl}/api/caption/upload`, {
      method: "POST",
      headers: { "X-File-Name": "clip.wav" },
      body: Buffer.alloc(2048, 1),
    });
    assert.equal(tooBig.status, 413);

    // Path traversal sanitized into uploads directory
    const okRes = await fetch(`${srv.baseUrl}/api/caption/upload`, {
      method: "POST",
      headers: { "X-File-Name": "../../secret clip.wav" },
      body: Buffer.from("RIFF0000WAVE"),
    });
    assert.equal(okRes.status, 200);
    const data = await okRes.json();
    assert.equal(data.ok, true);
    assert.ok(!data.fileName.includes(".."));
    assert.ok(data.filePath.startsWith(path.join(srv.tmpCaptionsDir, "uploads")));
    assert.equal(fs.existsSync(data.filePath), true);
  } finally {
    await srv.close();
  }
});

test("sample caption job streams progress, builds .setting/.srt, supports rebuild, download, and error guards", async () => {
  const srv = await startTestServer();
  try {
    const createRes = await fetch(`${srv.baseUrl}/api/caption/jobs`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        sourceMode: "sample",
        preset: "pop-highlight",
        aspect: "9:16",
        highlightColor: "#f59e0b",
        maxWordsPerCue: 3,
        fps: 24,
      }),
    });
    assert.equal(createRes.status, 202);
    const { job } = await createRes.json();
    assert.ok(job.id);

    // Read SSE stream until completion
    const sseRes = await fetch(`${srv.baseUrl}/api/caption/jobs/${job.id}/stream`);
    assert.equal(sseRes.status, 200);
    const sseText = await sseRes.text();
    assert.match(sseText, /"status":"completed"/);

    // Inspect completed job
    const getRes = await fetch(`${srv.baseUrl}/api/caption/jobs/${job.id}`);
    assert.equal(getRes.status, 200);
    const { job: completed } = await getRes.json();
    assert.equal(completed.status, "completed");
    assert.equal(completed.isSample, true);
    assert.ok(Array.isArray(completed.cues) && completed.cues.length >= 4);

    // Rebuild with edited cue + karaoke preset
    const editedCues = completed.cues.map((c, idx) =>
      idx === 0 ? { ...c, text: "Halo FlowFX Edited!" } : c
    );
    const rebuildRes = await fetch(`${srv.baseUrl}/api/caption/jobs/${job.id}/rebuild`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        preset: "karaoke",
        aspect: "16:9",
        highlightColor: "#14b8a6",
        cues: editedCues,
      }),
    });
    assert.equal(rebuildRes.status, 200);
    const { job: rebuilt } = await rebuildRes.json();
    assert.equal(rebuilt.preset, "karaoke");
    assert.equal(rebuilt.cues[0].text, "Halo FlowFX Edited!");

    // Downloads return real files
    const settingRes = await fetch(`${srv.baseUrl}/api/caption/jobs/${job.id}/download?format=setting`);
    assert.equal(settingRes.status, 200);
    assert.match(settingRes.headers.get("content-disposition") || "", /attachment;/);
    const settingText = await settingRes.text();
    assert.match(settingText, /Halo FlowFX Edited!/);
    assert.match(settingText, /StyledTextCLS/);

    const srtRes = await fetch(`${srv.baseUrl}/api/caption/jobs/${job.id}/download?format=srt`);
    assert.equal(srtRes.status, 200);
    const srtText = await srtRes.text();
    assert.match(srtText, /Halo FlowFX Edited!/);

    // Guard invalid preset (400) and unknown job (404)
    const badPreset = await fetch(`${srv.baseUrl}/api/caption/jobs/${job.id}/rebuild`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ preset: "nonexistent" }),
    });
    assert.equal(badPreset.status, 400);

    const missingJob = await fetch(`${srv.baseUrl}/api/caption/jobs/unknown-id/rebuild`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ preset: "karaoke" }),
    });
    assert.equal(missingJob.status, 404);
  } finally {
    await srv.close();
  }
});

test("cancelling a queued job transitions it to cancelled without blocking the next job", async () => {
  const srv = await startTestServer({ sampleStepDelayMs: 80 });
  try {
    const r1 = await fetch(`${srv.baseUrl}/api/caption/jobs`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sourceMode: "sample", preset: "pop-highlight" }),
    });
    const j1 = (await r1.json()).job;

    const r2 = await fetch(`${srv.baseUrl}/api/caption/jobs`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sourceMode: "sample", preset: "minimal-clean" }),
    });
    const j2 = (await r2.json()).job;

    const cancelRes = await fetch(`${srv.baseUrl}/api/caption/jobs/${j2.id}/cancel`, {
      method: "POST",
    });
    assert.equal(cancelRes.status, 200);
    const cancelled = (await cancelRes.json()).job;
    assert.equal(cancelled.status, "cancelled");

    // Enqueue third job and verify it still completes cleanly
    const r3 = await fetch(`${srv.baseUrl}/api/caption/jobs`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sourceMode: "sample", preset: "karaoke" }),
    });
    const j3 = (await r3.json()).job;
    const sse3 = await fetch(`${srv.baseUrl}/api/caption/jobs/${j3.id}/stream`);
    assert.match(await sse3.text(), /"status":"completed"/);
    assert.ok(j1.id !== j3.id);
  } finally {
    await srv.close();
  }
});

test("security and validation: malformed URI returns 400, arbitrary filePath rejected, invalid sourceMode/fps rejected, and rebuild clamps end > start", async () => {
  const srv = await startTestServer({ maxUploadBytes: 1024 });
  try {
    // Malformed percent-encoding must return 400 without crashing server
    const badStatic = await fetch(`${srv.baseUrl}/%E0%A4%A`);
    assert.equal(badStatic.status, 400);
    const badJobUrl = await fetch(`${srv.baseUrl}/api/caption/jobs/%E0%A4%A`);
    assert.equal(badJobUrl.status, 400);

    // Invalid sourceMode -> 400 (no silent fallback to sample)
    const badMode = await fetch(`${srv.baseUrl}/api/caption/jobs`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sourceMode: "bogus" }),
    });
    assert.equal(badMode.status, 400);

    // Arbitrary local filePath outside uploadsDir -> 400
    const injectedPath = await fetch(`${srv.baseUrl}/api/caption/jobs`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sourceMode: "file", filePath: "C:\\Windows\\System32\\drivers\\etc\\hosts" }),
    });
    assert.equal(injectedPath.status, 400);

    // Non-ASCII URL-encoded upload filename accepted
    const encodedName = encodeURIComponent("rekaman suara — uji.wav");
    const nonAsciiUp = await fetch(`${srv.baseUrl}/api/caption/upload`, {
      method: "POST",
      headers: { "X-File-Name": encodedName },
      body: Buffer.from("RIFF0000WAVE"),
    });
    assert.equal(nonAsciiUp.status, 200);

    // Create sample job and verify rebuild clamps end >= start + 0.08
    const r = await fetch(`${srv.baseUrl}/api/caption/jobs`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sourceMode: "sample", fps: "29.97 DF" }),
    });
    assert.equal(r.status, 202);
    const { job } = await r.json();
    assert.equal(job.fps, 29.97);
    await (await fetch(`${srv.baseUrl}/api/caption/jobs/${job.id}/stream`)).text();

    const rb = await fetch(`${srv.baseUrl}/api/caption/jobs/${job.id}/rebuild`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        cues: [{ id: "c1", start: 5.0, end: 1.0, text: "Clamped end", words: [] }],
      }),
    });
    assert.equal(rb.status, 200);
    const { job: rebuilt } = await rb.json();
    assert.ok(rebuilt.cues[0].end >= 5.08, `Expected end >= 5.08, got ${rebuilt.cues[0].end}`);
  } finally {
    await srv.close();
  }
});
