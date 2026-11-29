import { spawn } from "node:child_process";
import { promises as fs } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  loadCalibrationDataset,
  parseModelProfile,
  PHASE24_CACHE_ROOT,
  requireDataRoot,
  splitDirectory,
} from "./phase-2.4/lib.mjs";

const [modelId, profileId] = process.argv.slice(2);
if (!modelId || !profileId) {
  throw new Error("Usage: node evaluation/run-calibration.mjs <model> <profile>");
}
parseModelProfile(modelId, profileId);
const { manifest } = await loadCalibrationDataset();
const dataRoot = requireDataRoot();
const corpus = splitDirectory(manifest, dataRoot, "calibration");
const corpusStats = await fs.stat(corpus);
if (!corpusStats.isDirectory()) throw new Error("Calibration corpus is not a directory.");

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
await fs.mkdir(path.join(PHASE24_CACHE_ROOT, "calibration-runs"), { recursive: true });
const runRoot = await fs.mkdtemp(
  path.join(PHASE24_CACHE_ROOT, "calibration-runs", "run-"),
);
const dataDirectory = path.join(runRoot, "data", modelId, profileId);
const reportPath = path.join(runRoot, "reports", `${modelId}-${profileId}.json`);
const thresholdPath = path.resolve(
  process.env.VISUAL_SEARCH_THRESHOLD_OUTPUT ??
    path.join(PHASE24_CACHE_ROOT, "thresholds", `${modelId}-${profileId}.json`),
);
try {
  await fs.access(thresholdPath);
  throw new Error(`Refusing to overwrite frozen threshold artifact: ${thresholdPath}`);
} catch (error) {
  if (error?.code !== "ENOENT") throw error;
}
await fs.mkdir(dataDirectory, { recursive: true });
await fs.mkdir(path.dirname(reportPath), { recursive: true });

function runNode(script, args, env = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [path.join(root, "evaluation", script), ...args], {
      cwd: root,
      env: {
        ...process.env,
        VISUAL_SEARCH_ALLOW_HOLDOUT: "0",
        VISUAL_SEARCH_DATA_DIR: dataDirectory,
        ...env,
      },
      stdio: "inherit",
    });
    child.on("error", reject);
    child.on("exit", (code) => {
      if (code === 0) resolve();
      else reject(new Error(`${script} exited with code ${code}.`));
    });
  });
}

await runNode("preload-model.mjs", [modelId, profileId]);
await runNode("evaluate-split.mjs", ["calibration", modelId, profileId], {
  VISUAL_SEARCH_EVALUATION_OUTPUT: reportPath,
});
await runNode("calibrate-thresholds.mjs", [modelId, profileId, reportPath], {
  VISUAL_SEARCH_THRESHOLD_OUTPUT: thresholdPath,
});

console.log(`Calibration report: ${reportPath}`);
console.log(`Frozen threshold artifact: ${thresholdPath}`);
console.log("Holdout labels were not read. Candidate advancement still requires review approval.");
