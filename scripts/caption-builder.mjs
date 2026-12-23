export const CAPTION_PRESETS = [
  {
    id: "pop-highlight",
    name: "Pop Highlight",
    description: "Bold cue with dark backing pill, active-word color pop, and snappy entrance scale.",
    defaultHighlight: "#f59e0b",
  },
  {
    id: "karaoke",
    name: "Karaoke",
    description: "Word-by-word highlight sweep with subtle lift on the active spoken word.",
    defaultHighlight: "#14b8a6",
  },
  {
    id: "minimal-clean",
    name: "Minimal Clean",
    description: "Lower-third sans subtitle with soft shadow and crisp 3-frame fade.",
    defaultHighlight: "#f1f4f9",
  },
];

const SAMPLE_WORDS = [
  { word: "Halo", start: 0.12, end: 0.42, probability: 0.98 },
  { word: "semua,", start: 0.45, end: 0.82, probability: 0.96 },
  { word: "ini", start: 0.88, end: 1.08, probability: 0.99 },
  { word: "preview", start: 1.12, end: 1.54, probability: 0.97 },
  { word: "auto", start: 1.58, end: 1.85, probability: 0.98 },
  { word: "caption", start: 1.88, end: 2.34, probability: 0.99 },
  { word: "FlowFX.", start: 2.38, end: 2.95, probability: 0.95 },
  { word: "Edit", start: 3.12, end: 3.42, probability: 0.99 },
  { word: "teks", start: 3.46, end: 3.78, probability: 0.97 },
  { word: "di", start: 3.82, end: 3.98, probability: 0.99 },
  { word: "sini,", start: 4.02, end: 4.44, probability: 0.96 },
  { word: "langsung", start: 4.5, end: 4.92, probability: 0.97 },
  { word: "export", start: 4.96, end: 5.38, probability: 0.98 },
  { word: "ke", start: 5.42, end: 5.58, probability: 0.99 },
  { word: "Resolve!", start: 5.62, end: 6.24, probability: 0.98 },
];

export function getSampleTranscript() {
  return {
    isSample: true,
    language: "id",
    durationSec: 6.24,
    words: SAMPLE_WORDS.map((w) => ({ ...w })),
  };
}

function clamp(val, min, max) {
  return Math.max(min, Math.min(max, val));
}

function escapeLuaString(text) {
  return String(text ?? "")
    .replace(/\\/g, "\\\\")
    .replace(/"/g, '\\"')
    .replace(/\r/g, "")
    .replace(/\n/g, "\\n");
}

function hexToRgbFloat(hex, fallback = "#f59e0b") {
  const clean = /^#[0-9a-fA-F]{6}$/.test(hex || "") ? hex : fallback;
  return {
    r: Number((parseInt(clean.slice(1, 3), 16) / 255).toFixed(4)),
    g: Number((parseInt(clean.slice(3, 5), 16) / 255).toFixed(4)),
    b: Number((parseInt(clean.slice(5, 7), 16) / 255).toFixed(4)),
  };
}

export function groupWordsIntoCues(words, options = {}) {
  const list = Array.isArray(words) ? words : [];
  if (list.length === 0) return [];

  const isVertical = options.aspect === "9:16";
  const maxWordsPerCue = clamp(
    Number(options.maxWordsPerCue ?? (isVertical ? 3 : 4)),
    1,
    8
  );
  const maxCharsPerLine = clamp(
    Number(options.maxCharsPerLine ?? (isVertical ? 16 : 28)),
    8,
    60
  );
  const pauseGapSec = Number(options.pauseGapSec ?? 0.45);

  const cues = [];
  let bucket = [];
  let bucketLen = 0;

  const flush = () => {
    if (bucket.length === 0) return;
    const text = bucket.map((w) => w.word).join(" ").trim();
    cues.push({
      id: `cue-${cues.length + 1}`,
      index: cues.length,
      start: Number(bucket[0].start),
      end: Number(bucket[bucket.length - 1].end),
      text,
      words: bucket.map((w) => ({
        word: w.word,
        start: Number(w.start),
        end: Number(w.end),
      })),
    });
    bucket = [];
    bucketLen = 0;
  };

  for (const raw of list) {
    const wordText = String(raw.word ?? "").trim();
    if (!wordText) continue;
    const start = Math.max(0, Number(raw.start ?? 0));
    const end = Math.max(start + 0.05, Number(raw.end ?? start + 0.25));
    const wordObj = { word: wordText, start, end };

    if (bucket.length > 0) {
      const prev = bucket[bucket.length - 1];
      const gap = start - prev.end;
      const nextLen = bucketLen + 1 + wordText.length;
      const prevEndedSentence = /[.?!]$/.test(prev.word);

      if (
        prevEndedSentence ||
        gap > pauseGapSec ||
        bucket.length >= maxWordsPerCue ||
        nextLen > maxCharsPerLine
      ) {
        flush();
      }
    }

    bucket.push(wordObj);
    bucketLen = bucketLen === 0 ? wordText.length : bucketLen + 1 + wordText.length;
  }

  flush();
  return cues;
}

function formatSrtTime(totalSec) {
  const ms = Math.max(0, Math.round(totalSec * 1000));
  const hours = Math.floor(ms / 3600000);
  const minutes = Math.floor((ms % 3600000) / 60000);
  const seconds = Math.floor((ms % 60000) / 1000);
  const millis = ms % 1000;
  const pad = (n, len = 2) => String(n).padStart(len, "0");
  return `${pad(hours)}:${pad(minutes)}:${pad(seconds)},${pad(millis, 3)}`;
}

export function buildSrt(cues, options = {}) {
  const offsetSec = Number(options.offsetSec ?? 0);
  const list = Array.isArray(cues) ? cues : [];

  return list
    .map((cue, idx) => {
      const start = Math.max(0, Number(cue.start ?? 0) + offsetSec);
      const end = Math.max(start + 0.08, Number(cue.end ?? start + 0.5) + offsetSec);
      return `${idx + 1}\n${formatSrtTime(start)} --> ${formatSrtTime(end)}\n${String(cue.text ?? "").trim()}`;
    })
    .join("\n\n") + (list.length > 0 ? "\n" : "");
}

export function parseFps(raw, fallback = 24) {
  if (raw === undefined || raw === null || raw === "") return fallback;
  const match = String(raw).trim().match(/^(\d+(?:\.\d+)?)/);
  if (!match) return NaN;
  const value = Number(match[1]);
  return Number.isFinite(value) && value > 0 ? value : NaN;
}

function normalizeCueWords(cue) {
  const cueText = String(cue.text ?? "").trim();
  if (Array.isArray(cue.words) && cue.words.length > 0) {
    const joined = cue.words.map((w) => String(w.word ?? "").trim()).filter(Boolean).join(" ");
    if (joined === cueText) {
      return cue.words;
    }
  }
  const tokens = cueText.split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return [];
  const start = Math.max(0, Number(cue.start ?? 0));
  const duration = Math.max(0.1, Number(cue.end ?? start + 1) - start);
  const step = duration / tokens.length;
  return tokens.map((word, idx) => ({
    word,
    start: start + idx * step,
    end: start + (idx + 1) * step,
  }));
}

function buildCharacterStylingEntries(cues, fps, preset, highlightRgb) {
  const frameMap = new Map();

  for (const cue of cues) {
    const words = normalizeCueWords(cue);
    if (words.length === 0) continue;

    // Map each word's character span inside the rendered cue string
    let cursor = 0;
    const spans = words.map((w) => {
      const startChar = cursor;
      const endChar = cursor + w.word.length - 1;
      cursor = endChar + 2;
      return { ...w, startChar, endChar };
    });

    for (let i = 0; i < spans.length; i += 1) {
      const active = spans[i];
      const frame = Math.max(0, Math.round(active.start * fps));
      const styleLines = [];

      if (preset === "karaoke") {
        // Dim upcoming words after the active spoken word
        for (let j = i + 1; j < spans.length; j += 1) {
          styleLines.push(
            `{ 2401, ${spans[j].startChar}, ${spans[j].endChar}, Value = 0.72 },`,
            `{ 2402, ${spans[j].startChar}, ${spans[j].endChar}, Value = 0.76 },`,
            `{ 2403, ${spans[j].startChar}, ${spans[j].endChar}, Value = 0.84 },`
          );
        }
      }

      styleLines.push(
        `{ 2401, ${active.startChar}, ${active.endChar}, Value = ${highlightRgb.r} },`,
        `{ 2402, ${active.startChar}, ${active.endChar}, Value = ${highlightRgb.g} },`,
        `{ 2403, ${active.startChar}, ${active.endChar}, Value = ${highlightRgb.b} },`
      );

      if (preset === "pop-highlight") {
        styleLines.push(
          `{ 2405, ${active.startChar}, ${active.endChar}, Value = 1.08 },`
        );
      }

      // Deduplicate frames by keeping the latest active word on any colliding integer frame
      frameMap.set(frame, styleLines);
    }
  }

  return [...frameMap.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(
      ([frame, styleLines]) => `              [${frame}] = {
                Value = StyledText {
                  Array = {
                    ${styleLines.join("\n                    ")}
                  },
                },
              },`
    )
    .join("\n");
}

function buildStyledTextExpression(cues, fps) {
  if (cues.length === 0) {
    return `""`;
  }
  const rows = cues.map((cue) => {
    const startF = Math.max(0, Math.round(Number(cue.start ?? 0) * fps));
    const endF = Math.max(startF + 1, Math.round(Number(cue.end ?? 0.5) * fps));
    const text = escapeLuaString(cue.text ?? "");
    return `{${startF},${endF},"${text}"}`;
  });
  return `: local c={${rows.join(",")}}; for i=1,#c do if time>=c[i][1] and time<=c[i][2] then return c[i][3] end end; return ""`;
}

function buildTransformExpressions(cues, fps, preset) {
  const starts = cues.map((c) => Math.max(0, Math.round(Number(c.start ?? 0) * fps)));
  const startList = starts.join(",");

  if (preset === "pop-highlight") {
    return {
      sizeExpr: `: local s={${startList}}; for i=#s,1,-1 do if time>=s[i] then local d=time-s[i]; if d<2 then return 0.90+(d*0.08) elseif d<5 then return 1.06-((d-2)*0.02) else return 1.0 end end end; return 1.0`,
      centerExpr: "",
      blendExpr: "",
    };
  }

  if (preset === "karaoke") {
    const wordStarts = [];
    for (const cue of cues) {
      for (const w of normalizeCueWords(cue)) {
        wordStarts.push(Math.max(0, Math.round(w.start * fps)));
      }
    }
    return {
      sizeExpr: "",
      centerExpr: `: local w={${wordStarts.join(",")}}; for i=#w,1,-1 do if time>=w[i] then local d=time-w[i]; if d<3 then return Point(0.5, 0.5 + (3-d)*0.0025) else return Point(0.5, 0.5) end end end; return Point(0.5, 0.5)`,
      blendExpr: "",
    };
  }

  // minimal-clean uses a 3-frame fade in and fade out per cue
  const ranges = cues
    .map((c) => {
      const s = Math.max(0, Math.round(Number(c.start ?? 0) * fps));
      const e = Math.max(s + 2, Math.round(Number(c.end ?? 0.5) * fps));
      return `{${s},${e}}`;
    })
    .join(",");
  return {
    sizeExpr: "",
    centerExpr: "",
    blendExpr: `: local r={${ranges}}; for i=1,#r do if time>=r[i][1] and time<=r[i][2] then local fin=math.min(1,(time-r[i][1]+1)/3); local fout=math.min(1,(r[i][2]-time+1)/3); return math.min(fin,fout) end end; return 0`,
  };
}

export function buildCaptionFusionSetting(cues, options = {}) {
  const preset = options.preset || "pop-highlight";
  if (!CAPTION_PRESETS.some((p) => p.id === preset)) {
    throw new Error(`Unsupported caption preset: ${preset}`);
  }

  const aspect = options.aspect === "9:16" ? "9:16" : "16:9";
  const isVertical = aspect === "9:16";
  const parsedFps = parseFps(options.fps, 24);
  const fps = Number.isFinite(parsedFps) ? parsedFps : 24;
  const presetMeta = CAPTION_PRESETS.find((p) => p.id === preset);
  const highlightHex = options.highlightColor || presetMeta.defaultHighlight;
  const highlightRgb = hexToRgbFloat(highlightHex, presetMeta.defaultHighlight);
  const safeJob = String(options.jobName || "Captions").replace(/[^A-Za-z0-9]/g, "") || "Captions";
  const opName = `FlowFX_Caption_${safeJob}`;

  const configByPreset = {
    "pop-highlight": {
      style: "Bold",
      size: isVertical ? 0.058 : 0.072,
      posY: isVertical ? 0.26 : 0.22,
      hasBox: true,
      hasCls: true,
    },
    karaoke: {
      style: "Bold",
      size: isVertical ? 0.054 : 0.066,
      posY: isVertical ? 0.25 : 0.20,
      hasBox: false,
      hasCls: true,
    },
    "minimal-clean": {
      style: "SemiBold",
      size: isVertical ? 0.044 : 0.052,
      posY: isVertical ? 0.20 : 0.14,
      hasBox: false,
      hasCls: false,
    },
  };

  const cfg = configByPreset[preset];
  const cueList = Array.isArray(cues) ? cues : [];
  const styledTextExpr = buildStyledTextExpression(cueList, fps);
  const xfExpr = buildTransformExpressions(cueList, fps, preset);
  const clsEntries = cfg.hasCls
    ? buildCharacterStylingEntries(cueList, fps, preset, highlightRgb)
    : "";

  const boxInputs = cfg.hasBox
    ? `
        InputBoxOpacity = InstanceInput {
          SourceOp = "captionText",
          Source = "Opacity2",
          Name = "Box Opacity",
          Default = 0.86,
        },`
    : "";

  const shadingBlock = cfg.hasBox
    ? `
            Enabled2 = Input { Value = 1, },
            ElementShape2 = Input { Value = 2, },
            Red2 = Input { Value = 0.094, },
            Green2 = Input { Value = 0.106, },
            Blue2 = Input { Value = 0.133, },
            Opacity2 = Input { Value = 0.86, },
            ExtendHorizontal2 = Input { Value = 0.35, },
            ExtendVertical2 = Input { Value = 0.18, },
            Round2 = Input { Value = 0.28, },`
    : `
            Enabled3 = Input { Value = 1, },
            Red3 = Input { Value = 0.05, },
            Green3 = Input { Value = 0.06, },
            Blue3 = Input { Value = 0.08, },
            Opacity3 = Input { Value = 0.72, },
            Offset3 = Input { Value = { 0.002, -0.004 }, },
            SoftnessX3 = Input { Value = 1.6, },
            SoftnessY3 = Input { Value = 1.6, },`;

  const clsModifier = cfg.hasCls
    ? `
        captionCLS = StyledTextCLS {
          CtrlWZoom = false,
          Inputs = {
            CharacterLevelStyling = Input {
              SourceOp = "captionCLSKeyframes",
              Source = "Value",
            },
          },
        },
        captionCLSKeyframes = BezierSpline {
          SplineColor = { Red = 245, Green = 158, Blue = 11 },
          KeyFrames = {
${clsEntries || `              [0] = { Value = StyledText { Array = {}, }, },`}
          },
        },`
    : "";

  return `{
  Tools = ordered() {
    ${opName} = GroupOperator {
      CtrlWZoom = false,
      CustomData = {
        FlowFX = {
          Preset = "${preset}",
          Aspect = "${aspect}",
          HighlightColor = "${escapeLuaString(highlightHex)}",
          Fps = ${fps},
          CueCount = ${cueList.length},
        },
      },
      Inputs = ordered() {
        InputFont = InstanceInput {
          SourceOp = "captionText",
          Source = "Font",
          Name = "Font",
        },
        InputSize = InstanceInput {
          SourceOp = "captionText",
          Source = "Size",
          Name = "Font Size",
          Default = ${cfg.size},
        },
        InputCenter = InstanceInput {
          SourceOp = "captionText",
          Source = "Center",
          Name = "Vertical Position (Y)",
        },
        InputColor = InstanceInput {
          SourceOp = "captionText",
          Source = "Red1",
          Name = "Base Text Color",
          ControlGroup = 1,
          Default = 0.945,
        },
        InputColorG = InstanceInput {
          SourceOp = "captionText",
          Source = "Green1",
          ControlGroup = 1,
          Default = 0.957,
        },
        InputColorB = InstanceInput {
          SourceOp = "captionText",
          Source = "Blue1",
          ControlGroup = 1,
          Default = 0.976,
        },${boxInputs}
      },
      Outputs = {
        MainOutput1 = InstanceOutput {
          SourceOp = "captionTransform",
          Source = "Output",
        },
      },
      ViewInfo = GroupInfo { Pos = { 220, 115 } },
      Tools = ordered() {
        captionText = TextPlus {
          Inputs = {
            UseFrameFormatSettings = Input { Value = 1, },
            StyledText = Input {
              Value = "${escapeLuaString(cueList[0]?.text ?? "")}",
              Expression = "${escapeLuaString(styledTextExpr)}",
            },
            Font = Input { Value = "Open Sans", },
            Style = Input { Value = "${cfg.style}", },
            Size = Input { Value = ${cfg.size}, },
            Center = Input { Value = { 0.5, ${cfg.posY} }, },
            Red1 = Input { Value = 0.945, },
            Green1 = Input { Value = 0.957, },
            Blue1 = Input { Value = 0.976, },${cfg.hasCls ? `
            CharacterLevelStyling = Input {
              SourceOp = "captionCLS",
              Source = "StyledText",
            },` : ""}${shadingBlock}
          },
          ViewInfo = OperatorInfo { Pos = { 120, 115 } },
        },${clsModifier}
        captionTransform = Transform {
          Inputs = {
            Center = Input {
              Value = { 0.5, 0.5 },${xfExpr.centerExpr ? `
              Expression = "${escapeLuaString(xfExpr.centerExpr)}",` : ""}
            },
            Size = Input {
              Value = 1.0,${xfExpr.sizeExpr ? `
              Expression = "${escapeLuaString(xfExpr.sizeExpr)}",` : ""}
            },${xfExpr.blendExpr ? `
            Blend = Input {
              Value = 1.0,
              Expression = "${escapeLuaString(xfExpr.blendExpr)}",
            },` : ""}
            Input = Input {
              SourceOp = "captionText",
              Source = "Output",
            },
          },
          ViewInfo = OperatorInfo { Pos = { 320, 115 } },
        },
      },
    },
  },
  ActiveTool = "${opName}",
}
`;
}

export function validateLuaBraceBalance(source) {
  let depth = 0;
  let inString = false;
  let escaped = false;

  for (let i = 0; i < source.length; i += 1) {
    const ch = source[i];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === "\\") {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }

    if (ch === '"') {
      inString = true;
    } else if (ch === "{") {
      depth += 1;
    } else if (ch === "}") {
      depth -= 1;
      if (depth < 0) return { balanced: false, depth };
    }
  }

  return { balanced: depth === 0 && !inString, depth };
}
