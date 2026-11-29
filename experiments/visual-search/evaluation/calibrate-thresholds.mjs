import path from "node:path";
import { DATASET_CATEGORIES } from "../dist/dataset.js";
import { getModelDefinition } from "../dist/models.js";
import { getEffectiveProfile } from "../dist/profiles.js";
import {
  applyThresholdArtifact,
  calibrationSupport,
  datasetFingerprint,
  loadCalibrationDataset,
  parseModelProfile,
  PHASE24_CACHE_ROOT,
  selectCalibratedThreshold,
  sha256File,
  summarizeQuerySet,
  thresholdSweep,
  uniqueGroups,
  writeJsonExclusive,
} from "./phase-2.4/lib.mjs";

const [modelId, profileId, reportPath] = process.argv.slice(2);
if (!reportPath) {
  throw new Error("Usage: node evaluation/calibrate-thresholds.mjs <model> <profile> <calibration-report>");
}
parseModelProfile(modelId, profileId);
const outputPath = path.resolve(
  process.env.VISUAL_SEARCH_THRESHOLD_OUTPUT ??
    path.join(PHASE24_CACHE_ROOT, "thresholds", `${modelId}-${profileId}.json`),
);
const { manifest, calibrationQueries } = await loadCalibrationDataset();
const report = JSON.parse(await (await import("node:fs/promises")).readFile(path.resolve(reportPath), "utf8"));
const effective = getEffectiveProfile(modelId, profileId);
if (
  report.split !== "calibration" ||
  report.modelId !== modelId ||
  report.profileId !== profileId ||
  report.signature !== effective.signature
) {
  throw new Error("Calibration report does not match the requested model/profile/split.");
}

const support = calibrationSupport(manifest);
const defaultThreshold = getModelDefinition(modelId).defaultMinSimilarity;
const eligibleQueries = report.queries.filter((query) => query.thresholdEligible);
const modes = {};
const sources = {};
const modeCalibration = {};
const categories = { full: {}, region: {} };
const categoryCalibration = { full: {}, region: {} };

for (const mode of ["full", "region"]) {
  const modeQueries = eligibleQueries.filter((query) => query.mode === mode);
  if (modeQueries.length === 0) {
    modes[mode] = defaultThreshold;
    sources[mode] = "default";
    modeCalibration[mode] = {
      status: "insufficient-labeled-support",
      calibrationGroups: 0,
      baseline: null,
      selected: null,
      precisionFloor: null,
      recallFloor: null,
      feasibleThresholds: [],
      evaluated: [],
      sweep: [],
    };
    for (const category of DATASET_CATEGORIES) {
      categoryCalibration[mode][category] = {
        status: "parent-mode-threshold",
        calibrationGroups: 0,
        holdoutGroups: calibrationSupport(manifest, category).holdoutGroups,
        finalThreshold: defaultThreshold,
      };
    }
    continue;
  }
  const baseline = summarizeQuerySet(modeQueries, defaultThreshold);
  const rows = thresholdSweep(modeQueries, defaultThreshold);
  const seedKey = `phase-2.4:${modelId}:${profileId}:${mode}`;
  const selection = selectCalibratedThreshold(rows, baseline, mode, seedKey, modeQueries);
  const hasQuerySupport = uniqueGroups(modeQueries) >= 16;
  const canCalibrate = support.modeSupported && hasQuerySupport;
  const selected = canCalibrate ? selection.selected : null;
  const status = !canCalibrate
    ? "insufficient-support"
    : selected
      ? "calibrated"
      : "no-feasible-threshold";
  modes[mode] = selected?.threshold ?? defaultThreshold;
  sources[mode] = selected ? "calibrated" : "default";
  modeCalibration[mode] = {
    status,
    calibrationGroups: uniqueGroups(modeQueries),
    baseline,
    selected,
    precisionFloor: selection.precisionFloor,
    recallFloor: selection.recallFloor,
    feasibleThresholds: selection.feasible.map((row) => row.threshold),
    evaluated: selection.evaluated,
    sweep: rows,
  };

  for (const category of DATASET_CATEGORIES) {
    const categoryQueries = modeQueries.filter((query) => query.category === category);
    const categoryGroups = uniqueGroups(categoryQueries);
    const categorySupport = calibrationSupport(manifest, category);
    if (categoryQueries.length === 0) {
      categoryCalibration[mode][category] = {
        status: "insufficient-labeled-support",
        calibrationGroups: categoryGroups,
        holdoutGroups: categorySupport.holdoutGroups,
        finalThreshold: modes[mode],
      };
      continue;
    }
    const categoryBaseline = summarizeQuerySet(categoryQueries, modes[mode]);
    const categoryRows = thresholdSweep(categoryQueries, modes[mode]);
    const categorySelection = selectCalibratedThreshold(
      categoryRows,
      categoryBaseline,
      mode,
      `${seedKey}:${category}`,
      categoryQueries,
    );
    const canCalibrateCategory =
      status === "calibrated" &&
      categorySupport.categorySupported &&
      categoryGroups >= 8 &&
      categoryQueries.length > 0;
    const rawSelected = canCalibrateCategory ? categorySelection.selected : null;
    let threshold = modes[mode];
    let rawThreshold = null;
    if (rawSelected) {
      const weight = categoryGroups / (categoryGroups + 8);
      rawThreshold = rawSelected.threshold;
      threshold = Math.round(
        Math.max(
          modes[mode] - 0.05,
          Math.min(
            modes[mode] + 0.05,
            modes[mode] + (rawThreshold - modes[mode]) * weight,
          ),
        ) * 10000,
      ) / 10000;
    }
    if (rawSelected) categories[mode][category] = threshold;
    categoryCalibration[mode][category] = {
      status: rawSelected ? "calibrated-shrunk" : "parent-mode-threshold",
      calibrationGroups: categoryGroups,
      holdoutGroups: categorySupport.holdoutGroups,
      baselineAtParentThreshold: categoryBaseline,
      rawSelected,
      rawThreshold,
      shrinkageWeight: categoryGroups / (categoryGroups + 8),
      finalThreshold: threshold,
      feasibleThresholds: categorySelection.feasible.map((row) => row.threshold),
      evaluated: categorySelection.evaluated,
      sweep: categoryRows,
    };
  }
}

const artifact = {
  status: "frozen",
  version: 1,
  frozenAt: new Date().toISOString(),
  modelId,
  profileId,
  signature: effective.signature,
  datasetFingerprint: datasetFingerprint(manifest, calibrationQueries),
  calibrationReportPath: path.resolve(reportPath),
  calibrationReportSha256: await sha256File(path.resolve(reportPath)),
  holdoutLabelsRead: false,
  support,
  baselineDefault: defaultThreshold,
  modes,
  sources,
  categories,
  modeCalibration,
  categoryCalibration,
  selectionRules: {
    sweep: "0.20–0.95 in 0.05 steps plus the live baseline default",
    precisionFloor: "max(0.40, baseline precision - 0.02)",
    regionRecallFloor: "min(1, baseline region recall + 0.05)",
    fullRecallFloor: "baseline full-image recall",
    emptyRateMaximum: 0.2,
    averageResultsMaximum: 5,
    falsePositiveIncreaseMaximum: 0.1,
    bootstrap: "1,000 fixed-seed resamples clustered by source scene",
    tieBreak: "higher bootstrap fifth-percentile precision, higher threshold, fewer results, higher F1",
    categoryShrinkage: "n / (n + 8), clamped to ±0.05 from the parent mode threshold",
  },
  scoreNote: "Raw cosine values are model/profile-specific and are not confidence or identity scores.",
};

const verification = applyThresholdArtifact(report.queries, artifact);
if (verification.some((query) => !Number.isFinite(query.appliedThreshold))) {
  throw new Error("Calibration produced an invalid per-query threshold.");
}
await writeJsonExclusive(outputPath, artifact);
console.log(`Threshold artifact: ${outputPath}`);
for (const mode of ["full", "region"]) {
  console.log(
    `${modelId}/${profileId} ${mode}: ${modes[mode].toFixed(4)} (${modeCalibration[mode].status})`,
  );
}
