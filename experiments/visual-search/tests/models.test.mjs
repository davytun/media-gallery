import assert from "node:assert/strict";
import test from "node:test";
import { extractEmbedding } from "../dist/engine.js";
import { getModelDefinition } from "../dist/models.js";

function fakeTensor(dims, data) {
  return {
    type: "float32",
    dims,
    data,
    slice(...slices) {
      assert.deepEqual(slices, [null, 0]);
      return {
        type: "float32",
        dims: [dims[0], dims[2]],
        data: data.subarray(0, dims[2]),
      };
    },
  };
}

test("CLIP accepts its projected 512-dimensional output", () => {
  const data = new Float32Array(512).fill(2);
  const output = extractEmbedding(fakeTensor([1, 512], data), getModelDefinition("clip"));
  assert.equal(output.length, 512);
  assert.equal(output[0], 2);
});

test("DINOv2 selects and validates the 384-dimensional CLS token", () => {
  const data = new Float32Array(257 * 384);
  data.fill(3, 0, 384);
  data.fill(9, 384);
  const output = extractEmbedding(fakeTensor([1, 257, 384], data), getModelDefinition("dinov2"));
  assert.equal(output.length, 384);
  assert.equal(output[0], 3);
  assert.equal(output[383], 3);
});

test("embedding adapters reject incompatible shapes", () => {
  const definition = getModelDefinition("dinov2");
  assert.throws(
    () => extractEmbedding(fakeTensor([1, 512], new Float32Array(512)), definition),
    /Unexpected DINOv2 output shape/,
  );
  assert.throws(
    () => extractEmbedding(fakeTensor([1, 257, 384], new Float32Array(257 * 384)), {
      ...definition,
      embeddingDimensions: 512,
    }),
    /Unexpected DINOv2 output shape/,
  );
});
