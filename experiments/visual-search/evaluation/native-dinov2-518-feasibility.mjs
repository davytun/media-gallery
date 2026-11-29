import { promises as fs } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
import { memorySnapshot, observeMemory } from "../dist/metrics.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const phase24CacheRoot = path.join(root, ".cache", "phase-2.4");
process.env.VISUAL_SEARCH_DATA_DIR ??= path.join(
  phase24CacheRoot,
  "native-feasibility",
  `run-${process.pid}`,
);
const { PHASE24_CACHE_ROOT, writeJson } = await import("./phase-2.4/lib.mjs");
const outputPath = path.resolve(
  process.env.VISUAL_SEARCH_NATIVE_FEASIBILITY_REPORT ??
    path.join(PHASE24_CACHE_ROOT, "native-feasibility.json"),
);
const { MODELS } = await import("../dist/models.js");
const { pipeline, RawImage, Tensor } = await import("@huggingface/transformers");
const definition = MODELS.dinov2;
const inventoryBefore = await artifactInventory(definition.modelCacheRoot);
const report = {
  generatedAt: new Date().toISOString(),
  runtime: { node: process.version, platform: process.platform, arch: process.arch },
  model: {
    id: definition.id,
    hubId: definition.hubId,
    revision: definition.revision,
    dtype: definition.dtype,
    pooling: definition.pooling,
    embeddingDimensions: definition.embeddingDimensions,
  },
  isolatedProcess: true,
  localFilesOnly: true,
  modelCacheRoot: definition.modelCacheRoot,
  artifactsBefore: inventoryBefore,
  status: "failed",
  accepted: false,
  fallback: "multiview",
  profileRemainsGated: true,
  memory: { baseline: memorySnapshot() },
};

let extractor = null;
const peakMemory = memorySnapshot();
const memorySampler = setInterval(() => observeMemory(peakMemory), 25);
try {
  if (!inventoryBefore.files.some((file) => file.name.endsWith(".onnx"))) {
    throw new Error("No local ONNX artifacts were found; preload the pinned q8 model before feasibility testing.");
  }
  if (!inventoryBefore.files.some((file) => /quantized|q8/i.test(file.name) && file.name.endsWith(".onnx"))) {
    throw new Error("No local quantized/q8 ONNX artifact was found.");
  }

  const loadStartedAt = performance.now();
  extractor = await pipeline("image-feature-extraction", definition.hubId, {
    dtype: definition.dtype,
    device: "cpu",
    revision: definition.revision,
    cache_dir: definition.modelCacheRoot,
    local_files_only: true,
  });
  report.modelLoadMs = performance.now() - loadStartedAt;
  report.artifactsAfter = await artifactInventory(definition.modelCacheRoot);
  const processorWrapper = extractor.processor;
  const processor = processorWrapper.image_processor ?? processorWrapper;
  report.processor = {
    wrapperType: processorWrapper.constructor?.name ?? null,
    imageProcessorType: processor.constructor?.name ?? null,
    size: processor.size,
    cropSize: processor.crop_size,
    doCenterCrop: processor.do_center_crop,
    imageMean: processor.image_mean,
    imageStd: processor.image_std,
    rescaleFactor: processor.rescale_factor,
    doFlipChannelOrder: processor.do_flip_channel_order,
  };

  const input = await syntheticImage(518);
  const raw = await RawImage.read(new Blob([new Uint8Array(input)]));
  const baselinePrepared = await processor(raw);
  const baselinePixels = baselinePrepared.pixel_values;
  const baselineStartedAt = performance.now();
  const baselineOutput = await extractor.model({ pixel_values: baselinePixels });
  const baselineInferenceMs = performance.now() - baselineStartedAt;
  const baselineBefore = extractCls(baselineOutput, definition.embeddingDimensions);
  report.baseline = {
    tensorDims: baselinePixels.dims,
    tensorType: baselinePixels.type,
    clsDims: [1, definition.embeddingDimensions],
    finite: baselineBefore.every(Number.isFinite),
    normalizedNorm: vectorNorm(baselineBefore),
    inferenceMs: baselineInferenceMs,
  };

  const nativePixels = directPixelValues(raw, extractor.processor, 518);
  const nativeStartedAt = performance.now();
  const nativeOutput = await extractor.model({ pixel_values: nativePixels });
  const nativeInferenceMs = performance.now() - nativeStartedAt;
  const nativeEmbedding = extractCls(nativeOutput, definition.embeddingDimensions);
  report.native = {
    method: "direct pixel_values using the existing processor normalization",
    tensorDims: nativePixels.dims,
    tensorType: nativePixels.type,
    outputDims: (nativeOutput.last_hidden_state ?? nativeOutput).dims,
    clsDims: [1, definition.embeddingDimensions],
    finite: nativeEmbedding.every(Number.isFinite),
    normalizedNorm: vectorNorm(nativeEmbedding),
    inferenceMs: nativeInferenceMs,
  };

  const baselineAfterPrepared = await processor(raw);
  const baselineAfterOutput = await extractor.model({ pixel_values: baselineAfterPrepared.pixel_values });
  const baselineAfter = extractCls(baselineAfterOutput, definition.embeddingDimensions);
  const baselineMaxDifference = Math.max(
    ...baselineBefore.map((value, index) => Math.abs(value - baselineAfter[index])),
  );
  report.baselineReproduction = {
    tensorDims: baselineAfterPrepared.pixel_values.dims,
    maxAbsoluteDifference: baselineMaxDifference,
    cosine: dot(baselineBefore, baselineAfter) / (vectorNorm(baselineBefore) * vectorNorm(baselineAfter)),
  };

  report.checks = {
    pinnedWeightsAndDtypeUnchanged:
      definition.revision === "c2bb04a51fab207c420665f1946016107bffc701" &&
      definition.dtype === "q8",
    intendedTensor:
      nativePixels.dims.length === 4 &&
      nativePixels.dims[0] === 1 &&
      nativePixels.dims[1] === 3 &&
      nativePixels.dims[2] === 518 &&
      nativePixels.dims[3] === 518,
    onnxAcceptedInput: report.native.outputDims?.[0] === 1,
    finiteNormalizedCls:
      report.native.finite &&
      Math.abs(report.native.normalizedNorm - 1) < 1e-5 &&
      report.native.clsDims[1] === 384,
    baseline224Reproduced:
      baselineAfterPrepared.pixel_values.dims[2] === 224 &&
      baselineAfterPrepared.pixel_values.dims[3] === 224 &&
      baselineMaxDifference <= 1e-6,
  };
  report.accepted = Object.values(report.checks).every(Boolean);
  report.status = report.accepted ? "passed-awaiting-review" : "failed";
  report.failureReasons = Object.entries(report.checks)
    .filter(([, passed]) => !passed)
    .map(([check]) => check);
} catch (error) {
  report.status = "failed";
  report.accepted = false;
  report.failureReasons = [error instanceof Error ? error.message : String(error)];
} finally {
  clearInterval(memorySampler);
  observeMemory(peakMemory);
  if (extractor) await extractor.dispose();
  report.memory.final = memorySnapshot();
  report.memory.peakSampled = peakMemory;
  await writeJson(outputPath, report);
}

console.log(`Native DINOv2 518 feasibility: ${report.status}`);
console.log(`Report: ${outputPath}`);
console.log("The native profile remains gated pending review; the approved fallback is Multiview 224.");

async function syntheticImage(size) {
  const pixels = Buffer.alloc(size * size * 3);
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const index = (y * size + x) * 3;
      const checker = (Math.floor(x / 29) + Math.floor(y / 29)) % 2;
      pixels[index] = checker ? 225 : 35;
      pixels[index + 1] = (x * 3 + y) % 256;
      pixels[index + 2] = checker ? 45 : 190;
    }
  }
  return sharp(pixels, { raw: { width: size, height: size, channels: 3 } }).png().toBuffer();
}

function directPixelValues(raw, processor, size) {
  const channels = raw.channels ?? 3;
  if (channels < 3) throw new Error(`Expected RGB input, received ${channels} channels.`);
  const mean = processor.image_mean ?? [0.485, 0.456, 0.406];
  const std = processor.image_std ?? [0.229, 0.224, 0.225];
  const rescale = processor.rescale_factor ?? 1 / 255;
  const flip = processor.do_flip_channel_order === true;
  const values = new Float32Array(size * size * 3);
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const sourceIndex = (y * size + x) * channels;
      for (let channel = 0; channel < 3; channel += 1) {
        const sourceChannel = flip ? 2 - channel : channel;
        const value = raw.data[sourceIndex + sourceChannel] * rescale;
        values[(channel * size + y) * size + x] = (value - mean[channel]) / std[channel];
      }
    }
  }
  return new Tensor("float32", values, [1, 3, size, size]);
}

function extractCls(output, dimensions) {
  const tensor = output.last_hidden_state ?? output;
  if (tensor.dims.length !== 3 || tensor.dims[0] !== 1 || tensor.dims[2] !== dimensions) {
    throw new Error(`Unexpected DINOv2 output shape: ${tensor.dims.join("×")}`);
  }
  const values = Array.from(tensor.data.slice(0, dimensions));
  if (!values.every(Number.isFinite)) throw new Error("DINOv2 CLS contains non-finite values.");
  const norm = vectorNorm(values);
  if (norm === 0) throw new Error("DINOv2 CLS is a zero vector.");
  return values.map((value) => value / norm);
}

function vectorNorm(values) {
  return Math.sqrt(values.reduce((sum, value) => sum + value * value, 0));
}

function dot(left, right) {
  return left.reduce((sum, value, index) => sum + value * right[index], 0);
}

async function artifactInventory(directory) {
  const files = [];
  async function walk(current) {
    let entries;
    try {
      entries = await fs.readdir(current, { withFileTypes: true });
    } catch {
      return;
    }
    entries.sort((left, right) => left.name.localeCompare(right.name));
    for (const entry of entries) {
      if (entry.isSymbolicLink()) continue;
      const absolute = path.join(current, entry.name);
      if (entry.isDirectory()) await walk(absolute);
      else if (entry.isFile()) {
        files.push({
          name: path.relative(directory, absolute).replaceAll("\\", "/"),
          bytes: (await fs.stat(absolute)).size,
        });
      }
    }
  }
  await walk(directory);
  return { files, totalBytes: files.reduce((sum, file) => sum + file.bytes, 0) };
}
