import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { validateLuaBraceBalance } from "../scripts/caption-builder.mjs";

const ROOT = path.resolve(import.meta.dirname, "..");

test("generate-templates builds 16 aspect-safe motion graphics across 5 categories and DRFX bundles all 68 macros", () => {
  execFileSync(process.execPath, [path.join(ROOT, "scripts", "generate-templates.mjs")], {
    cwd: ROOT,
    stdio: "pipe",
  });

  const manifest = JSON.parse(
    fs.readFileSync(path.join(ROOT, "library", "manifest.json"), "utf8")
  );
  assert.equal(manifest.counts.transition, 32);
  assert.equal(manifest.counts.effect, 20);
  assert.equal(manifest.counts.motion, 16);

  const motionItems = manifest.items.filter((i) => i.module === "motion");
  assert.equal(motionItems.length, 16);

  const categories = new Set(motionItems.map((i) => i.category));
  for (const requiredCat of ["Titles", "Lower Third", "Social Callout", "Badges", "Progress Bars"]) {
    assert.equal(categories.has(requiredCat), true, `Missing motion category: ${requiredCat}`);
  }

  for (const item of motionItems) {
    assert.ok(item.previewArchetype, `Missing previewArchetype on ${item.id}`);
    assert.ok(item.sampleText, `Missing sampleText on ${item.id}`);
    const absPath = path.join(ROOT, item.filePath);
    const lua = fs.readFileSync(absPath, "utf8");
    const balance = validateLuaBraceBalance(lua);
    assert.equal(balance.balanced, true, `Unbalanced Lua braces in ${item.filePath}`);
    assert.match(lua, /GroupOperator/);
    assert.match(lua, /UseFrameFormatSettings = Input \{ Value = 1, \}/);
    assert.doesNotMatch(lua, /Width = Input \{ Value = 1920/);
  }

  execFileSync(process.execPath, [path.join(ROOT, "scripts", "build-drfx.mjs")], {
    cwd: ROOT,
    stdio: "pipe",
  });
  const drfxPath = path.join(ROOT, "dist", "FlowFX-Starter-Pack.drfx");
  assert.equal(fs.existsSync(drfxPath), true);
  assert.ok(fs.statSync(drfxPath).size > 20000);
});
