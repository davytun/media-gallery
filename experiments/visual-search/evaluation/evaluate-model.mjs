import { promises as fs } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { isModelId } from "../dist/models.js";
import { assertProfileAvailable, isProfileId } from "../dist/profiles.js";
import { memorySnapshot, summarizeSamples } from "../dist/metrics.js";

const modelId = process.argv[2];
const profileId = process.argv[3] ?? "baseline";
if (!isModelId(modelId) || !isProfileId(profileId)) {
  throw new Error("Usage: node evaluation/evaluate-model.mjs <clip|dinov2> [profile]");
}
assertProfileAvailable(modelId, profileId);

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const fixture = JSON.parse(
  await fs.readFile(path.join(root, "evaluation", "queries.json"), "utf8"),
);
const corpus = path.join(root, fixture.corpusDirectory);
const outputPath = process.env.VISUAL_SEARCH_EVALUATION_OUTPUT;
if (!outputPath) {
  throw new Error("VISUAL_SEARCH_EVALUATION_OUTPUT is required.");
}

const { getPhotoInput, getStatus, indexDirectory, searchPhotographs, setActiveModel } =
  await import("../dist/engine.js");
await setActiveModel(modelId, profileId);
const indexing = await indexDirectory(corpus, modelId, profileId);
const status = await getStatus();
const uniqueIds = new Set(status.photos.map((photo) => photo.id));

if (status.photos.length !== fixture.expectedFileCount) {
  throw new Error(`Expected ${fixture.expectedFileCount} files, found ${status.photos.length}.`);
}
if (uniqueIds.size !== fixture.expectedUniqueImageCount) {
  throw new Error(
    `Expected ${fixture.expectedUniqueImageCount} unique images, found ${uniqueIds.size}.`,
  );
}
if (indexing.failedCount !== 0) {
  throw new Error(`Indexing failures: ${JSON.stringify(indexing.failures)}`);
}

const photosByPath = new Map(status.photos.map((photo) => [photo.relativePath, photo]));
const queries = [];
for (const spec of fixture.queries) {
  const source = photosByPath.get(spec.source);
  if (!source) {
    throw new Error(`Query source not found: ${spec.source}`);
  }

  const relevantIds = new Set(
    spec.relevant.map((relativePath) => {
      const photo = photosByPath.get(relativePath);
      if (!photo) {
        throw new Error(`Relevant photograph not found: ${relativePath}`);
      }
      return photo.id;
    }),
  );
  relevantIds.delete(source.id);

  const input = await getPhotoInput(source.id, modelId, profileId);
  const search = await searchPhotographs(
    input,
    spec.region ?? null,
    source.id,
    0,
    modelId,
    profileId,
    { includeUncapped: true },
  );
  const ranked = search.results.map((result) => ({
    id: result.photo.id,
    path: result.photo.relativePath,
    score: result.score,
    relevant: relevantIds.has(result.photo.id),
  }));

  queries.push({
    name: spec.name,
    type: spec.type,
    mode: spec.mode,
    sourcePath: source.relativePath,
    relevantCount: relevantIds.size,
    ranked,
    diagnosticRanked: (search.diagnosticResults ?? []).map((result) => ({
      id: result.photo.id,
      path: result.photo.relativePath,
      score: result.score,
      relevant: relevantIds.has(result.photo.id),
    })),
    inferenceMs: search.inferenceMs,
    perViewInferenceMs: search.perViewInferenceMs,
    preprocessingMs: search.preprocessingMs,
    latencyMs: search.latencyMs,
  });
  console.log(
    `${modelId} ${spec.name}: ${ranked[0]?.path ?? "none"} @ ${ranked[0]?.score.toFixed(4) ?? "—"}`,
  );
}

const thresholds = [
  0, 0.1, 0.15, 0.2, 0.25, 0.3, 0.35, 0.4, 0.45, 0.5, 0.55, 0.6, 0.65, 0.7, 0.75,
  0.8, 0.85, 0.9, 0.95,
];

function summarize(selectedQueries, threshold) {
  let returned = 0;
  let truePositives = 0;
  let falsePositives = 0;
  let relevantFound = 0;
  let relevantTotal = 0;
  let emptyQueries = 0;
  let topOneRelevant = 0;

  for (const query of selectedQueries) {
    const matches = query.ranked.filter((result) => result.score >= threshold);
    returned += matches.length;
    truePositives += matches.filter((result) => result.relevant).length;
    falsePositives += matches.filter((result) => !result.relevant).length;
    relevantFound += matches.filter((result) => result.relevant).length;
    relevantTotal += query.relevantCount;
    if (matches.length === 0) emptyQueries += 1;
    if (matches[0]?.relevant) topOneRelevant += 1;
  }

  const precision = truePositives + falsePositives === 0 ? 0 : truePositives / (truePositives + falsePositives);
  const recall = relevantTotal === 0 ? 0 : relevantFound / relevantTotal;
  const f1 = precision + recall === 0 ? 0 : (2 * precision * recall) / (precision + recall);
  return {
    threshold,
    averageResults: returned / selectedQueries.length,
    emptyRate: emptyQueries / selectedQueries.length,
    precision,
    recall,
    f1,
    top1Accuracy: topOneRelevant / selectedQueries.length,
    truePositives,
    falsePositives,
    relevantFound,
    relevantTotal,
  };
}

function sweep(selectedQueries) {
  return thresholds.map((threshold) => summarize(selectedQueries, threshold));
}

function selectThreshold(rows) {
  return [...rows].sort(
    (left, right) =>
      right.f1 - left.f1 ||
      right.precision - left.precision ||
      left.averageResults - right.averageResults ||
      right.threshold - left.threshold,
  )[0];
}

function timing(selectedQueries, key) {
  return summarizeSamples(selectedQueries.map((query) => query[key]));
}

const overall = sweep(queries);
const byMode = Object.fromEntries(
  ["full", "region"].map((mode) => [
    mode,
    sweep(queries.filter((query) => query.mode === mode)),
  ]),
);
const byType = Object.fromEntries(
  ["clothing", "object", "scene"].map((type) => [
    type,
    sweep(queries.filter((query) => query.type === type)),
  ]),
);
const byModeAndType = {};
for (const mode of ["full", "region"]) {
  for (const type of ["clothing", "object", "scene"]) {
    const selectedQueries = queries.filter(
      (query) => query.mode === mode && query.type === type,
    );
    if (selectedQueries.length > 0) {
      byModeAndType[`${mode}-${type}`] = sweep(selectedQueries);
    }
  }
}
const recommended = selectThreshold(overall);
const modelStatus = status.models.find((model) => model.id === modelId);
const report = {
  generatedAt: new Date().toISOString(),
  runtime: { node: process.version, platform: process.platform, arch: process.arch },
  model: modelStatus,
  modelId,
  profileId,
  signature: status.activeProfileSignature,
  corpus: {
    directory: corpus,
    fileCount: status.photos.length,
    uniqueImageCount: uniqueIds.size,
    queryCount: queries.length,
    fullImageQueryCount: queries.filter((query) => query.mode === "full").length,
    regionQueryCount: queries.filter((query) => query.mode === "region").length,
  },
  indexing,
  metrics: status.metrics,
  finalMemory: memorySnapshot(),
  performance: {
    full: {
      inference: timing(queries.filter((query) => query.mode === "full"), "inferenceMs"),
      searchLatency: timing(queries.filter((query) => query.mode === "full"), "latencyMs"),
    },
    region: {
      inference: timing(queries.filter((query) => query.mode === "region"), "inferenceMs"),
      searchLatency: timing(queries.filter((query) => query.mode === "region"), "latencyMs"),
    },
  },
  thresholds,
  overall,
  byMode,
  byType,
  byModeAndType,
  recommendedThreshold: recommended.threshold,
  queries,
};

await fs.mkdir(path.dirname(outputPath), { recursive: true });
await fs.writeFile(outputPath, `${JSON.stringify(report, null, 2)}\n`);
console.log(
  `${modelId}/${profileId}: threshold ${recommended.threshold.toFixed(2)}, ` +
    `precision ${recommended.precision.toFixed(3)}, recall ${recommended.recall.toFixed(3)}, ` +
    `F1 ${recommended.f1.toFixed(3)}, avg results ${recommended.averageResults.toFixed(2)}`,
);
console.log(`Report: ${outputPath}`);
