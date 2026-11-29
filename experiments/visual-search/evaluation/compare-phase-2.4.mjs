import { promises as fs } from "node:fs";
import path from "node:path";
import { DATASET_CATEGORIES } from "../dist/dataset.js";
import { getEffectiveProfile } from "../dist/profiles.js";
import {
  applyThresholdArtifact,
  bootstrapPairedRecallDifference,
  defaultThresholdArtifact,
  parseModelProfile,
  PHASE24_CACHE_ROOT,
  readThresholdArtifact,
  sha256File,
  summarizeDimensions,
  writeJson,
} from "./phase-2.4/lib.mjs";

const [
  baselineHoldoutPathArgument,
  baselineBenchmarkPathArgument,
  candidateHoldoutPathArgument,
  candidateThresholdPathArgument,
  candidateBenchmarkPathArgument,
  outputArgument,
  phase23ComparisonArgument,
] = process.argv.slice(2);
if (
  !baselineHoldoutPathArgument ||
  !baselineBenchmarkPathArgument ||
  !candidateHoldoutPathArgument ||
  !candidateThresholdPathArgument ||
  !candidateBenchmarkPathArgument
) {
  throw new Error(
    "Usage: node evaluation/compare-phase-2.4.mjs " +
      "<baseline-holdout> <baseline-benchmark> <candidate-holdout> " +
      "<candidate-threshold> <candidate-benchmark> [output] [phase-2.3-comparison]",
  );
}

async function readJson(filePath) {
  return JSON.parse(await fs.readFile(path.resolve(filePath), "utf8"));
}

const baselineHoldoutPath = path.resolve(baselineHoldoutPathArgument);
const baselineBenchmarkPath = path.resolve(baselineBenchmarkPathArgument);
const candidateHoldoutPath = path.resolve(candidateHoldoutPathArgument);
const candidateThresholdPath = path.resolve(candidateThresholdPathArgument);
const candidateBenchmarkPath = path.resolve(candidateBenchmarkPathArgument);
const [baselineHoldout, baselineBenchmark, candidateHoldout, candidateBenchmark] =
  await Promise.all([
    readJson(baselineHoldoutPath),
    readJson(baselineBenchmarkPath),
    readJson(candidateHoldoutPath),
    readJson(candidateBenchmarkPath),
  ]);

function assertHoldoutReport(report, label) {
  if (
    report?.split !== "holdout" ||
    !Array.isArray(report.queries) ||
    report.queries.length === 0 ||
    !report.modelId ||
    !report.profileId
  ) {
    throw new Error(`${label} is not a non-empty holdout report.`);
  }
  parseModelProfile(report.modelId, report.profileId);
}

function assertBenchmarkReport(report, holdout, label) {
  if (
    report?.modelId !== holdout.modelId ||
    report?.profileId !== holdout.profileId ||
    report?.signature !== holdout.signature ||
    report?.methodology?.independentRuns !== 3 ||
    report?.methodology?.warmupSearchesPerRun !== 5 ||
    !report?.aggregate?.search?.overall?.totalMs ||
    !Number.isFinite(report?.aggregate?.peakRssBytes)
  ) {
    throw new Error(`${label} does not match the holdout model/profile and benchmark protocol.`);
  }
}

assertHoldoutReport(baselineHoldout, "Baseline report");
assertHoldoutReport(candidateHoldout, "Candidate report");
if (baselineHoldout.profileId !== "baseline") {
  throw new Error("The Phase 2.3 baseline report must use the baseline profile.");
}
if (candidateHoldout.modelId !== baselineHoldout.modelId) {
  throw new Error("Baseline and candidate reports must use the same model.");
}
if (candidateHoldout.profileId === "baseline") {
  throw new Error("The candidate report must use a non-baseline processing profile.");
}
assertBenchmarkReport(baselineBenchmark, baselineHoldout, "Baseline benchmark");
assertBenchmarkReport(candidateBenchmark, candidateHoldout, "Candidate benchmark");

const baselineEffective = getEffectiveProfile(baselineHoldout.modelId, "baseline");
const candidateEffective = getEffectiveProfile(
  candidateHoldout.modelId,
  candidateHoldout.profileId,
);
if (
  baselineHoldout.signature !== baselineEffective.signature ||
  candidateHoldout.signature !== candidateEffective.signature
) {
  throw new Error("Holdout report signature does not match its model/profile.");
}
const candidateThreshold = await readThresholdArtifact(
  candidateThresholdPath,
  candidateHoldout.modelId,
  candidateHoldout.profileId,
);
const baselineThreshold = defaultThresholdArtifact(baselineHoldout.modelId, "baseline");
const baselineQueries = applyThresholdArtifact(baselineHoldout.queries, baselineThreshold);
const candidateQueries = applyThresholdArtifact(candidateHoldout.queries, candidateThreshold);
const baselineQuality = summarizeDimensions(
  baselineQueries,
  (query) => query.appliedThreshold,
);
const candidateQuality = summarizeDimensions(
  candidateQueries,
  (query) => query.appliedThreshold,
);
const baselineRegionQueries = baselineQueries.filter((query) => query.mode === "region");
const candidateRegionQueries = candidateQueries.filter((query) => query.mode === "region");
const regionBootstrap = bootstrapPairedRecallDifference(
  candidateRegionQueries,
  baselineRegionQueries,
  `phase-2.4-holdout:${candidateHoldout.modelId}:${candidateHoldout.profileId}:region`,
  1000,
);

function difference(candidate, baseline, key) {
  return candidate[key] - baseline[key];
}

function gate(status, detail) {
  return { status, ...detail };
}

const regionRecallDelta = difference(
  candidateQuality.byMode.region,
  baselineQuality.byMode.region,
  "recallAt10",
);
const regionGate = regionRecallDelta >= 0.05
  ? regionBootstrap.fifthPercentile > 0
    ? gate("met", { requiredAbsoluteImprovement: 0.05 })
    : gate("inconclusive", { reason: "Paired cluster-bootstrap interval includes zero." })
  : gate("not-met", { requiredAbsoluteImprovement: 0.05 });
regionGate.observedAbsoluteImprovement = regionRecallDelta;
regionGate.bootstrap = regionBootstrap;

const precisionDelta = difference(
  candidateQuality.overall,
  baselineQuality.overall,
  "precision",
);
const falsePositiveDelta = difference(
  candidateQuality.overall,
  baselineQuality.overall,
  "falsePositivesPerQuery",
);
const precisionGate = gate(precisionDelta >= -0.02 ? "met" : "not-met", {
  maximumDecline: 0.02,
  observedDelta: precisionDelta,
});
const falsePositiveGate = gate(falsePositiveDelta <= 0.1 ? "met" : "not-met", {
  maximumIncrease: 0.1,
  observedDelta: falsePositiveDelta,
});

const baselineObject = baselineQuality.byCategory.object;
const candidateObject = candidateQuality.byCategory.object;
const objectGate = baselineObject && candidateObject
  ? gate(
      candidateObject.recallAt10 > 0 && candidateObject.precision >= 0.4 ? "met" : "not-met",
      {
        baselineRecallAt10: baselineObject.recallAt10,
        candidateRecallAt10: candidateObject.recallAt10,
        candidatePrecision: candidateObject.precision,
        minimumPrecision: 0.4,
      },
    )
  : gate("inconclusive", { reason: "Object category is missing from a holdout report." });

const categoryGates = {};
for (const category of DATASET_CATEGORIES) {
  const baselineCategory = baselineQuality.byCategory[category];
  const candidateCategory = candidateQuality.byCategory[category];
  if (!baselineCategory || !candidateCategory) {
    categoryGates[category] = gate("inconclusive", {
      reason: "Category is missing from a holdout report.",
    });
    continue;
  }
  const recallDelta = difference(candidateCategory, baselineCategory, "recallAt10");
  categoryGates[category] = gate(recallDelta >= -0.05 ? "met" : "not-met", {
    maximumDecline: 0.05,
    observedDelta: recallDelta,
    baselineRecallAt10: baselineCategory.recallAt10,
    candidateRecallAt10: candidateCategory.recallAt10,
  });
}

function latencyGate(scope) {
  const baselineP95 = baselineBenchmark.aggregate.search[scope].totalMs.p95Ms;
  const candidateP95 = candidateBenchmark.aggregate.search[scope].totalMs.p95Ms;
  const ratio = baselineP95 > 0 ? candidateP95 / baselineP95 : null;
  return gate(
    baselineP95 > 0
      ? candidateP95 <= baselineP95 * 2
        ? "met"
        : "not-met"
      : "inconclusive",
    {
      baselineP95Ms: baselineP95,
      candidateP95Ms: candidateP95,
      ratio,
      maximumRatio: 2,
    },
  );
}

const latencyGates = {
  overall: latencyGate("overall"),
  full: latencyGate("full"),
  region: latencyGate("region"),
};
const peakRssDeltaBytes =
  candidateBenchmark.aggregate.peakRssBytes - baselineBenchmark.aggregate.peakRssBytes;
const memoryGate = gate(peakRssDeltaBytes <= 256 * 1024 * 1024 ? "met" : "not-met", {
  baselinePeakRssBytes: baselineBenchmark.aggregate.peakRssBytes,
  candidatePeakRssBytes: candidateBenchmark.aggregate.peakRssBytes,
  observedIncreaseBytes: peakRssDeltaBytes,
  maximumIncreaseBytes: 256 * 1024 * 1024,
});

const requiredGates = [
  regionGate,
  precisionGate,
  falsePositiveGate,
  objectGate,
  ...Object.values(categoryGates),
  ...Object.values(latencyGates),
  memoryGate,
];
const advancementRecommended = requiredGates.every((entry) => entry.status === "met");
const hasInconclusiveGate = requiredGates.some((entry) => entry.status === "inconclusive");

let phase23FixtureComparison = null;
const phase23ComparisonPath = phase23ComparisonArgument
  ? path.resolve(phase23ComparisonArgument)
  : process.env.VISUAL_SEARCH_PHASE23_COMPARISON
    ? path.resolve(process.env.VISUAL_SEARCH_PHASE23_COMPARISON)
    : null;
if (phase23ComparisonPath) {
  const phase23 = await readJson(phase23ComparisonPath);
  phase23FixtureComparison = {
    path: phase23ComparisonPath,
    sha256: await sha256File(phase23ComparisonPath),
    profileId: phase23.profileId ?? "baseline",
    methodology: phase23.methodology ?? null,
    models: phase23.models ?? null,
  };
}

const outputPath = path.resolve(
  outputArgument ??
    path.join(
      PHASE24_CACHE_ROOT,
      "comparisons",
      `${candidateHoldout.modelId}-${candidateHoldout.profileId}.json`,
    ),
);
const comparison = {
  generatedAt: new Date().toISOString(),
  scope: "one-time frozen holdout comparison",
  modelId: candidateHoldout.modelId,
  baseline: {
    profileId: baselineHoldout.profileId,
    signature: baselineHoldout.signature,
    holdoutReportPath: baselineHoldoutPath,
    benchmarkReportPath: baselineBenchmarkPath,
    thresholds: baselineThreshold.modes,
    thresholdSources: baselineThreshold.sources,
    quality: baselineQuality,
    performance: baselineBenchmark.aggregate,
  },
  candidate: {
    profileId: candidateHoldout.profileId,
    signature: candidateHoldout.signature,
    holdoutReportPath: candidateHoldoutPath,
    benchmarkReportPath: candidateBenchmarkPath,
    thresholdArtifactPath: candidateThresholdPath,
    thresholdArtifactSha256: await sha256File(candidateThresholdPath),
    thresholds: candidateThreshold.modes,
    thresholdSources: candidateThreshold.sources,
    categoryThresholds: candidateThreshold.categories ?? null,
    quality: candidateQuality,
    performance: candidateBenchmark.aggregate,
  },
  qualityDelta: {
    overall: Object.fromEntries(
      [
        "precision",
        "recall",
        "f1",
        "macroPrecision",
        "macroRecall",
        "macroF1",
        "recallAt10",
        "uncappedRecall",
        "macroUncappedRecall",
        "top1Accuracy",
        "emptyRate",
        "averageResults",
        "falsePositivesPerQuery",
      ].map((key) => [key, difference(candidateQuality.overall, baselineQuality.overall, key)]),
    ),
    byMode: Object.fromEntries(
      ["full", "region"].map((mode) => [
        mode,
        Object.fromEntries(
          ["precision", "recallAt10", "uncappedRecall", "f1", "falsePositivesPerQuery"].map(
            (key) => [
              key,
              difference(candidateQuality.byMode[mode], baselineQuality.byMode[mode], key),
            ],
          ),
        ),
      ]),
    ),
    byCategory: Object.fromEntries(
      DATASET_CATEGORIES.map((category) => [
        category,
        {
          precision: difference(
            candidateQuality.byCategory[category],
            baselineQuality.byCategory[category],
            "precision",
          ),
          recallAt10: difference(
            candidateQuality.byCategory[category],
            baselineQuality.byCategory[category],
            "recallAt10",
          ),
          f1: difference(
            candidateQuality.byCategory[category],
            baselineQuality.byCategory[category],
            "f1",
          ),
        },
      ]),
    ),
  },
  advancementGates: {
    regionRecallAt10: regionGate,
    overallPrecision: precisionGate,
    falsePositivesPerQuery: falsePositiveGate,
    objectRecallAndPrecision: objectGate,
    categoryRecall: categoryGates,
    searchP95: latencyGates,
    peakRss: memoryGate,
  },
  advancementRecommended,
  conclusion: advancementRecommended
    ? "All predeclared advancement gates were met on the frozen holdout."
    : hasInconclusiveGate
      ? "At least one advancement gate is inconclusive; do not claim improvement."
      : "At least one predeclared advancement gate was not met.",
  phase23FixtureComparison,
  limitations: [
    "Raw cosine values are comparable only within the same model/profile.",
    "Category-specific thresholds are evaluation-only in Phase 2.4.",
    "Any post-holdout adjustment requires new holdout examples.",
    "No result authorizes production integration, biometrics, or person-label storage.",
  ],
};
await writeJson(outputPath, comparison);
console.log(`Comparison: ${outputPath}`);
console.log(
  `Region Recall@10 delta: ${regionRecallDelta >= 0 ? "+" : ""}${regionRecallDelta.toFixed(4)} ` +
    `(bootstrap fifth percentile ${regionBootstrap.fifthPercentile.toFixed(4)})`,
);
console.log(`Advancement recommended: ${advancementRecommended ? "yes" : "no"}`);
console.log(comparison.conclusion);
