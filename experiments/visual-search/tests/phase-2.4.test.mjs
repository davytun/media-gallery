import assert from "node:assert/strict";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { getEffectiveProfile } from "../dist/profiles.js";
import {
  applyThresholdArtifact,
  assertFrozenThresholdArtifact,
  beginHoldoutRun,
  benchmarkSummary,
  bootstrapPairedRecallDifference,
  categoryThreshold,
  summarizeQuerySet,
  writeJsonExclusive,
} from "../evaluation/phase-2.4/lib.mjs";

function rankedResult(score, relevant) {
  return {
    id: `${relevant ? "relevant" : "irrelevant"}-${score}`,
    score,
    relevant,
    irrelevant: !relevant,
    labeled: true,
  };
}

test("operational Recall@10 and uncapped diagnostic recall remain separate", () => {
  const ranked = [
    ...Array.from({ length: 10 }, (_, index) => rankedResult(0.95 - index * 0.01, false)),
    rankedResult(0.8, true),
    rankedResult(0.75, true),
  ];
  const summary = summarizeQuerySet([
    {
      id: "query",
      sourceSceneId: "scene",
      relevantCount: 2,
      ranked,
      diagnosticRanked: ranked,
    },
  ], 0.5);
  assert.equal(summary.recallAt10, 0);
  assert.equal(summary.macroRecall, 0);
  assert.equal(summary.uncappedRecall, 1);
  assert.equal(summary.macroUncappedRecall, 1);
  assert.equal(summary.falsePositivesPerQuery, 10);
});

test("mode and category thresholds are applied with explicit sources", () => {
  const artifact = {
    status: "frozen",
    modelId: "clip",
    profileId: "multiview",
    signature: getEffectiveProfile("clip", "multiview").signature,
    modes: { full: 0.7, region: 0.4 },
    sources: { full: "default", region: "calibrated" },
    categories: { full: {}, region: { object: 0.35 } },
  };
  assertFrozenThresholdArtifact(artifact, "clip", "multiview");
  const applied = applyThresholdArtifact([
    { id: "full", mode: "full", category: "scene" },
    { id: "region", mode: "region", category: "object" },
    { id: "texture", mode: "region", category: "texture" },
  ], artifact);
  assert.deepEqual(
    applied.map((query) => [query.appliedThreshold, query.appliedThresholdSource]),
    [[0.7, "default"], [0.35, "calibrated-category"], [0.4, "calibrated"]],
  );
});

test("threshold artifacts reject invalid category values", () => {
  const artifact = {
    status: "frozen",
    modelId: "clip",
    profileId: "multiview",
    signature: getEffectiveProfile("clip", "multiview").signature,
    modes: { full: 0.7, region: 0.4 },
    sources: { full: "default", region: "calibrated" },
    categories: { full: {}, region: { object: 1.1 } },
  };
  assert.throws(
    () => assertFrozenThresholdArtifact(artifact, "clip", "multiview"),
    /invalid region\/object threshold/,
  );
});

test("paired cluster bootstrap uses the shared relevance denominator", () => {
  const baseline = [
    {
      id: "one",
      sourceSceneId: "scene-one",
      relevantCount: 1,
      appliedThreshold: 0,
      ranked: [rankedResult(0.9, false)],
    },
    {
      id: "two",
      sourceSceneId: "scene-two",
      relevantCount: 1,
      appliedThreshold: 0,
      ranked: [rankedResult(0.9, false)],
    },
  ];
  const candidate = baseline.map((query) => ({
    ...query,
    ranked: [rankedResult(0.9, true)],
  }));
  const bootstrap = bootstrapPairedRecallDifference(candidate, baseline, "test", 1000);
  assert.equal(bootstrap.resamples, 1000);
  assert.equal(bootstrap.mean, 1);
  assert.equal(bootstrap.fifthPercentile, 1);
  assert.equal(bootstrap.probabilityGreaterThanZero, 1);
  assert.throws(
    () => bootstrapPairedRecallDifference(candidate.slice(0, 1), baseline, "test", 10),
    /same unique query IDs/,
  );
});

test("category thresholds shrink toward the parent and respect the clamp", () => {
  assert.ok(Math.abs(categoryThreshold(0.2, 0.4, 8) - 0.35) < 1e-12);
  assert.ok(Math.abs(categoryThreshold(0, 0.4, 1000) - 0.35) < 1e-12);
  assert.ok(Math.abs(categoryThreshold(1, 0.4, 1000) - 0.45) < 1e-12);
});

test("benchmark summaries report measured sample percentiles", () => {
  assert.deepEqual(benchmarkSummary([3, 1, 2]), {
    count: 3,
    meanMs: 2,
    p50Ms: 2,
    p95Ms: 3,
  });
});

test("frozen artifacts cannot be overwritten", async () => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), "bnjcc-phase24-test-"));
  try {
    const outputPath = path.join(directory, "artifact.json");
    await writeJsonExclusive(outputPath, { status: "frozen" });
    await assert.rejects(
      writeJsonExclusive(outputPath, { status: "frozen" }),
      /Refusing to overwrite frozen artifact/,
    );
  } finally {
    await fs.rm(directory, { recursive: true, force: true });
  }
});

test("holdout access is rejected before labels or artifacts are read", async () => {
  const previous = process.env.VISUAL_SEARCH_ALLOW_HOLDOUT;
  delete process.env.VISUAL_SEARCH_ALLOW_HOLDOUT;
  try {
    await assert.rejects(
      beginHoldoutRun("clip", "baseline", path.join(os.tmpdir(), "missing-artifact.json")),
      /Holdout labels are closed/,
    );
  } finally {
    if (previous === undefined) delete process.env.VISUAL_SEARCH_ALLOW_HOLDOUT;
    else process.env.VISUAL_SEARCH_ALLOW_HOLDOUT = previous;
  }
});
