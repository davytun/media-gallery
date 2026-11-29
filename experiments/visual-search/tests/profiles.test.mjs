import assert from "node:assert/strict";
import test from "node:test";
import {
  assertProfileAvailable,
  getAvailableProfiles,
  getEffectiveProfile,
  PROCESSING_PROFILES,
} from "../dist/profiles.js";
import { getModelDefinition } from "../dist/models.js";

test("baseline profile preserves exact model signatures and cache paths", () => {
  for (const modelId of ["clip", "dinov2"]) {
    const model = getModelDefinition(modelId);
    const effective = getEffectiveProfile(modelId, "baseline");
    assert.equal(effective.signature, model.signature);
    assert.equal(effective.signatureDirectory, model.signatureDirectory);
    assert.equal(effective.dataRoot, model.dataRoot);
    assert.equal(effective.embeddingCacheRoot, model.embeddingCacheRoot);
    assert.equal(effective.manifestPath, model.manifestPath);
    assert.equal(effective.metricsPath, model.metricsPath);
  }
});

test("experimental profiles have isolated manifests and embedding caches", () => {
  for (const modelId of ["clip", "dinov2"]) {
    const baseline = getEffectiveProfile(modelId, "baseline");
    const multiview = getEffectiveProfile(modelId, "multiview");
    assert.notEqual(multiview.signature, baseline.signature);
    assert.notEqual(multiview.dataRoot, baseline.dataRoot);
    assert.notEqual(multiview.embeddingCacheRoot, baseline.embeddingCacheRoot);
    assert.notEqual(multiview.manifestPath, baseline.manifestPath);
    assert.equal(multiview.modelCacheRoot, baseline.modelCacheRoot);
    assert.equal(multiview.profile.corpusViewCount, 10);
    assert.equal(multiview.profile.regionQueryViewCount, 2);
  }
});

test("native DINO resolution stays gated and unavailable profiles are rejected", () => {
  assert.equal(PROCESSING_PROFILES["dinov2-native-518"].availability, "gated");
  assert.throws(() => assertProfileAvailable("dinov2", "dinov2-native-518"), /feasibility report/);
  assert.throws(() => assertProfileAvailable("clip", "dinov2-native-518"), /not available/);
  assert.deepEqual(
    getAvailableProfiles("clip").map((profile) => profile.id),
    ["baseline", "multiview"],
  );
});
