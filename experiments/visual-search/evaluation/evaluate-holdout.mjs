import { spawn } from "node:child_process";
import { promises as fs } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  parseModelProfile,
  PHASE24_CACHE_ROOT,
  readPhase24Json,
  readThresholdArtifact,
  requireDataRoot,
  splitDirectory,
} from "./phase-2.4/lib.mjs";

const [modelId, profileId, thresholdArtifactArgument] = process.argv.slice(2);
if (!modelId || !profileId || !thresholdArtifactArgument) {
  throw new Error(
    "Usage: node evaluation/evaluate-holdout.mjs <model> <profile> <frozen-threshold-artifact>",
  );
}
if (process.env.VISUAL_SEARCH_ALLOW_HOLDOUT !== "1") {
  throw new Error(
    "Holdout labels are closed. Set VISUAL_SEARCH_ALLOW_HOLDOUT=1 only after review approval.",
  );
}
parseModelProfile(modelId, profileId);
const thresholdArtifactPath = path.resolve(thresholdArtifactArgument);
await readThresholdArtifact(thresholdArtifactPath, modelId, profileId);
const dataRoot = requireDataRoot();
const manifest = await readPhase24Json("dataset-manifest.json");
const corpus = splitDirectory(manifest, dataRoot, "holdout");
const corpusStats = await fs.stat(corpus);
if (!corpusStats.isDirectory()) throw new Error("Holdout corpus is not a directory.");

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
await fs.mkdir(path.join(PHASE24_CACHE_ROOT, "holdout-evaluations"), { recursive: true });
const runRoot = await fs.mkdtemp(
  path.join(PHASE24_CACHE_ROOT, "holdout-evaluations", "run-"),
);
const dataDirectory = path.join(runRoot, "data", modelId, profileId);
const outputPath = path.resolve(
  process.env.VISUAL_SEARCH_HOLDOUT_OUTPUT ??
    path.join(runRoot, "reports", `${modelId}-${profileId}.json`),
);
await fs.mkdir(dataDirectory, { recursive: true });
await fs.mkdir(path.dirname(outputPath), { recursive: true });

function runNode(script, args, env = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [path.join(root, "evaluation", script), ...args], {
      cwd: root,
      env: {
        ...process.env,
        VISUAL_SEARCH_ALLOW_HOLDOUT: "1",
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
await runNode("evaluate-split.mjs", ["holdout", modelId, profileId], {
  VISUAL_SEARCH_EVALUATION_OUTPUT: outputPath,
  VISUAL_SEARCH_THRESHOLD_ARTIFACT: thresholdArtifactPath,
});

console.log(`Holdout report: ${outputPath}`);
console.log("The one-time holdout marker prevents this model/profile/dataset run from being repeated.");
