/**
 * FlowFX Studio - Workflow Integration & Preview Bridge Adapter
 *
 * Detects whether the panel is hosted inside DaVinci Resolve Studio
 * or running standalone in local browser preview mode.
 */

export async function getBridgeStatus() {
  try {
    const res = await fetch("/api/status");
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } catch {
    return {
      connected: false,
      mode: "preview",
      product: "DaVinci Resolve Studio (Offline Preview)",
      timeline: "Main_Edit_Timeline",
      fps: "24",
      playhead: "00:01:14:08",
    };
  }
}

export async function applyPresetToTimeline(payload) {
  const res = await fetch("/api/apply", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const data = await res.json();
  if (!res.ok || !data.ok) {
    throw new Error(data.error || `Bridge failed with status ${res.status}`);
  }
  return data;
}

export async function fetchMacroSource(filePath) {
  const res = await fetch(`/${filePath}`);
  if (!res.ok) {
    throw new Error(`Unable to read macro file (${filePath})`);
  }
  return await res.text();
}

export async function getCaptionEnv({ refresh = false } = {}) {
  const res = await fetch(refresh ? "/api/caption/env?refresh=1" : "/api/caption/env");
  if (!res.ok) {
    throw new Error(`Environment probe failed (HTTP ${res.status})`);
  }
  return await res.json();
}

export async function uploadCaptionMedia(file) {
  const res = await fetch("/api/caption/upload", {
    method: "POST",
    headers: { "X-File-Name": encodeURIComponent(file.name) },
    body: file,
  });
  const data = await res.json();
  if (!res.ok || !data.ok) {
    throw new Error(data.error || `Upload failed with status ${res.status}`);
  }
  return data;
}

export async function createCaptionJob(payload) {
  const res = await fetch("/api/caption/jobs", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const data = await res.json();
  if (!res.ok || !data.ok) {
    throw new Error(data.error || `Could not create caption job (HTTP ${res.status})`);
  }
  return data.job;
}

export async function listCaptionJobs() {
  const res = await fetch("/api/caption/jobs");
  const data = await res.json();
  if (!res.ok || !data.ok) {
    throw new Error(data.error || `Could not list caption jobs (HTTP ${res.status})`);
  }
  return data.jobs || [];
}

export async function getCaptionJob(jobId) {
  const res = await fetch(`/api/caption/jobs/${encodeURIComponent(jobId)}`);
  const data = await res.json();
  if (!res.ok || !data.ok) {
    throw new Error(data.error || `Could not fetch job ${jobId}`);
  }
  return data.job;
}

export async function rebuildCaptionJob(jobId, patch) {
  const res = await fetch(`/api/caption/jobs/${encodeURIComponent(jobId)}/rebuild`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(patch),
  });
  const data = await res.json();
  if (!res.ok || !data.ok) {
    throw new Error(data.error || `Rebuild failed (HTTP ${res.status})`);
  }
  return data.job;
}

export async function cancelCaptionJob(jobId) {
  const res = await fetch(`/api/caption/jobs/${encodeURIComponent(jobId)}/cancel`, {
    method: "POST",
  });
  const data = await res.json();
  if (!res.ok || !data.ok) {
    throw new Error(data.error || `Cancel failed (HTTP ${res.status})`);
  }
  return data.job;
}

export async function applyCaptionJob(jobId) {
  const res = await fetch(`/api/caption/jobs/${encodeURIComponent(jobId)}/apply`, {
    method: "POST",
  });
  const data = await res.json();
  if (!res.ok || !data.ok) {
    throw new Error(data.error || `Apply failed (HTTP ${res.status})`);
  }
  return data;
}

export async function fetchCaptionArtifactText(jobId, format = "setting") {
  const res = await fetch(
    `/api/caption/jobs/${encodeURIComponent(jobId)}/download?format=${encodeURIComponent(format)}`
  );
  if (!res.ok) {
    throw new Error(`Unable to fetch caption ${format} artifact`);
  }
  return await res.text();
}

export function subscribeCaptionJob(jobId, onUpdate, onError) {
  const url = `/api/caption/jobs/${encodeURIComponent(jobId)}/stream`;
  let closed = false;
  let pollTimer = null;
  let source = null;

  const stop = () => {
    closed = true;
    if (source) {
      source.close();
      source = null;
    }
    if (pollTimer) {
      clearInterval(pollTimer);
      pollTimer = null;
    }
  };

  const startPollingFallback = () => {
    if (closed || pollTimer) return;
    pollTimer = setInterval(async () => {
      try {
        const job = await getCaptionJob(jobId);
        onUpdate(job);
        if (["completed", "failed", "cancelled"].includes(job.status)) {
          stop();
        }
      } catch (err) {
        if (onError) onError(err);
        stop();
      }
    }, 600);
  };

  if (typeof EventSource !== "undefined") {
    source = new EventSource(url);
    source.addEventListener("job", (ev) => {
      try {
        const snapshot = JSON.parse(ev.data);
        onUpdate(snapshot);
        if (["completed", "failed", "cancelled"].includes(snapshot.status)) {
          stop();
        }
      } catch (err) {
        if (onError) onError(err);
      }
    });
    source.onerror = () => {
      if (closed) return;
      if (source) {
        source.close();
        source = null;
      }
      startPollingFallback();
    };
  } else {
    startPollingFallback();
  }

  return stop;
}
