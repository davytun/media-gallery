import { createHash } from "node:crypto";
import { promises as fs } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  DATASET_CATEGORIES,
  validateDatasetManifest,
  validateQuerySet,
} from "../../dist/dataset.js";
import {
  assertProfileAvailable,
  getEffectiveProfile,
  isProfileId,
} from "../../dist/profiles.js";
import { getModelDefinition, isModelId } from "../../dist/models.js";

export const EXPERIMENT_ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../..",
);
export const PHASE24_ROOT = path.join(EXPERIMENT_ROOT, "evaluation", "phase-2.4");
export const PHASE24_CACHE_ROOT = path.join(EXPERIMENT_ROOT, ".cache", "phase-2.4");

export async function readPhase24Json(name) {
  return JSON.parse(await fs.readFile(path.join(PHASE24_ROOT, name), "utf8"));
}

export async function writeJson(filePath, value) {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  await fs.writeFile(filePath, `${JSON.stringify(value, null, 2)}\n`);
}

export async function writeJsonExclusive(filePath, value) {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  try {
    await fs.writeFile(filePath, `${JSON.stringify(value, null, 2)}\n`, { flag: "wx" });
  } catch (error) {
    if (error?.code === "EEXIST") {
      throw new Error(`Refusing to overwrite frozen artifact: ${filePath}`);
    }
    throw error;
  }
}

export function datasetFingerprint(manifest, calibrationQueries) {
  return createHash("sha256")
    .update(JSON.stringify({ manifest, calibrationQueries }))
    .digest("hex");
}

export function assertFrozenThresholdArtifact(artifact, modelId, profileId) {
  if (!isModelId(modelId) || !isProfileId(profileId)) {
    throw new Error("A valid model and profile are required for the threshold artifact.");
  }
  assertProfileAvailable(modelId, profileId);
  const effective = getEffectiveProfile(modelId, profileId);
  if (
    !artifact ||
    artifact.status !== "frozen" ||
    artifact.modelId !== modelId ||
    artifact.profileId !== profileId ||
    artifact.signature !== effective.signature ||
    !artifact.modes ||
    typeof artifact.modes !== "object"
  ) {
    throw new Error("Threshold artifact is not a frozen matching model/profile calibration.");
  }
  for (const mode of ["full", "region"]) {
    const value = artifact.modes[mode];
    if (typeof value !== "number" || !Number.isFinite(value) || value < 0 || value > 1) {
      throw new Error(`Threshold artifact has an invalid ${mode} threshold.`);
    }
    const source = artifact.sources?.[mode] ?? "calibrated";
    if (!["default", "manual", "calibrated"].includes(source)) {
      throw new Error(`Threshold artifact has an invalid ${mode} threshold source.`);
    }
    if (artifact.categories?.[mode] !== undefined) {
      if (!artifact.categories[mode] || typeof artifact.categories[mode] !== "object") {
        throw new Error(`Threshold artifact has invalid ${mode} category thresholds.`);
      }
      for (const category of DATASET_CATEGORIES) {
        const categoryValue = artifact.categories[mode][category];
        if (
          categoryValue !== undefined &&
          (typeof categoryValue !== "number" ||
            !Number.isFinite(categoryValue) ||
            categoryValue < 0 ||
            categoryValue > 1)
        ) {
          throw new Error(`Threshold artifact has an invalid ${mode}/${category} threshold.`);
        }
      }
    }
  }
  return artifact;
}

export async function readThresholdArtifact(filePath, modelId, profileId) {
  if (!filePath) throw new Error("A frozen threshold artifact path is required.");
  const artifact = JSON.parse(await fs.readFile(path.resolve(filePath), "utf8"));
  return assertFrozenThresholdArtifact(artifact, modelId, profileId);
}

export function defaultThresholdArtifact(modelId, profileId) {
  const effective = getEffectiveProfile(modelId, profileId);
  const value = getModelDefinition(modelId).defaultMinSimilarity;
  return {
    status: "frozen",
    modelId,
    profileId,
    signature: effective.signature,
    modes: { full: value, region: value },
    sources: { full: "default", region: "default" },
  };
}

export async function sha256File(filePath) {
  return createHash("sha256").update(await fs.readFile(filePath)).digest("hex");
}

export function assertValidation(result, label) {
  if (result.errors.length > 0) {
    throw new Error(`${label} validation failed:\n- ${result.errors.join("\n- ")}`);
  }
}

export async function loadCalibrationDataset() {
  const [manifest, calibrationQueries] = await Promise.all([
    readPhase24Json("dataset-manifest.json"),
    readPhase24Json("calibration-queries.json"),
  ]);
  assertValidation(validateDatasetManifest(manifest), "Dataset manifest");
  assertValidation(validateQuerySet(calibrationQueries, manifest), "Calibration queries");
  return { manifest, calibrationQueries };
}

export async function loadHoldoutDataset() {
  const [manifest, calibrationQueries, holdoutQueries] = await Promise.all([
    readPhase24Json("dataset-manifest.json"),
    readPhase24Json("calibration-queries.json"),
    readPhase24Json("holdout-queries.json"),
  ]);
  assertValidation(validateDatasetManifest(manifest), "Dataset manifest");
  assertValidation(validateQuerySet(calibrationQueries, manifest), "Calibration queries");
  assertValidation(validateQuerySet(holdoutQueries, manifest), "Holdout queries");
  return { manifest, calibrationQueries, holdoutQueries };
}

export function requireDataRoot() {
  const value = process.env.VISUAL_SEARCH_PHASE24_DATA_ROOT;
  if (!value) {
    throw new Error(
      "VISUAL_SEARCH_PHASE24_DATA_ROOT must point to the ignored local Phase 2.4 data directory.",
    );
  }
  return path.resolve(value);
}

export function splitDirectory(manifest, dataRoot, split) {
  const relative = manifest.splitDirectories[split];
  const directory = path.resolve(dataRoot, relative);
  const relativeToRoot = path.relative(dataRoot, directory);
  if (relativeToRoot.startsWith("..") || path.isAbsolute(relativeToRoot)) {
    throw new Error(`Unsafe ${split} directory.`);
  }
  return directory;
}

export function parseModelProfile(modelId, profileId) {
  if (!isModelId(modelId)) throw new Error("A valid model ID is required.");
  if (!isProfileId(profileId)) throw new Error("A valid profile ID is required.");
  assertProfileAvailable(modelId, profileId);
  return { modelId, profileId };
}

function queryThreshold(query, threshold) {
  return typeof threshold === "function" ? threshold(query) : threshold;
}

function rankedMatches(query, threshold, key) {
  const selectedThreshold = queryThreshold(query, threshold);
  return (query[key] ?? [])
    .filter((result) => result.score >= selectedThreshold)
    .slice(0, key === "ranked" ? 10 : undefined);
}

export function summarizeQuerySet(queries, threshold, rankingKey = "ranked") {
  if (queries.length === 0) {
    throw new Error("Cannot summarize an empty query set.");
  }
  let returned = 0;
  let labeledReturned = 0;
  let truePositives = 0;
  let falsePositives = 0;
  let unlabeledRetrieved = 0;
  let relevantFound = 0;
  let uncappedRelevantFound = 0;
  let relevantTotal = 0;
  let emptyQueries = 0;
  let topOneRelevant = 0;
  let macroPrecision = 0;
  let macroRecall = 0;
  let macroF1 = 0;
  let macroUncappedRecall = 0;

  for (const query of queries) {
    const matches = rankedMatches(query, threshold, rankingKey);
    const uncapped = (query.diagnosticRanked ?? []).filter(
      (result) => result.score >= queryThreshold(query, threshold),
    );
    const queryTruePositives = matches.filter((result) => result.relevant).length;
    const queryFalsePositives = matches.filter((result) => result.irrelevant).length;
    const queryLabeled = queryTruePositives + queryFalsePositives;
    const queryUnlabeled = matches.length - queryLabeled;
    const queryRelevantFound = uncapped.filter((result) => result.relevant).length;
    const precision = queryLabeled > 0 ? queryTruePositives / queryLabeled : 0;
    const recall = query.relevantCount > 0 ? queryTruePositives / query.relevantCount : 0;
    const uncappedRecall = query.relevantCount > 0 ? queryRelevantFound / query.relevantCount : 0;
    const f1 = precision + recall > 0 ? (2 * precision * recall) / (precision + recall) : 0;

    returned += matches.length;
    labeledReturned += queryLabeled;
    truePositives += queryTruePositives;
    falsePositives += queryFalsePositives;
    unlabeledRetrieved += queryUnlabeled;
    relevantFound += queryTruePositives;
    uncappedRelevantFound += queryRelevantFound;
    relevantTotal += query.relevantCount;
    if (matches.length === 0) emptyQueries += 1;
    if (matches[0]?.relevant) topOneRelevant += 1;
    macroPrecision += precision;
    macroRecall += recall;
    macroF1 += f1;
    macroUncappedRecall += uncappedRecall;
  }

  const precision = labeledReturned > 0 ? truePositives / labeledReturned : 0;
  const recall = relevantTotal > 0 ? relevantFound / relevantTotal : 0;
  const uncappedRecall = relevantTotal > 0 ? uncappedRelevantFound / relevantTotal : 0;
  const f1 = precision + recall > 0 ? (2 * precision * recall) / (precision + recall) : 0;
  return {
    threshold: typeof threshold === "function" ? null : threshold,
    queryCount: queries.length,
    averageResults: returned / queries.length,
    emptyRate: emptyQueries / queries.length,
    precision,
    recall,
    f1,
    macroPrecision: macroPrecision / queries.length,
    macroRecall: macroRecall / queries.length,
    macroF1: macroF1 / queries.length,
    macroUncappedRecall: macroUncappedRecall / queries.length,
    recallAt10: recall,
    uncappedRecall,
    top1Accuracy: topOneRelevant / queries.length,
    falsePositivesPerQuery: falsePositives / queries.length,
    truePositives,
    falsePositives,
    unlabeledRetrieved,
    labeledReturned,
    returned,
    relevantFound,
    uncappedRelevantFound,
    relevantTotal,
  };
}

export function thresholdSweep(queries, liveDefault) {
  const thresholds = new Set([liveDefault]);
  for (let step = 4; step <= 19; step += 1) thresholds.add(step * 0.05);
  return [...thresholds]
    .sort((left, right) => left - right)
    .map((threshold) => summarizeQuerySet(queries, threshold));
}

function hashSeed(value) {
  return createHash("sha256").update(value).digest().readUInt32LE(0);
}

function mulberry32(seed) {
  let state = seed;
  return () => {
    state += 0x6d2b79f5;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

function percentile(values, fraction) {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((left, right) => left - right);
  return sorted[Math.min(sorted.length - 1, Math.ceil(sorted.length * fraction) - 1)];
}

export function bootstrapPrecisionFifth(queries, threshold, seedKey, resamples = 1000) {
  const clusters = new Map();
  for (const query of queries) {
    const cluster = query.sourceSceneId ?? query.groupId ?? query.id;
    const values = clusters.get(cluster) ?? [];
    values.push(query);
    clusters.set(cluster, values);
  }
  const clusterValues = [...clusters.values()];
  if (clusterValues.length === 0) return 0;
  const random = mulberry32(hashSeed(seedKey));
  const samples = [];
  for (let iteration = 0; iteration < resamples; iteration += 1) {
    let truePositives = 0;
    let labeledReturned = 0;
    for (let draw = 0; draw < clusterValues.length; draw += 1) {
      const cluster = clusterValues[Math.floor(random() * clusterValues.length)];
      for (const query of cluster) {
        for (const result of rankedMatches(query, threshold, "ranked")) {
          if (result.relevant) truePositives += 1;
          if (result.relevant || result.irrelevant) labeledReturned += 1;
        }
      }
    }
    samples.push(labeledReturned > 0 ? truePositives / labeledReturned : 0);
  }
  return percentile(samples, 0.05);
}

export function selectCalibratedThreshold(rows, baseline, mode, seedKey, queries) {
  const precisionFloor = Math.max(0.4, baseline.precision - 0.02);
  const recallFloor = mode === "region" ? Math.min(1, baseline.recall + 0.05) : baseline.recall;
  const evaluated = rows.map((row) => ({
    ...row,
    bootstrapPrecisionFifth: bootstrapPrecisionFifth(
      queries,
      row.threshold,
      `${seedKey}:${row.threshold}`,
    ),
  }));
  const feasible = evaluated.filter(
    (row) =>
      row.precision >= precisionFloor &&
      row.recall >= recallFloor &&
      row.emptyRate <= 0.2 &&
      row.averageResults <= 5 &&
      row.falsePositivesPerQuery <= baseline.falsePositivesPerQuery + 0.1,
  );
  feasible.sort(
    (left, right) =>
      right.bootstrapPrecisionFifth - left.bootstrapPrecisionFifth ||
      right.threshold - left.threshold ||
      left.averageResults - right.averageResults ||
      right.f1 - left.f1,
  );
  return {
    selected: feasible[0] ?? null,
    feasible,
    evaluated,
    precisionFloor,
    recallFloor,
  };
}

export function uniqueGroups(queries) {
  return new Set(queries.map((query) => query.sourceSceneId ?? query.groupId)).size;
}

export function categoryThreshold(raw, modeThreshold, groupCount) {
  const weight = groupCount / (groupCount + 8);
  const shrunk = modeThreshold + (raw - modeThreshold) * weight;
  return Math.max(modeThreshold - 0.05, Math.min(modeThreshold + 0.05, shrunk));
}

export function groupCounts(manifest, split, category = null) {
  return new Set(
    manifest.groups
      .filter((group) => group.split === split && (!category || group.category === category))
      .map((group) => group.sourceSceneId),
  ).size;
}

export function calibrationSupport(manifest, category = null) {
  return {
    calibrationGroups: groupCounts(manifest, "calibration", category),
    holdoutGroups: groupCounts(manifest, "holdout", category),
    modeSupported:
      groupCounts(manifest, "calibration") >= 16 &&
      groupCounts(manifest, "holdout") >= 8,
    categorySupported:
      groupCounts(manifest, "calibration", category) >= 8 &&
      groupCounts(manifest, "holdout", category) >= 4,
  };
}

export function applyThresholdArtifact(queries, artifact) {
  return queries.map((query) => {
    const modeThreshold = artifact.modes[query.mode];
    const categoryThreshold = artifact.categories?.[query.mode]?.[query.category];
    const appliedThreshold = categoryThreshold ?? modeThreshold;
    const appliedThresholdSource = categoryThreshold !== undefined
      ? "calibrated-category"
      : artifact.sources?.[query.mode] ?? "calibrated";
    if (!Number.isFinite(appliedThreshold)) {
      throw new Error(`No threshold is available for ${query.mode}/${query.category}.`);
    }
    return { ...query, appliedThreshold, appliedThresholdSource };
  });
}

function groupedSummaries(queries, threshold, key) {
  const groups = new Map();
  for (const query of queries) {
    const value = query[key];
    const selected = groups.get(value) ?? [];
    selected.push(query);
    groups.set(value, selected);
  }
  return Object.fromEntries(
    [...groups.entries()]
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([value, selected]) => [
        value,
        {
          ...summarizeQuerySet(selected, threshold),
          independentGroups: uniqueGroups(selected),
        },
      ]),
  );
}

export function summarizeDimensions(queries, threshold) {
  const byMode = groupedSummaries(queries, threshold, "mode");
  const byCategory = groupedSummaries(queries, threshold, "category");
  const byScale = groupedSummaries(queries, threshold, "scale");
  const byCategoryAndMode = {};
  for (const category of [...new Set(queries.map((query) => query.category))].sort()) {
    for (const mode of ["full", "region"]) {
      const selected = queries.filter(
        (query) => query.category === category && query.mode === mode,
      );
      if (selected.length > 0) {
        byCategoryAndMode[`${category}-${mode}`] = {
          ...summarizeQuerySet(selected, threshold),
          independentGroups: uniqueGroups(selected),
        };
      }
    }
  }
  return {
    overall: { ...summarizeQuerySet(queries, threshold), independentGroups: uniqueGroups(queries) },
    byMode,
    byCategory,
    byScale,
    byCategoryAndMode,
  };
}

function sampledRecall(pairs) {
  let relevantFound = 0;
  let relevantTotal = 0;
  for (const [candidate, baseline] of pairs) {
    const candidateMatches = rankedMatches(candidate, candidate.appliedThreshold, "ranked");
    const baselineMatches = rankedMatches(baseline, baseline.appliedThreshold, "ranked");
    relevantFound += candidateMatches.filter((result) => result.relevant).length;
    relevantFound -= baselineMatches.filter((result) => result.relevant).length;
    relevantTotal += candidate.relevantCount;
  }
  return relevantTotal > 0 ? relevantFound / relevantTotal : 0;
}

export function bootstrapPairedRecallDifference(
  candidateQueries,
  baselineQueries,
  seedKey,
  resamples = 1000,
) {
  const baselineById = new Map(baselineQueries.map((query) => [query.id, query]));
  if (baselineById.size !== baselineQueries.length || baselineById.size !== candidateQueries.length) {
    throw new Error("Baseline and candidate holdout reports must contain the same unique query IDs.");
  }
  const clusters = new Map();
  for (const candidate of candidateQueries) {
    const baseline = baselineById.get(candidate.id);
    if (!baseline) throw new Error(`Baseline holdout report is missing query ${candidate.id}.`);
    if (baseline.relevantCount !== candidate.relevantCount) {
      throw new Error(`Baseline and candidate relevance counts differ for ${candidate.id}.`);
    }
    const key = candidate.sourceSceneId ?? candidate.groupId ?? candidate.id;
    const pairs = clusters.get(key) ?? [];
    pairs.push([candidate, baseline]);
    clusters.set(key, pairs);
  }
  const clusterValues = [...clusters.values()];
  if (clusterValues.length === 0) throw new Error("Cannot bootstrap an empty query set.");
  const random = mulberry32(hashSeed(seedKey));
  const samples = [];
  for (let iteration = 0; iteration < resamples; iteration += 1) {
    const pairs = [];
    for (let draw = 0; draw < clusterValues.length; draw += 1) {
      pairs.push(...clusterValues[Math.floor(random() * clusterValues.length)]);
    }
    samples.push(sampledRecall(pairs));
  }
  return {
    resamples,
    mean: samples.reduce((sum, value) => sum + value, 0) / samples.length,
    fifthPercentile: percentile(samples, 0.05),
    median: percentile(samples, 0.5),
    ninetyFifthPercentile: percentile(samples, 0.95),
    probabilityGreaterThanZero: samples.filter((value) => value > 0).length / samples.length,
  };
}

export async function beginHoldoutRun(modelId, profileId, thresholdArtifactPath) {
  if (process.env.VISUAL_SEARCH_ALLOW_HOLDOUT !== "1") {
    throw new Error("Holdout labels are closed. Set VISUAL_SEARCH_ALLOW_HOLDOUT=1 only after review approval.");
  }
  const artifact = await readThresholdArtifact(thresholdArtifactPath, modelId, profileId);
  if (artifact.version !== 1 || artifact.holdoutLabelsRead !== false) {
    throw new Error("Holdout requires a version 1 threshold artifact frozen before holdout labels were read.");
  }
  const [manifest, calibrationQueries] = await Promise.all([
    readPhase24Json("dataset-manifest.json"),
    readPhase24Json("calibration-queries.json"),
  ]);
  if (
    typeof artifact.datasetFingerprint !== "string" ||
    artifact.datasetFingerprint !== datasetFingerprint(manifest, calibrationQueries)
  ) {
    throw new Error("Threshold artifact does not match the frozen calibration dataset fingerprint.");
  }
  const manifestPath = path.join(PHASE24_ROOT, "dataset-manifest.json");
  const manifestHash = (await sha256File(manifestPath)).slice(0, 16);
  const markerPath = path.join(
    PHASE24_CACHE_ROOT,
    "holdout-runs",
    `${modelId}-${profileId}-${manifestHash}.json`,
  );
  const marker = {
    status: "started",
    modelId,
    profileId,
    signature: artifact.signature,
    datasetManifestSha256: await sha256File(manifestPath),
    thresholdArtifactSha256: await sha256File(path.resolve(thresholdArtifactPath)),
    startedAt: new Date().toISOString(),
  };
  try {
    await writeJsonExclusive(markerPath, marker);
  } catch (error) {
    if (error.message.includes("Refusing to overwrite")) {
      throw new Error(`The one-time holdout run already exists: ${markerPath}`);
    }
    throw error;
  }
  return markerPath;
}

export async function completeHoldoutRun(markerPath, outputPath) {
  const marker = JSON.parse(await fs.readFile(markerPath, "utf8"));
  marker.status = "complete";
  marker.completedAt = new Date().toISOString();
  marker.reportPath = path.resolve(outputPath);
  await writeJson(markerPath, marker);
}

export async function failHoldoutRun(markerPath, error) {
  const marker = JSON.parse(await fs.readFile(markerPath, "utf8"));
  if (marker.status === "complete") return;
  marker.status = "failed";
  marker.failedAt = new Date().toISOString();
  marker.failure = error instanceof Error ? error.message : String(error);
  await writeJson(markerPath, marker);
}

export function benchmarkSummary(samples) {
  if (samples.length === 0) return { count: 0, meanMs: 0, p50Ms: 0, p95Ms: 0 };
  const sorted = [...samples].sort((left, right) => left - right);
  const percentileValue = (fraction) =>
    sorted[Math.min(sorted.length - 1, Math.ceil(sorted.length * fraction) - 1)];
  return {
    count: sorted.length,
    meanMs: sorted.reduce((sum, value) => sum + value, 0) / sorted.length,
    p50Ms: percentileValue(0.5),
    p95Ms: percentileValue(0.95),
  };
}
