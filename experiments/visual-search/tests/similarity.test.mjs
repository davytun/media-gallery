import assert from "node:assert/strict";
import test from "node:test";
import {
  cosineSimilarity,
  l2Normalize,
  rankMultiviewPhotos,
  rankPhotos,
  rankPhotosUncapped,
} from "../dist/similarity.js";

function unitVector(index) {
  const values = Array(512).fill(0);
  values[index] = 1;
  return values;
}

function photo(id, embedding, relativePath = `${id}.jpg`) {
  return {
    id,
    relativePath,
    width: 100,
    height: 100,
    embedding,
    createdAt: new Date(0).toISOString(),
  };
}

test("cosine similarity handles identical, opposite, and orthogonal vectors", () => {
  assert.equal(cosineSimilarity(unitVector(0), unitVector(0)), 1);
  assert.equal(cosineSimilarity(unitVector(0), unitVector(1)), 0);
  assert.ok(Math.abs(cosineSimilarity(unitVector(0), unitVector(0).map((v) => -v)) + 1) < 1e-12);
});

test("embeddings are L2 normalized", () => {
  const normalized = l2Normalize(Array(512).fill(2), 512);
  assert.equal(normalized.length, 512);
  assert.ok(Math.abs(cosineSimilarity(normalized, normalized) - 1) < 1e-12);
});

test("ranking excludes the source and returns ten sorted matches", () => {
  const photos = Array.from({ length: 14 }, (_, index) =>
    photo(`photo-${index}`, unitVector(index)),
  );
  const results = rankPhotos(unitVector(0), photos, "photo-0", 0);

  assert.equal(results.length, 10);
  assert.equal(results.some((result) => result.photo.id === "photo-0"), false);
  assert.equal(results[0].photo.id, "photo-1");
  for (let index = 1; index < results.length; index += 1) {
    assert.ok(results[index - 1].score >= results[index].score);
  }
});

test("minimum similarity returns fewer results or an empty result", () => {
  const photos = [photo("same", unitVector(0)), photo("different", unitVector(1))];

  const filtered = rankPhotos(unitVector(0), photos, null, 0.5);
  assert.equal(filtered.length, 1);
  assert.equal(filtered[0].photo.id, "same");
  assert.equal(filtered[0].score, 1);

  const empty = rankPhotos(unitVector(0), [photos[1]], null, 0.1);
  assert.deepEqual(empty, []);
  assert.throws(() => rankPhotos(unitVector(0), photos, null, 1.1), /between 0 and 1/);
});

test("ranking does not return duplicate content IDs", () => {
  const photos = [
    photo("duplicate", unitVector(0), "first.jpg"),
    photo("duplicate", unitVector(0), "copy.jpg"),
    photo("other", unitVector(0), "other.jpg"),
  ];

  const results = rankPhotos(unitVector(0), photos, null, 0);
  assert.equal(results.length, 2);
  assert.equal(results.filter((result) => result.photo.id === "duplicate").length, 1);
});

test("multiview ranking uses maximum raw cosine and deduplicates photographs", () => {
  const photos = [
    {
      ...photo("crop-match", unitVector(1)),
      viewEmbeddings: [unitVector(0), unitVector(1)],
    },
    {
      ...photo("global-match", unitVector(0)),
      viewEmbeddings: [unitVector(0), unitVector(2)],
    },
    {
      ...photo("no-match", unitVector(3)),
      viewEmbeddings: [unitVector(3), unitVector(4)],
    },
  ];
  const results = rankMultiviewPhotos([unitVector(0), unitVector(1)], photos, null, 0.5);
  assert.deepEqual(results.map((result) => result.photo.id), ["crop-match", "global-match"]);
  assert.equal(results[0].score, 1);
  assert.equal(results[1].score, 1);
});

test("uncapped diagnostics retain negative raw cosine scores", () => {
  const photos = [photo("opposite", unitVector(0).map((value) => -value))];
  const results = rankPhotosUncapped(unitVector(0), photos, null, Number.NEGATIVE_INFINITY);
  assert.equal(results.length, 1);
  assert.equal(results[0].score, -1);
});
