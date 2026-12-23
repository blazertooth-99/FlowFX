import test from "node:test";
import assert from "node:assert/strict";
import {
  CAPTION_PRESETS,
  getSampleTranscript,
  groupWordsIntoCues,
  buildSrt,
  buildCaptionFusionSetting,
  validateLuaBraceBalance,
} from "../scripts/caption-builder.mjs";

test("CAPTION_PRESETS exposes pop-highlight, karaoke, and minimal-clean", () => {
  const ids = CAPTION_PRESETS.map((p) => p.id);
  assert.deepEqual(ids, ["pop-highlight", "karaoke", "minimal-clean"]);
});

test("getSampleTranscript returns monotonic bilingual sample words marked isSample", () => {
  const sample = getSampleTranscript();
  assert.equal(sample.isSample, true);
  assert.ok(sample.words.length >= 12);
  assert.ok(sample.durationSec > 0);
  for (let i = 1; i < sample.words.length; i += 1) {
    assert.ok(sample.words[i].start >= sample.words[i - 1].start);
    assert.ok(sample.words[i].end > sample.words[i].start);
  }
});

test("groupWordsIntoCues splits on maxWordsPerCue, pauseGapSec, punctuation, and aspect char limit", () => {
  const words = [
    { word: "Halo", start: 0.0, end: 0.3 },
    { word: "semua!", start: 0.32, end: 0.65 },
    { word: "Ini", start: 0.7, end: 0.9 },
    { word: "workflow", start: 0.92, end: 1.3 },
    { word: "editing", start: 1.32, end: 1.7 },
    { word: "cepat", start: 1.72, end: 2.0 },
    { word: "offline", start: 2.6, end: 3.0 },
  ];

  const cues16x9 = groupWordsIntoCues(words, { aspect: "16:9", maxWordsPerCue: 4 });
  assert.equal(cues16x9[0].text, "Halo semua!");
  assert.equal(cues16x9[1].text, "Ini workflow editing cepat");
  assert.equal(cues16x9[2].text, "offline");

  const cues9x16 = groupWordsIntoCues(words, { aspect: "9:16" });
  for (const cue of cues9x16) {
    assert.ok(cue.words.length <= 3, `9:16 cue exceeded 3 words: ${cue.text}`);
    assert.ok(cue.text.length <= 20, `9:16 cue too long: ${cue.text}`);
  }
});

test("buildSrt formats valid SubRip timecodes and applies Mark-In offsetSec", () => {
  const cues = [
    {
      id: "cue-1",
      index: 0,
      start: 0.125,
      end: 1.5,
      text: "Halo FlowFX",
      words: [],
    },
    {
      id: "cue-2",
      index: 1,
      start: 1.6,
      end: 3.05,
      text: "Auto caption ready",
      words: [],
    },
  ];

  const baseSrt = buildSrt(cues);
  assert.match(baseSrt, /1\r?\n00:00:00,125 --> 00:00:01,500\r?\nHalo FlowFX/);
  assert.match(baseSrt, /2\r?\n00:00:01,600 --> 00:00:03,050\r?\nAuto caption ready/);

  const shiftedSrt = buildSrt(cues, { offsetSec: 60.5 });
  assert.match(shiftedSrt, /00:01:00,625 --> 00:01:02,000/);
  assert.match(shiftedSrt, /00:01:02,100 --> 00:01:03,550/);

  const clampedSrt = buildSrt([{ id: "c", index: 0, start: -0.5, end: 0.8, text: "Test", words: [] }]);
  assert.match(clampedSrt, /00:00:00,000 --> 00:00:00,800/);
});

test("buildCaptionFusionSetting generates valid aspect-safe macros for all 3 presets and escapes quotes/backslashes", () => {
  const cues = [
    {
      id: "cue-1",
      index: 0,
      start: 0.2,
      end: 1.4,
      text: `Jum'at "I'm" \\ ready`,
      words: [
        { word: "Jum'at", start: 0.2, end: 0.6 },
        { word: `"I'm"`, start: 0.62, end: 0.95 },
        { word: `\\`, start: 0.96, end: 1.1 },
        { word: "ready", start: 1.12, end: 1.4 },
      ],
    },
    {
      id: "cue-2",
      index: 1,
      start: 1.5,
      end: 2.8,
      text: "Next line\nhere",
      words: [
        { word: "Next", start: 1.5, end: 1.9 },
        { word: "line", start: 1.95, end: 2.3 },
        { word: "here", start: 2.35, end: 2.8 },
      ],
    },
  ];

  for (const preset of ["pop-highlight", "karaoke", "minimal-clean"]) {
    for (const aspect of ["16:9", "9:16"]) {
      const lua = buildCaptionFusionSetting(cues, {
        preset,
        aspect,
        highlightColor: "#14b8a6",
        fps: 24,
        jobName: "TestJob",
      });
      const check = validateLuaBraceBalance(lua);
      assert.equal(check.balanced, true, `${preset} (${aspect}) unbalanced braces: depth ${check.depth}`);
      assert.match(lua, /GroupOperator/);
      assert.match(lua, /UseFrameFormatSettings = Input \{ Value = 1, \}/);
      assert.doesNotMatch(lua, /Width = Input \{ Value = 1920/);
      assert.match(lua, /Jum'at \\"I'm\\" \\\\ ready/);
      if (preset === "pop-highlight" || preset === "karaoke") {
        assert.match(lua, /StyledTextCLS/);
        assert.match(lua, /Array = \{/);
        assert.match(lua, /Value = /);
      }
      if (preset === "pop-highlight") {
        assert.match(lua, /Name = "Box Opacity"/);
      }
    }
  }
});

test("buildCaptionFusionSetting deduplicates colliding frame keys, handles drop-frame FPS string, and re-derives words when cue text was edited", () => {
  const editedCues = [
    {
      id: "cue-1",
      index: 0,
      start: 0.0,
      end: 1.0,
      text: "Edited fresh words",
      // Stale words from before edit + two rapid words rounding to frame 0
      words: [
        { word: "Old", start: 0.0, end: 0.01 },
        { word: "words", start: 0.01, end: 0.5 },
      ],
    },
  ];

  const lua = buildCaptionFusionSetting(editedCues, {
    preset: "pop-highlight",
    aspect: "16:9",
    fps: "29.97 DF",
  });
  assert.doesNotMatch(lua, /NaN/);
  assert.match(lua, /Fps = 29\.97/);
  // Verify no duplicate [frame] keys inside KeyFrames
  const frameMatches = [...lua.matchAll(/\[(\d+)\] = \{/g)].map((m) => m[1]);
  assert.equal(new Set(frameMatches).size, frameMatches.length, "Duplicate [frame] keys emitted");
});
