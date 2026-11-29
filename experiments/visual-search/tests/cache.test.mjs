import assert from "node:assert/strict";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";

let temporaryDirectory;
let cache;
let models;

before(async () => {
  temporaryDirectory = await fs.mkdtemp(path.join(os.tmpdir(), "bnjcc-cache-test-"));
  process.env.VISUAL_SEARCH_DATA_DIR = temporaryDirectory;
  models = await import("../dist/models.js");
  cache = await import("../dist/cache.js");
});

after(async () => {
  await fs.rm(temporaryDirectory, { recursive: true, force: true });
});

function cachedEmbedding(modelId, id) {
  const model = models.getModelDefinition(modelId);
  const embedding = Array(model.embeddingDimensions).fill(0);
  embedding[0] = 1;
  return {
    id,
    signature: model.signature,
    width: 100,
    height: 80,
    embedding,
    createdAt: new Date(0).toISOString(),
  };
}

test("embedding caches round-trip independently for each model", async () => {
  const id = "a".repeat(64);
  const clip = cachedEmbedding("clip", id);
  const dinov2 = cachedEmbedding("dinov2", id);

  await cache.writeCachedEmbedding("clip", clip);
  await cache.writeCachedEmbedding("dinov2", dinov2);

  const cachedClip = await cache.readCachedEmbedding("clip", id);
  const cachedDinov2 = await cache.readCachedEmbedding("dinov2", id);
  assert.equal(cachedClip.embedding.length, 512);
  assert.equal(cachedDinov2.embedding.length, 384);
  assert.notEqual(models.MODELS.clip.embeddingCacheRoot, models.MODELS.dinov2.embeddingCacheRoot);
  assert.notEqual(models.MODELS.clip.signature, models.MODELS.dinov2.signature);
});

test("a cache entry cannot be read under another model signature", async () => {
  const id = "b".repeat(64);
  await cache.writeCachedEmbedding("clip", cachedEmbedding("clip", id));
  assert.equal(await cache.readCachedEmbedding("dinov2", id), null);

  await assert.rejects(
    cache.writeCachedEmbedding("dinov2", cachedEmbedding("clip", id)),
    /signature or dimensions/,
  );
});

test("manifests are stored under model-specific paths", async () => {
  for (const modelId of models.MODEL_IDS) {
    const model = models.getModelDefinition(modelId);
    const manifest = {
      version: 1,
      signature: model.signature,
      directory: temporaryDirectory,
      photos: [],
      updatedAt: new Date(0).toISOString(),
    };
    await cache.saveManifest(modelId, manifest);
    assert.deepEqual(await cache.loadManifest(modelId), manifest);
  }
  assert.notEqual(models.MODELS.clip.manifestPath, models.MODELS.dinov2.manifestPath);
});

test("multiview caches cannot read or overwrite baseline caches", async () => {
  const profiles = await import("../dist/profiles.js");
  const id = "c".repeat(64);
  const baseline = cachedEmbedding("clip", id);
  await cache.writeCachedEmbedding("clip", baseline);
  assert.equal(await cache.readCachedEmbedding("clip", id, "multiview"), null);

  const effective = profiles.getEffectiveProfile("clip", "multiview");
  const view = Array(512).fill(0);
  view[1] = 1;
  const multiview = {
    id,
    signature: effective.signature,
    modelId: "clip",
    profileId: "multiview",
    width: 100,
    height: 80,
    embedding: baseline.embedding,
    viewEmbeddings: Array.from({ length: 10 }, () => [...view]),
    createdAt: new Date(0).toISOString(),
  };
  await cache.writeCachedEmbedding("clip", multiview, "multiview");
  assert.equal((await cache.readCachedEmbedding("clip", id, "multiview")).viewEmbeddings.length, 10);
  assert.equal((await cache.readCachedEmbedding("clip", id)).embedding[0], 1);
  assert.notEqual(effective.embeddingCacheRoot, models.MODELS.clip.embeddingCacheRoot);
});

test("experimental manifests are stored only in their profile namespace", async () => {
  const profiles = await import("../dist/profiles.js");
  const effective = profiles.getEffectiveProfile("dinov2", "multiview");
  const embedding = Array(384).fill(0);
  embedding[0] = 1;
  const manifest = {
    version: 1,
    signature: effective.signature,
    modelId: "dinov2",
    profileId: "multiview",
    directory: temporaryDirectory,
    photos: [{
      id: "d".repeat(64),
      relativePath: "photo.jpg",
      width: 100,
      height: 80,
      embedding,
      viewEmbeddings: Array.from({ length: 10 }, () => [...embedding]),
      createdAt: new Date(0).toISOString(),
    }],
    updatedAt: new Date(0).toISOString(),
  };
  await cache.saveManifest("dinov2", manifest, "multiview");
  assert.deepEqual(await cache.loadManifest("dinov2", "multiview"), manifest);
  const baselineManifest = await cache.loadManifest("dinov2", "baseline");
  assert.equal(baselineManifest.photos.length, 0);
});

test("model registry preserves the CLIP signature and validates IDs", () => {
  assert.equal(
    models.MODELS.clip.signature,
    "Xenova/clip-vit-base-patch32:6b7c523703ae26e39be4b03774966f8571c7f523:q8:preprocess-1",
  );
  assert.equal(models.MODELS.dinov2.embeddingDimensions, 384);
  assert.equal(models.MODELS.dinov2.pooling, "cls");
  assert.equal(models.isModelId("clip"), true);
  assert.equal(models.isModelId("dinov2"), true);
  assert.equal(models.isModelId("other"), false);
  assert.throws(() => models.getModelDefinition("other"), /Unknown visual search model/);
});
