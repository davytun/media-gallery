import assert from "node:assert/strict";
import test from "node:test";
import sharp from "sharp";
import {
  measureDinoCenterCropRetention,
  prepareImageBuffer,
  prepareImageViews,
  toPixelRegion,
} from "../dist/images.js";
import { PROCESSING_PROFILES } from "../dist/profiles.js";

test("normalized regions map to bounded pixel rectangles", () => {
  assert.deepEqual(toPixelRegion({ x: 0.25, y: 0.25, width: 0.5, height: 0.5 }, 200, 100), {
    left: 50,
    top: 25,
    width: 100,
    height: 50,
  });
});

test("invalid or tiny regions are rejected", () => {
  assert.throws(() => toPixelRegion({ x: -0.1, y: 0, width: 0.5, height: 0.5 }, 200, 100));
  assert.throws(() => toPixelRegion({ x: 0.99, y: 0.99, width: 0.01, height: 0.01 }, 200, 100));
  assert.throws(() => toPixelRegion({ x: 0, y: 0, width: Number.NaN, height: 0.5 }, 200, 100));
});

test("EXIF orientations 1–8 are applied before region geometry", async () => {
  for (let orientation = 1; orientation <= 8; orientation += 1) {
    const input = await sharp({
      create: { width: 120, height: 80, channels: 3, background: "#335577" },
    })
      .jpeg()
      .withMetadata({ orientation })
      .toBuffer();
    const prepared = await prepareImageBuffer(input);
    const metadata = await sharp(prepared.buffer).metadata();
    const swapsAxes = orientation >= 5;
    assert.equal(prepared.width, swapsAxes ? 80 : 120);
    assert.equal(prepared.height, swapsAxes ? 120 : 80);
    assert.equal(metadata.width, swapsAxes ? 80 : 120);
    assert.equal(metadata.height, swapsAxes ? 120 : 80);
    assert.equal(metadata.orientation, undefined);
  }
});

test("Sharp prepares a square letterboxed region image", async () => {
  const input = await sharp({
    create: {
      width: 120,
      height: 80,
      channels: 3,
      background: { r: 120, g: 40, b: 220 },
    },
  })
    .jpeg()
    .toBuffer();

  const prepared = await prepareImageBuffer(input, {
    x: 0.25,
    y: 0.25,
    width: 0.5,
    height: 0.5,
  });
  const metadata = await sharp(prepared.buffer).metadata();

  assert.equal(prepared.width, 120);
  assert.equal(prepared.height, 80);
  assert.equal(metadata.width, 224);
  assert.equal(metadata.height, 224);
});

test("multiview prepares ten corpus views and two region query views", async () => {
  const input = await sharp({
    create: { width: 120, height: 80, channels: 3, background: "#335577" },
  })
    .jpeg()
    .toBuffer();
  const corpus = await prepareImageViews(input, null, PROCESSING_PROFILES.multiview);
  const region = await prepareImageViews(
    input,
    { x: 0.25, y: 0.25, width: 0.5, height: 0.5 },
    PROCESSING_PROFILES.multiview,
  );
  const baseline = await prepareImageViews(input, null, PROCESSING_PROFILES.baseline);
  assert.equal(corpus.length, 10);
  assert.equal(corpus[0].view, "global");
  assert.equal(new Set(corpus.slice(1).map((view) => view.view)).size, 9);
  assert.deepEqual(region.map((view) => view.view), ["region-tight", "region-context"]);
  assert.equal(baseline.length, 1);
});

test("DINO center-crop retention is one for a centered target and lower for an edge target", () => {
  const centered = measureDinoCenterCropRetention(400, 400, {
    x: 0.4,
    y: 0.4,
    width: 0.2,
    height: 0.2,
  });
  const edge = measureDinoCenterCropRetention(400, 400, {
    x: 0,
    y: 0,
    width: 0.1,
    height: 0.1,
  });
  assert.ok(centered.retainedFraction > 0.99);
  assert.ok(edge.retainedFraction < centered.retainedFraction);
});
