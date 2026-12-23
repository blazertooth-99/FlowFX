/**
 * FlowFX Studio - Workflow Integration & Preview Bridge Adapter
 *
 * Detects whether the panel is hosted inside DaVinci Resolve Studio
 * (Workflow Integration Plugin) or running standalone in browser preview mode.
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
