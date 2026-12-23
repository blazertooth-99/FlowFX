import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, "..");

const LIBRARY_DIR = path.join(ROOT, "library");
const DIST_DIR = path.join(ROOT, "dist");
const STAGE_DIR = path.join(DIST_DIR, "_drfx_stage");
const ZIP_PATH = path.join(DIST_DIR, "FlowFX-Starter-Pack.zip");
const DRFX_PATH = path.join(DIST_DIR, "FlowFX-Starter-Pack.drfx");

function copySettings(srcDir, destDir) {
  fs.mkdirSync(destDir, { recursive: true });
  if (!fs.existsSync(srcDir)) return 0;
  let count = 0;
  for (const file of fs.readdirSync(srcDir)) {
    if (!file.endsWith(".setting")) continue;
    fs.copyFileSync(path.join(srcDir, file), path.join(destDir, file));
    count += 1;
  }
  return count;
}

fs.rmSync(STAGE_DIR, { recursive: true, force: true });
fs.mkdirSync(DIST_DIR, { recursive: true });

const tCount = copySettings(
  path.join(LIBRARY_DIR, "transitions"),
  path.join(STAGE_DIR, "Edit", "Transitions", "FlowFX")
);
const eCount = copySettings(
  path.join(LIBRARY_DIR, "effects"),
  path.join(STAGE_DIR, "Edit", "Effects", "FlowFX")
);
const mCount = copySettings(
  path.join(LIBRARY_DIR, "motion"),
  path.join(STAGE_DIR, "Edit", "Titles", "FlowFX")
);

if (tCount + eCount + mCount === 0) {
  console.error("No .setting templates found. Run `npm run generate` first.");
  process.exit(1);
}

fs.rmSync(ZIP_PATH, { force: true });
fs.rmSync(DRFX_PATH, { force: true });

if (process.platform === "win32") {
  execFileSync(
    "powershell",
    [
      "-NoProfile",
      "-Command",
      `Compress-Archive -Path '${STAGE_DIR}\\*' -DestinationPath '${ZIP_PATH}' -Force`,
    ],
    { stdio: "inherit" }
  );
} else {
  execFileSync("zip", ["-r", ZIP_PATH, "."], { cwd: STAGE_DIR, stdio: "inherit" });
}

fs.renameSync(ZIP_PATH, DRFX_PATH);
fs.rmSync(STAGE_DIR, { recursive: true, force: true });

const sizeKb = (fs.statSync(DRFX_PATH).size / 1024).toFixed(1);
console.log(
  `Built ${path.relative(ROOT, DRFX_PATH)} (${sizeKb} KB) with ${tCount} transitions, ${eCount} effects, ${mCount} motion titles.`
);
