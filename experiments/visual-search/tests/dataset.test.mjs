import assert from "node:assert/strict";
import test from "node:test";
import {
  DATASET_CATEGORIES,
  DATASET_SPLITS,
  validatePhase24Dataset,
} from "../dist/dataset.js";

function fixture() {
  const groups = [];
  const calibration = [];
  const holdout = [];
  let fileIndex = 0;
  for (const split of DATASET_SPLITS) {
    for (const category of DATASET_CATEGORIES) {
      const count = split === "calibration" ? 8 : 4;
      for (let groupIndex = 0; groupIndex < count; groupIndex += 1) {
        const id = `${split}-${category}-${groupIndex}`;
        const files = [{ path: `${id}/source.jpg`, sha256: hash(fileIndex++), role: "source" }];
        for (let candidateIndex = 0; candidateIndex < 12; candidateIndex += 1) {
          files.push({
            path: `${id}/candidate-${candidateIndex}.jpg`,
            sha256: hash(fileIndex++),
            role: "candidate",
          });
        }
        groups.push({
          id,
          split,
          category,
          sourceSceneId: `scene-${id}`,
          duplicateClusterId: `cluster-${id}`,
          files,
        });
        const target = split === "calibration" ? calibration : holdout;
        for (const mode of ["full", "region"]) {
          target.push({
            id: `${id}-${mode}`,
            groupId: id,
            category,
            mode,
            source: files[0].path,
            region: mode === "region" ? { x: 0.25, y: 0.25, width: 0.5, height: 0.5 } : null,
            relevant: files.slice(1, 3).map((file) => file.path),
            irrelevant: files.slice(3, 13).map((file) => file.path),
            thresholdEligible: true,
            reviewed: true,
          });
        }
      }
    }
  }
  return {
    manifest: {
      version: 1,
      status: "frozen",
      frozenAt: "2026-01-01T00:00:00.000Z",
      reducedSupportApproved: false,
      splitDirectories: { calibration: "calibration", holdout: "holdout" },
      groups,
    },
    calibration: {
      version: 1,
      split: "calibration",
      status: "frozen",
      frozenAt: "2026-01-01T00:00:00.000Z",
      queries: calibration,
    },
    holdout: {
      version: 1,
      split: "holdout",
      status: "frozen",
      frozenAt: "2026-01-01T00:00:00.000Z",
      queries: holdout,
    },
  };
}

function hash(value) {
  return value.toString(16).padStart(64, "0");
}

test("complete frozen Phase 2.4 dataset passes contract validation", () => {
  const data = fixture();
  const result = validatePhase24Dataset(data.manifest, data.calibration, data.holdout);
  assert.deepEqual(result.errors, []);
  assert.equal(result.summary.groups.calibration, 32);
  assert.equal(result.summary.groups.holdout, 16);
  assert.equal(result.summary.queries.calibration, 64);
  assert.equal(result.summary.queries.holdout, 32);
});

test("source scenes and exact duplicates cannot cross partitions", () => {
  const data = fixture();
  data.manifest.groups.find((group) => group.split === "holdout").sourceSceneId =
    data.manifest.groups.find((group) => group.split === "calibration").sourceSceneId;
  const sceneResult = validatePhase24Dataset(data.manifest, data.calibration, data.holdout);
  assert.ok(sceneResult.errors.some((error) => error.includes("Source scene") && error.includes("crosses")));

  const duplicate = fixture();
  duplicate.manifest.groups.find((group) => group.split === "holdout").files[1].sha256 =
    duplicate.manifest.groups.find((group) => group.split === "calibration").files[1].sha256;
  const duplicateResult = validatePhase24Dataset(
    duplicate.manifest,
    duplicate.calibration,
    duplicate.holdout,
  );
  assert.ok(duplicateResult.errors.some((error) => error.includes("Exact duplicate crosses partitions")));
});

test("unlabeled candidates, insufficient support, and biometric fields are rejected", () => {
  const data = fixture();
  data.calibration.queries[0].irrelevant.pop();
  data.calibration.queries[1].relevant = [data.calibration.queries[1].source];
  data.calibration.queries[2].faceEmbedding = [0.1];
  const result = validatePhase24Dataset(data.manifest, data.calibration, data.holdout);
  assert.ok(result.errors.some((error) => error.includes("unlabeled")));
  assert.ok(result.errors.some((error) => error.includes("at least two relevant")));
  assert.ok(result.errors.some((error) => error.includes("biometric fields are forbidden")));
});
