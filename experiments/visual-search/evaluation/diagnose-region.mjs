import { promises as fs } from "node:fs";
import path from "node:path";
import sharp from "sharp";
import { DATASET_CATEGORIES } from "../dist/dataset.js";
import {
  expandRegionWithMargin,
  toPixelRegion,
} from "../dist/images.js";
import { getModelDefinition } from "../dist/models.js";
import { getEffectiveProfile } from "../dist/profiles.js";
import {
  loadCalibrationDataset,
  PHASE24_CACHE_ROOT,
  requireDataRoot,
  splitDirectory,
  summarizeDimensions,
  summarizeQuerySet,
  writeJson,
} from "./phase-2.4/lib.mjs";

const reportPaths = process.argv.slice(2);
if (reportPaths.length === 0) {
  throw new Error("Usage: node evaluation/diagnose-region.mjs <calibration-report> [additional-reports...]");
}
const outputPath = path.resolve(
  process.env.VISUAL_SEARCH_DIAGNOSTIC_OUTPUT ??
    path.join(PHASE24_CACHE_ROOT, "diagnostics", "region-diagnosis.json"),
);
const { manifest, calibrationQueries } = await loadCalibrationDataset();
const dataRoot = requireDataRoot();
const corpus = splitDirectory(manifest, dataRoot, "calibration");
const reports = [];
for (const reportPath of reportPaths) {
  const report = JSON.parse(await fs.readFile(path.resolve(reportPath), "utf8"));
  const effective = getEffectiveProfile(report.modelId, report.profileId);
  if (
    report.split !== "calibration" ||
    report.signature !== effective.signature ||
    !Array.isArray(report.queries)
  ) {
    throw new Error(`Not a matching calibration report: ${reportPath}`);
  }
  reports.push({ path: path.resolve(reportPath), report });
}

const geometry = await auditGeometry();
const modelProfiles = [];
const findings = [];

for (const { path: reportPath, report } of reports) {
  const defaultThreshold = getModelDefinition(report.modelId).defaultMinSimilarity;
  const thresholdQueries = report.queries.map((query) => ({
    ...query,
    appliedThreshold: defaultThreshold,
  }));
  const quality = summarizeDimensions(thresholdQueries, (query) => query.appliedThreshold);
  const distributions = {};
  for (const mode of ["full", "region"]) {
    distributions[mode] = {};
    for (const category of DATASET_CATEGORIES) {
      const selected = thresholdQueries.filter(
        (query) => query.mode === mode && query.category === category,
      );
      if (selected.length > 0) {
        distributions[mode][category] = scoreDistribution(selected);
      }
    }
    for (const scale of ["le32", "33-96", "gt96"]) {
      const selected = thresholdQueries.filter(
        (query) => query.mode === mode && query.scale === scale,
      );
      if (selected.length > 0) distributions[mode][scale] = scoreDistribution(selected);
    }
  }

  const regionQueries = thresholdQueries.filter((query) => query.mode === "region");
  const baselineRegion = summarizeQuerySet(regionQueries, defaultThreshold);
  const variantSummaries = {};
  const variantNames = new Set(
    regionQueries.flatMap((query) => query.preprocessingVariants?.map((variant) => variant.name) ?? []),
  );
  for (const name of variantNames) {
    const variantQueries = regionQueries
      .filter((query) => query.preprocessingVariants?.some((variant) => variant.name === name))
      .map((query) => {
        const variant = query.preprocessingVariants.find((entry) => entry.name === name);
        return {
          ...query,
          ranked: variant.ranked,
          diagnosticRanked: variant.diagnosticRanked,
        };
      });
    const summary = summarizeQuerySet(variantQueries, defaultThreshold);
    variantSummaries[name] = {
      ...summary,
      recallDelta: summary.recall - baselineRegion.recall,
      precisionDelta: summary.precision - baselineRegion.precision,
      falsePositivesPerQueryDelta:
        summary.falsePositivesPerQuery - baselineRegion.falsePositivesPerQuery,
    };
  }

  const retention = report.queries
    .map((query) => query.dinoCenterCropRetention?.retainedFraction)
    .filter((value) => Number.isFinite(value));
  const oracle = summarizeOracleRegions(regionQueries);
  const duplicates = auditDuplicates(report.queries, defaultThreshold);
  const hiddenRelevant = baselineRegion.uncappedRelevantFound - baselineRegion.relevantFound;
  const scaleRows = Object.entries(quality.byScale)
    .map(([scale, row]) => ({ scale, ...row }))
    .filter((row) => row.queryCount > 0)
    .sort((left, right) => left.recall - right.recall);
  const worstScale = scaleRows[0] ?? null;
  const bestScale = scaleRows.at(-1) ?? null;
  const regionDistribution = distributions.region;
  const medianGap = medianRelevantGap(regionDistribution);

  modelProfiles.push({
    reportPath,
    modelId: report.modelId,
    profileId: report.profileId,
    signature: report.signature,
    defaultThreshold,
    quality,
    scoreDistributions: distributions,
    preprocessingVariants: variantSummaries,
    dinoCenterCropRetention: distribution(retention),
    oracleRegionRetrieval: oracle,
    duplicateAudit: duplicates,
    truncation: {
      operationalRelevantFound: baselineRegion.relevantFound,
      uncappedRelevantFound: baselineRegion.uncappedRelevantFound,
      hiddenRelevant,
      recallAt10: baselineRegion.recallAt10,
      uncappedRecall: baselineRegion.uncappedRecall,
    },
  });

  if (geometry.invalidOrientations > 0 || geometry.perturbationFailures > 0 || geometry.containmentFailures > 0) {
    findings.push({
      hypothesis: "EXIF/crop geometry errors",
      status: "observed",
      magnitude:
        (geometry.invalidOrientations + geometry.perturbationFailures + geometry.containmentFailures) /
        Math.max(1, geometry.regionQueries),
      detail: geometry,
    });
  }

  const bestVariant = Object.entries(variantSummaries)
    .filter(([, summary]) => summary.queryCount > 0)
    .sort((left, right) => right[1].recallDelta - left[1].recallDelta)[0];
  if (bestVariant && bestVariant[1].recallDelta > 0.005) {
    findings.push({
      hypothesis: "Gray letterboxing and double preprocessing",
      status: "observed",
      magnitude: bestVariant[1].recallDelta,
      detail: { bestVariant: bestVariant[0], ...bestVariant[1] },
    });
  }

  if (retention.length > 0) {
    const lowRetentionRate = retention.filter((value) => value < 0.99).length / retention.length;
    if (lowRetentionRate > 0) {
      findings.push({
        hypothesis: "DINO center crop removes target content",
        status: "observed",
        magnitude: lowRetentionRate,
        detail: { lowRetentionRate, retention: distribution(retention) },
      });
    }
  }

  if (oracle.queryCount >= 4 && oracle.meanRelevantScoreDelta !== null && oracle.meanRelevantScoreDelta > 0.02) {
    findings.push({
      hypothesis: "Query/corpus representation mismatch",
      status: "observed",
      magnitude: oracle.meanRelevantScoreDelta,
      detail: oracle,
    });
  }

  if (worstScale && bestScale && bestScale.recall - worstScale.recall > 0.05) {
    findings.push({
      hypothesis: "Small-object scale",
      status: "observed",
      magnitude: bestScale.recall - worstScale.recall,
      detail: { worstScale, bestScale },
    });
  }

  if (hiddenRelevant > 0) {
    findings.push({
      hypothesis: "Top-10 truncation hides recall",
      status: "observed",
      magnitude: hiddenRelevant / Math.max(1, baselineRegion.relevantTotal),
      detail: { hiddenRelevant, recallAt10: baselineRegion.recallAt10, uncappedRecall: baselineRegion.uncappedRecall },
    });
  }

  if (duplicates.top10SameClusterSlots > 0 || duplicates.top10ExactDuplicateSlots > 0) {
    findings.push({
      hypothesis: "Duplicate handling affects metrics",
      status: "observed",
      magnitude:
        (duplicates.top10SameClusterSlots + duplicates.top10ExactDuplicateSlots) /
        Math.max(1, duplicates.top10Slots),
      detail: duplicates,
    });
  }

  if (medianGap !== null && medianGap <= 0.05) {
    findings.push({
      hypothesis: "Threshold mismatch",
      status: "observed",
      magnitude: Math.max(0, 0.05 - medianGap),
      detail: { medianRelevantMinusIrrelevant: medianGap, defaultThreshold, regionDistribution },
    });
  }
}

findings.sort((left, right) => right.magnitude - left.magnitude);
const diagnosis = {
  generatedAt: new Date().toISOString(),
  scope: "calibration only; holdout labels were not read",
  methodology: {
    geometry: "Orientations 1–8, oriented dimensions, bounded rectangles, 25% context containment, and one-pixel perturbations",
    preprocessing: "Baseline gray, processor-mean, white, and no-padding variants on a bounded calibration sample",
    representations: "Full-to-full, region-to-full, and sampled oracle region-to-region raw cosine",
    scale: "Native short edge ≤32, 33–96, and >96 pixels",
    thresholds: "Explicitly labeled relevant/irrelevant raw-cosine distributions",
    duplicates: "Exact hashes, duplicate clusters, source exclusion, canonical IDs, and top-10 slot consumption",
  },
  geometry,
  modelProfiles,
  findings,
  dominantCauses: findings.slice(0, 3).map((finding) => finding.hypothesis),
  conclusion: findings.length > 0
    ? "Observed hypotheses are ranked by transparent measured magnitude; validate them before selecting a profile."
    : "No hypothesis met the predeclared evidence thresholds in the available calibration reports.",
  limitations: [
    "Oracle region-to-region diagnostics require annotated oracleRegions and are bounded per query.",
    "Raw cosine values are comparable only within the same model/profile.",
    "Reduced dataset support lowers statistical power and must be reported.",
  ],
};
await writeJson(outputPath, diagnosis);
console.log(`Diagnosis: ${outputPath}`);
console.log(`Dominant measured causes: ${diagnosis.dominantCauses.join(", ") || "none"}`);

async function auditGeometry() {
  const orientations = {};
  const regionQueries = calibrationQueries.queries.filter((query) => query.mode === "region");
  let invalidOrientations = 0;
  let containmentFailures = 0;
  let perturbationFailures = 0;
  let contextClamps = 0;
  const failures = [];
  for (const query of regionQueries) {
    const filePath = path.join(corpus, query.source);
    const input = await fs.readFile(filePath);
    const metadata = await sharp(input).metadata();
    const orientation = metadata.orientation ?? 1;
    orientations[orientation] = (orientations[orientation] ?? 0) + 1;
    if (!Number.isInteger(orientation) || orientation < 1 || orientation > 8) {
      invalidOrientations += 1;
      failures.push({ queryId: query.id, issue: "invalid orientation", orientation });
      continue;
    }
    const swapsAxes = orientation >= 5;
    const width = swapsAxes ? metadata.height : metadata.width;
    const height = swapsAxes ? metadata.width : metadata.height;
    if (!width || !height) {
      containmentFailures += 1;
      failures.push({ queryId: query.id, issue: "missing dimensions" });
      continue;
    }
    try {
      const pixel = toPixelRegion(query.region, width, height);
      if (
        pixel.left < 0 ||
        pixel.top < 0 ||
        pixel.left + pixel.width > width ||
        pixel.top + pixel.height > height
      ) {
        containmentFailures += 1;
        failures.push({ queryId: query.id, issue: "target escapes oriented image", pixel });
      }
      const rawContext = {
        x: query.region.x - query.region.width * 0.25,
        y: query.region.y - query.region.height * 0.25,
        width: query.region.width * 1.5,
        height: query.region.height * 1.5,
      };
      const context = expandRegionWithMargin(query.region);
      if (
        context.x !== rawContext.x ||
        context.y !== rawContext.y ||
        context.width !== rawContext.width ||
        context.height !== rawContext.height
      ) {
        contextClamps += 1;
      }
      toPixelRegion(context, width, height);
      const epsilonX = 1 / width;
      const epsilonY = 1 / height;
      const perturbations = [
        { ...query.region, x: clamp(query.region.x - epsilonX, 0, 1 - query.region.width) },
        { ...query.region, x: clamp(query.region.x + epsilonX, 0, 1 - query.region.width) },
        { ...query.region, y: clamp(query.region.y - epsilonY, 0, 1 - query.region.height) },
        { ...query.region, y: clamp(query.region.y + epsilonY, 0, 1 - query.region.height) },
      ];
      for (const perturbation of perturbations) toPixelRegion(perturbation, width, height);
    } catch (error) {
      perturbationFailures += 1;
      failures.push({ queryId: query.id, issue: error instanceof Error ? error.message : String(error) });
    }
  }
  return {
    regionQueries: regionQueries.length,
    orientations,
    invalidOrientations,
    containmentFailures,
    perturbationFailures,
    contextClamps,
    failures,
  };
}

function clamp(value, minimum, maximum) {
  return Math.max(minimum, Math.min(maximum, value));
}

function percentile(values, fraction) {
  if (values.length === 0) return null;
  const sorted = [...values].sort((left, right) => left - right);
  return sorted[Math.min(sorted.length - 1, Math.ceil(sorted.length * fraction) - 1)];
}

function distribution(values) {
  if (values.length === 0) return { count: 0, min: null, p25: null, median: null, p75: null, max: null, mean: null };
  const sorted = [...values].sort((left, right) => left - right);
  return {
    count: sorted.length,
    min: sorted[0],
    p25: percentile(sorted, 0.25),
    median: percentile(sorted, 0.5),
    p75: percentile(sorted, 0.75),
    max: sorted.at(-1),
    mean: sorted.reduce((sum, value) => sum + value, 0) / sorted.length,
  };
}

function scoreDistribution(queries) {
  const relevant = [];
  const irrelevant = [];
  const unlabeled = [];
  for (const query of queries) {
    for (const result of query.diagnosticRanked ?? []) {
      if (result.relevant) relevant.push(result.score);
      else if (result.irrelevant) irrelevant.push(result.score);
      else unlabeled.push(result.score);
    }
  }
  return { relevant: distribution(relevant), irrelevant: distribution(irrelevant), unlabeled: distribution(unlabeled) };
}

function medianRelevantGap(distributions) {
  const relevant = [];
  const irrelevant = [];
  for (const entry of Object.values(distributions)) {
    if (entry.relevant.median !== null) relevant.push(entry.relevant.median);
    if (entry.irrelevant.median !== null) irrelevant.push(entry.irrelevant.median);
  }
  if (relevant.length === 0 || irrelevant.length === 0) return null;
  return percentile(relevant, 0.5) - percentile(irrelevant, 0.5);
}

function summarizeOracleRegions(queries) {
  const withOracle = queries.filter((query) => query.oracleRegionDiagnostic);
  const fullRelevantScores = [];
  const oracleRelevantScores = [];
  let labeledEntries = 0;
  let sampledEntries = 0;
  let topOneRelevant = 0;
  for (const query of withOracle) {
    const diagnostic = query.oracleRegionDiagnostic;
    sampledEntries += diagnostic.sampled;
    labeledEntries += diagnostic.ranked.filter((result) => result.labeled).length;
    if (diagnostic.ranked[0]?.relevant) topOneRelevant += 1;
    fullRelevantScores.push(
      ...(query.diagnosticRanked ?? []).filter((result) => result.relevant).map((result) => result.score),
    );
    oracleRelevantScores.push(
      ...diagnostic.ranked.filter((result) => result.relevant).map((result) => result.score),
    );
  }
  const fullMean = fullRelevantScores.length > 0
    ? fullRelevantScores.reduce((sum, value) => sum + value, 0) / fullRelevantScores.length
    : null;
  const oracleMean = oracleRelevantScores.length > 0
    ? oracleRelevantScores.reduce((sum, value) => sum + value, 0) / oracleRelevantScores.length
    : null;
  return {
    queryCount: withOracle.length,
    regionQueryCount: queries.length,
    sampledEntries,
    labeledEntries,
    top1Relevance: withOracle.length > 0 ? topOneRelevant / withOracle.length : null,
    regionToFullRelevantScores: distribution(fullRelevantScores),
    oracleRegionRelevantScores: distribution(oracleRelevantScores),
    meanRelevantScoreDelta: fullMean !== null && oracleMean !== null ? oracleMean - fullMean : null,
  };
}

function auditDuplicates(queries, threshold) {
  const groupByPath = new Map();
  const hashPaths = new Map();
  for (const group of manifest.groups.filter((entry) => entry.split === "calibration")) {
    for (const file of group.files) {
      groupByPath.set(file.path.replaceAll("\\", "/"), group);
      const paths = hashPaths.get(file.sha256) ?? [];
      paths.push(file.path.replaceAll("\\", "/"));
      hashPaths.set(file.sha256, paths);
    }
  }
  let top10Slots = 0;
  let top10ExactDuplicateSlots = 0;
  let top10SameClusterSlots = 0;
  let sourceResults = 0;
  let duplicateIdResults = 0;
  const perQuery = [];
  for (const query of queries) {
    const matches = (query.ranked ?? [])
      .filter((result) => result.score >= threshold)
      .slice(0, 10);
    const ids = new Set();
    const clusterCounts = new Map();
    let exactSlots = 0;
    for (const result of matches) {
      top10Slots += 1;
      if (ids.has(result.id)) duplicateIdResults += 1;
      ids.add(result.id);
      if (result.path === query.sourcePath) sourceResults += 1;
      const group = groupByPath.get(result.path);
      if (group) {
        const cluster = group.duplicateClusterId;
        clusterCounts.set(cluster, (clusterCounts.get(cluster) ?? 0) + 1);
      }
      const file = group?.files.find((entry) => entry.path.replaceAll("\\", "/") === result.path);
      if (file && (hashPaths.get(file.sha256)?.length ?? 0) > 1) exactSlots += 1;
    }
    const repeatedClusterSlots = [...clusterCounts.values()]
      .filter((count) => count > 1)
      .reduce((sum, count) => sum + count, 0);
    top10ExactDuplicateSlots += exactSlots;
    top10SameClusterSlots += repeatedClusterSlots;
    perQuery.push({
      queryId: query.id,
      slots: matches.length,
      exactDuplicateSlots: exactSlots,
      sameClusterSlots: repeatedClusterSlots,
    });
  }
  return {
    top10Slots,
    top10ExactDuplicateSlots,
    top10SameClusterSlots,
    sourceResults,
    duplicateIdResults,
    perQuery,
  };
}
