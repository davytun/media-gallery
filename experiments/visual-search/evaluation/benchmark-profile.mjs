import { spawn } from "node:child_process";
import { promises as fs } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { summarizeSamples } from "../dist/metrics.js";
import { getEffectiveProfile } from "../dist/profiles.js";
import {
  benchmarkSummary,
  loadCalibrationDataset,
  parseModelProfile,
  PHASE24_CACHE_ROOT,
  requireDataRoot,
  splitDirectory,
  writeJson,
} from "./phase-2.4/lib.mjs";

const [modelId, profileId] = process.argv.slice(2);
if (!modelId || !profileId) {
  throw new Error("Usage: node evaluation/benchmark-profile.mjs <model> <profile>");
}
parseModelProfile(modelId, profileId);
const { manifest } = await loadCalibrationDataset();
const dataRoot = requireDataRoot();
const corpus = splitDirectory(manifest, dataRoot, "calibration");
const corpusStats = await fs.stat(corpus);
if (!corpusStats.isDirectory()) throw new Error("Calibration corpus is not a directory.");

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
await fs.mkdir(path.join(PHASE24_CACHE_ROOT, "benchmark-runs"), { recursive: true });
const runRoot = await fs.mkdtemp(
  path.join(PHASE24_CACHE_ROOT, "benchmark-runs", "run-"),
);
const outputPath = path.resolve(
  process.env.VISUAL_SEARCH_BENCHMARK_PROFILE_OUTPUT ??
    path.join(PHASE24_CACHE_ROOT, "benchmarks", `${modelId}-${profileId}.json`),
);

function runNode(script, args, env) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [path.join(root, "evaluation", script), ...args], {
      cwd: root,
      env: { ...process.env, ...env },
      stdio: "inherit",
    });
    child.on("error", reject);
    child.on("exit", (code) => {
      if (code === 0) resolve();
      else reject(new Error(`${script} exited with code ${code}.`));
    });
  });
}

const preloadDataDirectory = path.join(runRoot, "preload-data", modelId, profileId);
await fs.mkdir(preloadDataDirectory, { recursive: true });
await runNode(
  "preload-model.mjs",
  [modelId, profileId],
  { VISUAL_SEARCH_DATA_DIR: preloadDataDirectory },
);

const runs = [];
for (let runIndex = 1; runIndex <= 3; runIndex += 1) {
  const dataDirectory = path.join(runRoot, "data", String(runIndex), modelId, profileId);
  const runOutputPath = path.join(runRoot, "reports", `${runIndex}.json`);
  await fs.mkdir(dataDirectory, { recursive: true });
  await runNode(
    "benchmark-worker.mjs",
    [modelId, profileId],
    {
      VISUAL_SEARCH_DATA_DIR: dataDirectory,
      VISUAL_SEARCH_BENCHMARK_OUTPUT: runOutputPath,
    },
  );
  const report = JSON.parse(await fs.readFile(runOutputPath, "utf8"));
  if (
    report.modelId !== modelId ||
    report.profileId !== profileId ||
    report.methodology?.warmupSearchesPerRun !== 5
  ) {
    throw new Error(`Benchmark worker returned an unexpected report for run ${runIndex}.`);
  }
  runs.push({ runIndex, reportPath: path.resolve(runOutputPath), report });
}

function timing(measurements, key) {
  return summarizeSamples(measurements.map((measurement) => measurement[key]));
}

function perViewTiming(measurements) {
  return summarizeSamples(
    measurements.flatMap((measurement) => measurement.perViewInferenceMs),
  );
}

function searchSummary(measurements) {
  return {
    queryCount: measurements.length,
    totalMs: timing(measurements, "latencyMs"),
    preprocessingMs: timing(measurements, "preprocessingMs"),
    inferenceMs: timing(measurements, "inferenceMs"),
    perViewInferenceMs: perViewTiming(measurements),
    rankingOverheadMs: timing(measurements, "rankingOverheadMs"),
    resultCount: timing(measurements, "resultCount"),
    queryViewCount: timing(measurements, "queryViewCount"),
  };
}

function bytesSummary(values) {
  return {
    count: values.length,
    min: Math.min(...values),
    max: Math.max(...values),
    mean: values.reduce((sum, value) => sum + value, 0) / values.length,
  };
}

const allMeasurements = runs.flatMap((run) => run.report.measurements);
const effective = getEffectiveProfile(modelId, profileId);
const peakRssBytes = runs.map((run) =>
  run.report.memory.processMax ?? run.report.memory.peakSampled.rssBytes,
);
const report = {
  generatedAt: new Date().toISOString(),
  runtime: runs[0].report.runtime,
  scope: "calibration only; holdout labels were not read",
  modelId,
  profileId,
  signature: effective.signature,
  runDirectory: runRoot,
  corpus: runs[0].report.corpus,
  methodology: {
    freshProcessPerRun: true,
    separateModelCachePreload: true,
    independentRuns: 3,
    warmupSearchesPerRun: 5,
    measuredSearchesPerRun: runs[0].report.methodology.measuredSearchesPerRun,
    threshold: runs[0].report.methodology.threshold,
    scoreNote: "Raw cosine values are model/profile-specific and are not confidence or identity scores.",
  },
  aggregate: {
    modelLoadMs: benchmarkSummary(runs.map((run) => run.report.modelLoadMs)),
    indexingDurationMs: benchmarkSummary(
      runs.map((run) => run.report.indexing.durationMs),
    ),
    indexingInferenceP50Ms: benchmarkSummary(
      runs.map((run) => run.report.indexing.inference.p50Ms),
    ),
    indexingInferenceP95Ms: benchmarkSummary(
      runs.map((run) => run.report.indexing.inference.p95Ms),
    ),
    indexingPreprocessingP50Ms: benchmarkSummary(
      runs.map((run) => run.report.indexing.preprocessing.p50Ms),
    ),
    indexingPreprocessingP95Ms: benchmarkSummary(
      runs.map((run) => run.report.indexing.preprocessing.p95Ms),
    ),
    peakRssBytes: Math.max(...peakRssBytes),
    cacheBytes: {
      model: bytesSummary(runs.map((run) => run.report.cacheBytes.model)),
      embeddings: bytesSummary(runs.map((run) => run.report.cacheBytes.embeddings)),
      manifest: bytesSummary(runs.map((run) => run.report.cacheBytes.manifest)),
    },
    search: {
      overall: searchSummary(allMeasurements),
      full: searchSummary(allMeasurements.filter((measurement) => measurement.mode === "full")),
      region: searchSummary(allMeasurements.filter((measurement) => measurement.mode === "region")),
    },
  },
  runs: runs.map(({ runIndex, reportPath, report: runReport }) => ({
    runIndex,
    reportPath,
    indexing: runReport.indexing,
    modelLoadMs: runReport.modelLoadMs,
    cacheBytes: runReport.cacheBytes,
    memory: runReport.memory,
    search: runReport.search,
  })),
};

await writeJson(outputPath, report);
console.log(`${modelId}/${profileId}: three independent calibration benchmark runs complete.`);
console.log(
  `Search p50/p95: ${report.aggregate.search.overall.totalMs.p50Ms.toFixed(1)}/` +
    `${report.aggregate.search.overall.totalMs.p95Ms.toFixed(1)}ms; ` +
    `peak RSS ${(report.aggregate.peakRssBytes / 1024 / 1024).toFixed(1)} MiB`,
);
console.log(`Report: ${outputPath}`);
