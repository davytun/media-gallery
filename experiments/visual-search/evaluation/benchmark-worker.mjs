import { promises as fs } from "node:fs";
import path from "node:path";
import { directorySize } from "../dist/cache.js";
import { memorySnapshot, summarizeSamples } from "../dist/metrics.js";
import { getModelDefinition } from "../dist/models.js";
import { getEffectiveProfile } from "../dist/profiles.js";
import {
  loadCalibrationDataset,
  parseModelProfile,
  requireDataRoot,
  splitDirectory,
  writeJson,
} from "./phase-2.4/lib.mjs";

const [modelId, profileId] = process.argv.slice(2);
if (!modelId || !profileId) {
  throw new Error("Usage: node evaluation/benchmark-worker.mjs <model> <profile>");
}
parseModelProfile(modelId, profileId);
const outputPath = process.env.VISUAL_SEARCH_BENCHMARK_OUTPUT;
if (!outputPath) throw new Error("VISUAL_SEARCH_BENCHMARK_OUTPUT is required.");
if (!process.env.VISUAL_SEARCH_DATA_DIR) {
  throw new Error("VISUAL_SEARCH_DATA_DIR is required for an isolated benchmark index.");
}

const { manifest, calibrationQueries } = await loadCalibrationDataset();
const dataRoot = requireDataRoot();
const corpus = splitDirectory(manifest, dataRoot, "calibration");
const engine = await import("../dist/engine.js");
await engine.setActiveModel(modelId, profileId);
const indexing = await engine.indexDirectory(corpus, modelId, profileId);
if (indexing.failedCount > 0) {
  throw new Error(`Benchmark indexing failures: ${JSON.stringify(indexing.failures)}`);
}
const status = await engine.getStatus();
if (status.metrics.modelCacheWarm !== true) {
  throw new Error("Benchmark requires a completed separate model-cache preload.");
}
const normalizePath = (value) => value.replaceAll("\\", "/");
const photosByPath = new Map(
  status.photos.map((photo) => [normalizePath(photo.relativePath), photo]),
);
const fullSpecs = calibrationQueries.queries.filter((query) => query.mode === "full");
const regionSpecs = calibrationQueries.queries.filter((query) => query.mode === "region");
if (fullSpecs.length === 0 || regionSpecs.length === 0) {
  throw new Error("Benchmark requires both full-image and region calibration queries.");
}
const threshold = getModelDefinition(modelId).defaultMinSimilarity;

async function measureSearch(spec) {
  const source = photosByPath.get(normalizePath(spec.source));
  if (!source) throw new Error(`Benchmark query source not indexed: ${spec.source}`);
  const input = await engine.getPhotoInput(source.id, modelId, profileId);
  const search = await engine.searchPhotographs(
    input,
    spec.region ?? null,
    source.id,
    threshold,
    modelId,
    profileId,
  );
  return {
    id: spec.id,
    mode: spec.mode,
    category: spec.category,
    resultCount: search.results.length,
    preprocessingMs: search.preprocessingMs,
    inferenceMs: search.inferenceMs,
    perViewInferenceMs: search.perViewInferenceMs,
    rankingOverheadMs: Math.max(
      0,
      search.latencyMs - search.preprocessingMs - search.inferenceMs,
    ),
    latencyMs: search.latencyMs,
    queryViewCount: search.queryViewCount,
    corpusViewCount: search.corpusViewCount,
  };
}

const warmupSpecs = [
  fullSpecs[0],
  regionSpecs[0],
  fullSpecs[1] ?? fullSpecs[0],
  regionSpecs[1] ?? regionSpecs[0],
  fullSpecs[2] ?? fullSpecs[0],
];
for (const spec of warmupSpecs) await measureSearch(spec);

const measurements = [];
for (const spec of calibrationQueries.queries) {
  measurements.push(await measureSearch(spec));
}

function timing(selected, key) {
  return summarizeSamples(selected.map((measurement) => measurement[key]));
}

function perViewTiming(selected) {
  return summarizeSamples(selected.flatMap((measurement) => measurement.perViewInferenceMs));
}

function searchSummary(selected) {
  return {
    queryCount: selected.length,
    totalMs: timing(selected, "latencyMs"),
    preprocessingMs: timing(selected, "preprocessingMs"),
    inferenceMs: timing(selected, "inferenceMs"),
    perViewInferenceMs: perViewTiming(selected),
    rankingOverheadMs: timing(selected, "rankingOverheadMs"),
    resultCount: timing(selected, "resultCount"),
    queryViewCount: timing(selected, "queryViewCount"),
  };
}

const effective = getEffectiveProfile(modelId, profileId);
const finalStatus = await engine.getStatus();
const finalMemory = memorySnapshot();
const manifestStats = await fs.stat(effective.manifestPath);
const report = {
  generatedAt: new Date().toISOString(),
  runtime: { node: process.version, platform: process.platform, arch: process.arch },
  scope: "calibration only; holdout labels were not read",
  modelId,
  profileId,
  signature: effective.signature,
  corpus: {
    directory: corpus,
    photoCount: finalStatus.photos.length,
    fullImageQueryCount: fullSpecs.length,
    regionQueryCount: regionSpecs.length,
  },
  methodology: {
    freshProcess: true,
    separateModelCachePreload: true,
    independentRuns: 3,
    warmupSearchesPerRun: 5,
    measuredSearchesPerRun: calibrationQueries.queries.length,
    threshold,
    scoreNote: "Raw cosine values are model/profile-specific and are not confidence or identity scores.",
  },
  indexing,
  modelLoadMs: finalStatus.metrics.modelLoadMs,
  modelCacheWarm: finalStatus.metrics.modelCacheWarm,
  cacheBytes: {
    model: await directorySize(effective.modelCacheRoot),
    embeddings: await directorySize(effective.embeddingCacheRoot),
    manifest: manifestStats.size,
  },
  memory: {
    baseline: finalStatus.metrics.memory.baseline,
    afterModelLoad: finalStatus.metrics.memory.afterModelLoad,
    afterIndexing: finalStatus.metrics.memory.afterIndexing,
    peakSampled: finalStatus.metrics.memory.peakSampled,
    processMax: finalMemory.maxRssBytes,
  },
  search: {
    overall: searchSummary(measurements),
    full: searchSummary(measurements.filter((measurement) => measurement.mode === "full")),
    region: searchSummary(measurements.filter((measurement) => measurement.mode === "region")),
  },
  measurements,
};
await writeJson(path.resolve(outputPath), report);
console.log(
  `${modelId}/${profileId} benchmark: ${measurements.length} measured searches, ` +
    `p95 ${report.search.overall.totalMs.p95Ms.toFixed(1)}ms`,
);
console.log(`Report: ${path.resolve(outputPath)}`);
