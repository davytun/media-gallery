import { spawn } from "node:child_process";
import { promises as fs } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { getEffectiveProfile, isProfileId } from "../dist/profiles.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const profileId = process.argv[2] ?? "baseline";
if (!isProfileId(profileId)) throw new Error("Usage: node evaluation/run.mjs [profile]");
const evaluationRoot = path.join(root, ".cache", "evaluation");
await fs.mkdir(evaluationRoot, { recursive: true });
const runRoot = await fs.mkdtemp(path.join(evaluationRoot, "run-"));

function runNode(script, modelId, profileId, dataDirectory, outputPath) {
  const args = [path.join(root, "evaluation", script), modelId, profileId];
  const env = {
    ...process.env,
    VISUAL_SEARCH_DATA_DIR: dataDirectory,
  };
  if (outputPath) {
    env.VISUAL_SEARCH_EVALUATION_OUTPUT = outputPath;
  } else {
    delete env.VISUAL_SEARCH_EVALUATION_OUTPUT;
  }

  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, args, {
      cwd: root,
      env,
      stdio: "inherit",
    });
    child.on("error", reject);
    child.on("exit", (code) => {
      if (code === 0) resolve();
      else reject(new Error(`${script} for ${modelId} exited with code ${code}.`));
    });
  });
}

const reports = {};
for (const modelId of ["clip", "dinov2"]) {
  const effective = getEffectiveProfile(modelId, profileId);
  const dataDirectory = profileId === "baseline"
    ? effective.dataRoot
    : path.join(runRoot, "data", modelId, profileId);
  if (profileId !== "baseline") await fs.mkdir(dataDirectory, { recursive: true });
  await runNode("preload-model.mjs", modelId, profileId, dataDirectory);
  const outputPath = path.join(runRoot, "reports", `${modelId}-${profileId}.json`);
  await runNode("evaluate-model.mjs", modelId, profileId, dataDirectory, outputPath);
  reports[modelId] = JSON.parse(await fs.readFile(outputPath, "utf8"));
}

function rowAt(report, rows, threshold) {
  return rows.find((row) => row.threshold === threshold);
}

function modelSummary(report) {
  const threshold = report.recommendedThreshold;
  const metrics = report.metrics;
  return {
    model: report.model,
    recommendedThreshold: threshold,
    quality: {
      overall: rowAt(report, report.overall, threshold),
      full: rowAt(report, report.byMode.full, threshold),
      region: rowAt(report, report.byMode.region, threshold),
      clothing: rowAt(report, report.byType.clothing, threshold),
      object: rowAt(report, report.byType.object, threshold),
      scene: rowAt(report, report.byType.scene, threshold),
    },
    performance: report.performance,
    indexing: report.indexing,
    inference: metrics.inference,
    search: metrics.search,
    modelLoadMs: metrics.modelLoadMs,
    modelCacheWarm: metrics.modelCacheWarm,
    modelArtifactBytes: metrics.modelArtifactBytes,
    memory: {
      baseline: metrics.memory.baseline,
      afterModelLoad: metrics.memory.afterModelLoad,
      afterIndexing: metrics.memory.afterIndexing,
      peakSampled: metrics.memory.peakSampled,
      processMax: report.finalMemory.maxRssBytes,
    },
  };
}

const comparison = {
  generatedAt: new Date().toISOString(),
  runDirectory: runRoot,
  profileId,
  methodology: {
    corpus: "36 files / 35 unique content IDs",
    queries: "11 manually labeled queries: 5 full-image and 6 region",
    relevance: "Unique content IDs; exact source photo excluded",
    resultLimit: 10,
    thresholdSelection: "Best micro-F1, then higher precision, fewer results, higher threshold",
    memory: "Each model evaluated in a fresh Node process after a separate model-cache preload",
    scoreNote: "Raw cosine values are model-specific and are not confidence percentages",
  },
  models: {
    clip: modelSummary(reports.clip),
    dinov2: modelSummary(reports.dinov2),
  },
};

const comparisonPath = path.join(runRoot, "comparison.json");
await fs.writeFile(comparisonPath, `${JSON.stringify(comparison, null, 2)}\n`);

console.log("\nComparative summary at each model's selected threshold");
for (const [modelId, summary] of Object.entries(comparison.models)) {
  const { overall, full, region } = summary.quality;
  console.log(
    `${modelId}: t=${summary.recommendedThreshold.toFixed(2)} | ` +
      `overall P/R/F1=${overall.precision.toFixed(3)}/${overall.recall.toFixed(3)}/${overall.f1.toFixed(3)} | ` +
      `full F1=${full.f1.toFixed(3)} | region F1=${region.f1.toFixed(3)} | ` +
      `load=${summary.modelLoadMs.toFixed(0)}ms | ` +
      `peakRSS=${(summary.memory.peakSampled.rssBytes / 1024 / 1024).toFixed(0)}MiB | ` +
      `modelCache=${(summary.modelArtifactBytes / 1024 / 1024).toFixed(1)}MiB`,
  );
}
console.log(`Comparison: ${comparisonPath}`);
