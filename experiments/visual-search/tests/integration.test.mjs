import assert from "node:assert/strict";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";
import sharp from "sharp";

let temporaryDirectory;
let photographDirectory;
let engine;

const categories = [
  { name: "red-circles", base: [28, 8, 8], accent: [225, 35, 35], shape: "circle" },
  { name: "blue-squares", base: [8, 18, 35], accent: [35, 105, 235], shape: "square" },
  { name: "green-triangles", base: [8, 28, 16], accent: [35, 205, 85], shape: "triangle" },
  { name: "yellow-stripes", base: [35, 30, 8], accent: [240, 205, 30], shape: "stripes" },
  { name: "purple-diamonds", base: [25, 10, 35], accent: [160, 65, 225], shape: "diamond" },
  { name: "orange-stars", base: [35, 20, 8], accent: [245, 125, 30], shape: "star" },
];

function insideShape(shape, x, y, variant) {
  const offset = (variant - 2.5) * 1.5;
  const dx = x - 96 + offset;
  const dy = y - 96 - offset;
  if (shape === "circle") return dx * dx + dy * dy < 52 * 52;
  if (shape === "square") return Math.abs(dx) < 50 && Math.abs(dy) < 50;
  if (shape === "triangle") return dy < 48 && dy > -52 && Math.abs(dx) < (dy + 52) * 0.75;
  if (shape === "stripes") return Math.abs((x + y + variant * 13) % 34) < 14;
  if (shape === "diamond") return Math.abs(dx) + Math.abs(dy) < 72;
  if (shape === "star") {
    const angle = Math.atan2(dy, dx);
    const radius = Math.sqrt(dx * dx + dy * dy);
    const edge = 42 + 18 * Math.cos(angle * 5);
    return radius < edge;
  }
  return false;
}

async function createPattern(category, variant) {
  const width = 192;
  const height = 192;
  const pixels = Buffer.alloc(width * height * 3);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const accent = insideShape(category.shape, x, y, variant);
      const noise = ((x * 13 + y * 7 + variant * 11) % 9) - 4;
      const color = accent ? category.accent : category.base;
      const index = (y * width + x) * 3;
      pixels[index] = color[0] + noise;
      pixels[index + 1] = color[1] + noise;
      pixels[index + 2] = color[2] + noise;
    }
  }

  return sharp(pixels, { raw: { width, height, channels: 3 } })
    .jpeg({ quality: 92 })
    .toBuffer();
}

before(async () => {
  temporaryDirectory = await fs.mkdtemp(path.join(os.tmpdir(), "bnjcc-visual-search-test-"));
  photographDirectory = path.join(temporaryDirectory, "photos");
  await fs.mkdir(photographDirectory);

  for (const category of categories) {
    for (let variant = 0; variant < 6; variant += 1) {
      const image = await createPattern(category, variant);
      await fs.writeFile(
        path.join(photographDirectory, `${category.name}-${variant}.jpg`),
        image,
      );
    }
  }

  process.env.VISUAL_SEARCH_DATA_DIR = path.join(temporaryDirectory, "data");
  engine = await import("../dist/engine.js");
}, { timeout: 300_000 });

after(async () => {
  await fs.rm(temporaryDirectory, { recursive: true, force: true });
});

test("indexes 36 photographs, reuses cache, and ranks region queries", { timeout: 300_000 }, async () => {
  const firstIndex = await engine.indexDirectory(photographDirectory);
  assert.equal(firstIndex.totalFiles, 36);
  assert.equal(firstIndex.indexedCount, 36);
  assert.equal(firstIndex.inferredCount, 36);
  assert.equal(firstIndex.failedCount, 0);
  assert.ok(firstIndex.durationMs > 0);

  const secondIndex = await engine.indexDirectory(photographDirectory);
  assert.equal(secondIndex.indexedCount, 36);
  assert.equal(secondIndex.cacheHits, 36);
  assert.equal(secondIndex.inferredCount, 0);

  const status = await engine.getStatus();
  assert.equal(status.photoCount, 36);
  assert.ok(status.metrics.modelLoadMs > 0);
  assert.equal(status.metrics.modelCacheWarm, true);
  assert.equal(status.metrics.inference.count, 36);
  assert.ok(status.metrics.memory.peakSampled.rssBytes > 0);

  const recalls = [];
  for (const category of categories) {
    const source = status.photos.find((photo) =>
      photo.relativePath.startsWith(`${category.name}-`),
    );
    assert.ok(source);
    const input = await engine.getPhotoInput(source.id);
    const search = await engine.searchPhotographs(
      input,
      { x: 0.25, y: 0.25, width: 0.5, height: 0.5 },
      source.id,
      0,
    );

    assert.equal(search.results.length, 10);
    assert.equal(search.results.some((result) => result.photo.id === source.id), false);
    for (let index = 1; index < search.results.length; index += 1) {
      assert.ok(search.results[index - 1].score >= search.results[index].score);
      assert.ok(Number.isFinite(search.results[index].score));
    }

    const sameCategory = search.results.filter((result) =>
      result.photo.relativePath.startsWith(`${category.name}-`),
    ).length;
    recalls.push(sameCategory / 5);
  }

  const meanRecall = recalls.reduce((sum, value) => sum + value, 0) / recalls.length;
  const emptySource = status.photos[0];
  const emptyInput = await engine.getPhotoInput(emptySource.id);
  const emptySearch = await engine.searchPhotographs(emptyInput, null, emptySource.id, 1);
  assert.equal(emptySearch.results.length, 0);
  assert.equal(emptySearch.minSimilarity, 1);
  assert.equal(emptySearch.maxResults, 10);

  const finalStatus = await engine.getStatus();
  console.log(
    `Synthetic region-to-full-image Recall@10: ${(meanRecall * 100).toFixed(1)}% ` +
      `(mechanics check, not real-photo accuracy)`,
  );
  console.log(
    JSON.stringify(
      {
        modelLoadMs: Math.round(status.metrics.modelLoadMs),
        indexingMs: Math.round(firstIndex.durationMs),
        inferenceP50Ms: Math.round(status.metrics.inference.p50Ms),
        inferenceP95Ms: Math.round(status.metrics.inference.p95Ms),
        searchP50Ms: Math.round(finalStatus.metrics.search.latency.p50Ms),
        peakRssMiB: Math.round(finalStatus.metrics.memory.peakSampled.rssBytes / 1024 / 1024),
        modelCacheMiB: Math.round(finalStatus.metrics.modelArtifactBytes / 1024 / 1024),
      },
      null,
      2,
    ),
  );
  assert.ok(meanRecall >= 0.5, `Expected synthetic Recall@10 >= 50%, received ${meanRecall}.`);

  assert.equal(finalStatus.metrics.search.count, categories.length + 1);
  assert.ok(finalStatus.metrics.search.lastLatencyMs > 0);
});

test("model switching keeps manifests and thresholds independent", async () => {
  const switched = await engine.setActiveModel("dinov2");
  assert.equal(switched.activeModelId, "dinov2");
  assert.equal(switched.embeddingDimensions, 384);
  assert.equal(switched.minSimilarity, 0.4);

  const dinov2Status = await engine.getStatus();
  assert.equal(dinov2Status.activeModelId, "dinov2");
  assert.equal(dinov2Status.photoCount, 0);
  assert.equal(dinov2Status.metrics.modelLoadMs, null);
  assert.equal(dinov2Status.models.find((model) => model.id === "clip").photoCount, 36);

  await assert.rejects(engine.setActiveModel("invalid"), /Unknown visual search model/);
  await engine.setActiveModel("clip");
  const clipStatus = await engine.getStatus();
  assert.equal(clipStatus.photoCount, 36);
  assert.equal(clipStatus.minSimilarity, 1);
});

test("preprocessing diagnostics use the wrapped image processor for both models", { timeout: 300_000 }, async () => {
  const input = await fs.readFile(path.join(photographDirectory, "red-circles-0.jpg"));
  for (const modelId of ["clip", "dinov2"]) {
    await engine.setActiveModel(modelId);
    const inspection = await engine.inspectPreprocessing(
      input,
      { x: 0.25, y: 0.25, width: 0.5, height: 0.5 },
      modelId,
      "baseline",
    );
    assert.deepEqual(inspection.processor.tensorDims, [1, 3, 224, 224]);
    assert.equal(inspection.processor.tensorType, "float32");
    assert.ok(Number.isFinite(inspection.processor.tensorMin));
    assert.ok(Number.isFinite(inspection.processor.tensorMax));
    assert.ok(inspection.processor.tensorMax > inspection.processor.tensorMin);
    if (modelId === "dinov2") {
      assert.deepEqual(inspection.processor.cropSize, { height: 224, width: 224 });
      assert.equal(inspection.processor.doCenterCrop, true);
    }
  }
});
