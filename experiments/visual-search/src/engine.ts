import { promises as fs } from "node:fs";
import path from "node:path";
import {
  env,
  pipeline,
  RawImage,
  type ImageFeatureExtractionPipeline,
  type Tensor,
} from "@huggingface/transformers";
import {
  MAX_FILE_BYTES,
  MAX_SEARCH_RESULTS,
  MAX_SOURCE_FILES,
  SUPPORTED_EXTENSIONS,
} from "./config.js";
import {
  directorySize,
  loadManifest,
  readCachedEmbedding,
  readOrCreatePreview,
  saveManifest,
  saveMetrics,
  sha256,
  writeCachedEmbedding,
} from "./cache.js";
import {
  createPreviewBuffer,
  prepareImageViews,
  type PreparedImageView,
} from "./images.js";
import { memorySnapshot, observeMemory, summarizeSamples } from "./metrics.js";
import {
  DEFAULT_MODEL_ID,
  getModelDefinition,
  MODEL_IDS,
  type ModelDefinition,
  type ModelId,
} from "./models.js";
import {
  assertProfileAvailable,
  DEFAULT_PROFILE_ID,
  getAvailableProfiles,
  getEffectiveProfile,
  profileRuntimeKey,
  queryModeForRegion,
  type ProfileId,
  type QueryMode,
} from "./profiles.js";
import {
  collectViewScoreDiagnostics,
  l2Normalize,
  rankMultiviewPhotos,
  rankMultiviewPhotosUncapped,
  rankPhotos,
  rankPhotosUncapped,
  validateMinSimilarity,
} from "./similarity.js";
import type {
  IndexingMetrics,
  Manifest,
  ModelStatus,
  ModelSwitchResponse,
  PhotoRecord,
  Region,
  RuntimeMetrics,
  SearchOptions,
  SearchResponse,
  StatusResponse,
  ThresholdSource,
  ThresholdState,
} from "./types.js";

env.useFSCache = true;

interface ModelRuntime {
  manifest: Manifest | null;
  metrics: RuntimeMetrics;
  inferenceSamples: number[];
  preprocessingSamples: number[];
  searchLatencySamples: number[];
}

function createRuntime(manifest: Manifest | null): ModelRuntime {
  const baselineMemory = memorySnapshot();
  return {
    manifest,
    inferenceSamples: [],
    preprocessingSamples: [],
    searchLatencySamples: [],
    metrics: {
      modelLoadMs: null,
      modelCacheWarm: null,
      modelArtifactBytes: 0,
      inference: summarizeSamples([]),
      preprocessing: summarizeSamples([]),
      indexing: null,
      search: {
        count: 0,
        lastLatencyMs: 0,
        latency: summarizeSamples([]),
      },
      memory: {
        baseline: baselineMemory,
        afterModelLoad: null,
        afterIndexing: null,
        lastSearch: null,
        peakSampled: { ...baselineMemory },
      },
    },
  };
}

const runtimeKeys = MODEL_IDS.flatMap((modelId) =>
  getAvailableProfiles(modelId).map((profile) => profileRuntimeKey(modelId, profile.id)),
);
const runtimes = new Map<string, ModelRuntime>();
await Promise.all(
  runtimeKeys.map(async (key) => {
    const [modelId, profileId] = key.split(":") as [ModelId, ProfileId];
    runtimes.set(key, createRuntime(await loadManifest(modelId, profileId)));
  }),
);

const thresholdStates = new Map<string, Record<QueryMode, ThresholdState>>();
for (const key of runtimeKeys) {
  const [modelId] = key.split(":") as [ModelId, ProfileId];
  const value = getModelDefinition(modelId).defaultMinSimilarity;
  thresholdStates.set(key, {
    full: { value, source: "default" },
    region: { value, source: "default" },
  });
}

let activeModelId: ModelId = DEFAULT_MODEL_ID;
let activeProfileId: ProfileId = DEFAULT_PROFILE_ID;
let activeQueryMode: QueryMode = "full";
let busy = false;
let loadedRuntimeKey: string | null = null;
let extractorPromise: Promise<ImageFeatureExtractionPipeline> | null = null;

function getRuntime(modelId: ModelId, profileId: ProfileId): ModelRuntime {
  const runtime = runtimes.get(profileRuntimeKey(modelId, profileId));
  if (!runtime) {
    throw new Error(`Unknown visual search model/profile: ${modelId}/${profileId}.`);
  }
  return runtime;
}

function getThresholdState(
  modelId: ModelId,
  profileId: ProfileId,
  mode: QueryMode,
): ThresholdState {
  const state = thresholdStates.get(profileRuntimeKey(modelId, profileId))?.[mode];
  if (!state) throw new Error(`No threshold state for ${modelId}/${profileId}/${mode}.`);
  return state;
}

function assertNotBusy(): void {
  if (busy) {
    throw new Error("Another indexing or search operation is already running.");
  }
}

function assertActiveSelection(modelId: ModelId, profileId: ProfileId): void {
  assertProfileAvailable(modelId, profileId);
  if (modelId !== activeModelId || profileId !== activeProfileId) {
    throw new Error(
      `Requested model/profile ${modelId}/${profileId} does not match active ${activeModelId}/${activeProfileId}.`,
    );
  }
}

async function disposeLoadedModel(): Promise<void> {
  const pending = extractorPromise;
  extractorPromise = null;
  loadedRuntimeKey = null;
  if (pending) {
    const model = await pending;
    await model.dispose();
  }
}

async function getModel(
  modelId: ModelId,
  profileId: ProfileId,
): Promise<ImageFeatureExtractionPipeline> {
  assertProfileAvailable(modelId, profileId);
  const effective = getEffectiveProfile(modelId, profileId);
  const key = profileRuntimeKey(modelId, profileId);
  if (extractorPromise && loadedRuntimeKey === key) return extractorPromise;
  if (extractorPromise) await disposeLoadedModel();

  const runtime = getRuntime(modelId, profileId);
  const startedAt = performance.now();
  const cacheWarm = (await directorySize(effective.modelCacheRoot)) > 0;
  loadedRuntimeKey = key;
  extractorPromise = pipeline("image-feature-extraction", effective.model.hubId, {
    dtype: effective.model.dtype,
    device: "cpu",
    revision: effective.model.revision,
    cache_dir: effective.modelCacheRoot,
  })
    .then(async (model) => {
      runtime.metrics.modelLoadMs = performance.now() - startedAt;
      runtime.metrics.modelCacheWarm = cacheWarm;
      runtime.metrics.memory.afterModelLoad = observeMemory(
        runtime.metrics.memory.peakSampled,
      );
      runtime.metrics.modelArtifactBytes = await directorySize(effective.modelCacheRoot);
      return model;
    })
    .catch((error: unknown) => {
      if (loadedRuntimeKey === key) {
        extractorPromise = null;
        loadedRuntimeKey = null;
      }
      throw error;
    });

  return extractorPromise;
}

export function extractEmbedding(
  output: Tensor,
  definition: ModelDefinition,
): Float32Array {
  if (output.type !== "float32") {
    throw new Error(`Unexpected embedding data type: ${output.type}.`);
  }

  if (definition.pooling === "projected") {
    if (
      output.dims.length !== 2 ||
      output.dims[0] !== 1 ||
      output.dims[1] !== definition.embeddingDimensions
    ) {
      throw new Error(`Unexpected CLIP embedding shape: ${output.dims.join("×")}.`);
    }
    return output.data as Float32Array;
  }

  if (
    output.dims.length !== 3 ||
    output.dims[0] !== 1 ||
    output.dims[2] !== definition.embeddingDimensions
  ) {
    throw new Error(`Unexpected DINOv2 output shape: ${output.dims.join("×")}.`);
  }

  const cls = output.slice(null, 0);
  if (cls.dims.length !== 2 || cls.dims[0] !== 1 || cls.dims[1] !== definition.embeddingDimensions) {
    throw new Error(`Unexpected DINOv2 CLS shape: ${cls.dims.join("×")}.`);
  }
  return cls.data as Float32Array;
}

async function embedPreparedViews(
  modelId: ModelId,
  profileId: ProfileId,
  views: PreparedImageView[],
): Promise<{ embeddings: number[][]; inferenceMs: number; perViewInferenceMs: number[] }> {
  const effective = getEffectiveProfile(modelId, profileId);
  const runtime = getRuntime(modelId, profileId);
  const model = await getModel(modelId, profileId);
  const embeddings: number[][] = [];
  const perViewInferenceMs: number[] = [];

  for (const view of views) {
    const image = new Blob([new Uint8Array(view.buffer)]);
    const startedAt = performance.now();
    const output = await model(image);
    const inferenceMs = performance.now() - startedAt;
    const embedding = l2Normalize(
      extractEmbedding(output, effective.model),
      effective.model.embeddingDimensions,
    );
    embeddings.push(embedding);
    perViewInferenceMs.push(inferenceMs);
    runtime.inferenceSamples.push(inferenceMs);
    observeMemory(runtime.metrics.memory.peakSampled);
  }

  runtime.metrics.inference = summarizeSamples(runtime.inferenceSamples);
  return {
    embeddings,
    inferenceMs: perViewInferenceMs.reduce((sum, value) => sum + value, 0),
    perViewInferenceMs,
  };
}

export async function embedImageViews(
  input: Buffer,
  region: Region | null,
  modelId: ModelId = activeModelId,
  profileId: ProfileId = activeProfileId,
): Promise<{
  embeddings: number[][];
  inferenceMs: number;
  perViewInferenceMs: number[];
  preprocessingMs: number;
  queryViewCount: number;
}> {
  assertActiveSelection(modelId, profileId);
  const effective = getEffectiveProfile(modelId, profileId);
  const runtime = getRuntime(modelId, profileId);
  assertNotBusy();
  busy = true;
  try {
    const preprocessingStartedAt = performance.now();
    const views = await prepareImageViews(input, region, effective.profile);
    const preprocessingMs = performance.now() - preprocessingStartedAt;
    const embedded = await embedPreparedViews(modelId, profileId, views);
    runtime.preprocessingSamples.push(preprocessingMs);
    runtime.metrics.preprocessing = summarizeSamples(runtime.preprocessingSamples);
    runtime.metrics.memory.lastSearch = observeMemory(runtime.metrics.memory.peakSampled);
    await saveMetrics(modelId, runtime.metrics, profileId);
    return {
      ...embedded,
      preprocessingMs,
      queryViewCount: views.length,
    };
  } finally {
    busy = false;
  }
}

function ensureInsideRoot(root: string, candidate: string): void {
  const relative = path.relative(root, candidate);
  if (relative === "" || (!relative.startsWith("..") && !path.isAbsolute(relative))) {
    return;
  }
  throw new Error("Path is outside the selected photograph directory.");
}

async function collectFiles(root: string): Promise<string[]> {
  const files: string[] = [];

  async function walk(directory: string): Promise<void> {
    const entries = await fs.readdir(directory, { withFileTypes: true });
    entries.sort((left, right) => left.name.localeCompare(right.name));

    for (const entry of entries) {
      if (entry.isSymbolicLink()) continue;
      const absolute = path.join(directory, entry.name);
      if (entry.isDirectory()) {
        await walk(absolute);
      } else if (
        entry.isFile() &&
        SUPPORTED_EXTENSIONS.has(path.extname(entry.name).toLowerCase())
      ) {
        files.push(path.relative(root, absolute));
        if (files.length > MAX_SOURCE_FILES) {
          throw new Error(`Directory exceeds the ${MAX_SOURCE_FILES} file safety limit.`);
        }
      }
    }
  }

  await walk(root);
  return files;
}

export async function setActiveModel(
  modelId: ModelId,
  profileId: ProfileId = DEFAULT_PROFILE_ID,
): Promise<ModelSwitchResponse> {
  const effective = getEffectiveProfile(modelId, profileId);
  assertProfileAvailable(modelId, profileId);
  assertNotBusy();
  if (modelId !== activeModelId || profileId !== activeProfileId) {
    await disposeLoadedModel();
    activeModelId = modelId;
    activeProfileId = profileId;
    activeQueryMode = "full";
  }
  const threshold = getThresholdState(modelId, profileId, "full");
  return {
    activeModelId,
    activeModelLabel: effective.model.label,
    activeProfileId,
    activeProfileLabel: effective.profile.label,
    activeProfileSignature: effective.signature,
    embeddingDimensions: effective.model.embeddingDimensions,
    minSimilarity: threshold.value,
    thresholdSource: threshold.source,
    thresholds: {
      full: { ...getThresholdState(modelId, profileId, "full") },
      region: { ...getThresholdState(modelId, profileId, "region") },
    },
  };
}

export async function loadCalibratedThresholds(filePath: string): Promise<void> {
  assertNotBusy();
  const artifact = JSON.parse(await fs.readFile(filePath, "utf8")) as {
    status?: unknown;
    modelId?: unknown;
    profileId?: unknown;
    signature?: unknown;
    modes?: unknown;
    sources?: unknown;
  };
  if (
    artifact.status !== "frozen" ||
    !MODEL_IDS.includes(artifact.modelId as ModelId) ||
    typeof artifact.profileId !== "string" ||
    typeof artifact.signature !== "string" ||
    !artifact.modes ||
    typeof artifact.modes !== "object"
  ) {
    throw new Error("Threshold artifact is not a frozen model/profile calibration.");
  }
  const modelId = artifact.modelId as ModelId;
  const profileId = artifact.profileId as ProfileId;
  const effective = getEffectiveProfile(modelId, profileId);
  assertProfileAvailable(modelId, profileId);
  if (artifact.signature !== effective.signature) {
    throw new Error("Threshold artifact signature does not match the selected profile.");
  }
  const modes = artifact.modes as Record<string, unknown>;
  const sources = artifact.sources as Record<string, unknown> | undefined;
  const key = profileRuntimeKey(modelId, profileId);
  for (const mode of ["full", "region"] as const) {
    const value = modes[mode];
    if (typeof value !== "number") throw new Error(`Threshold artifact is missing ${mode} mode.`);
    validateMinSimilarity(value);
    const source = sources?.[mode] ?? "calibrated";
    if (source !== "default" && source !== "manual" && source !== "calibrated") {
      throw new Error(`Threshold artifact has an invalid ${mode} threshold source.`);
    }
    const state = thresholdStates.get(key);
    if (!state) throw new Error("Threshold artifact targets an unavailable profile.");
    state[mode] = { value, source: source as ThresholdSource };
  }
}

export async function preloadModel(): Promise<void> {
  assertNotBusy();
  await getModel(activeModelId, activeProfileId);
}

export async function indexDirectory(
  directory: string,
  modelId: ModelId = activeModelId,
  profileId: ProfileId = activeProfileId,
): Promise<IndexingMetrics> {
  assertActiveSelection(modelId, profileId);
  const effective = getEffectiveProfile(modelId, profileId);
  const runtime = getRuntime(modelId, profileId);
  assertNotBusy();
  busy = true;
  const startedAt = performance.now();
  const localInferenceSamples: number[] = [];
  const localPreprocessingSamples: number[] = [];
  const failures: Array<{ path: string; error: string }> = [];

  try {
    const root = await fs.realpath(path.resolve(directory));
    const rootStats = await fs.stat(root);
    if (!rootStats.isDirectory()) throw new Error("Selected path is not a directory.");

    const files = await collectFiles(root);
    const photos: PhotoRecord[] = [];
    let cacheHits = 0;
    let inferredCount = 0;

    for (const relativePath of files) {
      try {
        const candidate = path.join(root, relativePath);
        const realPath = await fs.realpath(candidate);
        ensureInsideRoot(root, realPath);
        const stats = await fs.stat(realPath);
        if (stats.size <= 0 || stats.size > MAX_FILE_BYTES) {
          throw new Error("File is empty or exceeds the 20 MB limit.");
        }

        const input = await fs.readFile(realPath);
        const id = sha256(input);
        const cached = await readCachedEmbedding(modelId, id, profileId);
        let embedding: number[];
        let viewEmbeddings: number[][] | undefined;
        let width: number;
        let height: number;
        let createdAt: string;

        if (cached) {
          embedding = cached.embedding;
          viewEmbeddings = cached.viewEmbeddings;
          width = cached.width;
          height = cached.height;
          createdAt = cached.createdAt;
          cacheHits += 1;
        } else {
          const preprocessingStartedAt = performance.now();
          const views = await prepareImageViews(input, null, effective.profile);
          const preprocessingMs = performance.now() - preprocessingStartedAt;
          const embedded = await embedPreparedViews(modelId, profileId, views);
          localPreprocessingSamples.push(preprocessingMs);
          localInferenceSamples.push(...embedded.perViewInferenceMs);
          embedding = embedded.embeddings[0];
          viewEmbeddings =
            effective.profile.strategy === "multiview" ? embedded.embeddings : undefined;
          width = views[0].width;
          height = views[0].height;
          createdAt = new Date().toISOString();
          await writeCachedEmbedding(
            modelId,
            {
              id,
              signature: effective.signature,
              modelId,
              profileId,
              width,
              height,
              embedding,
              viewEmbeddings,
              createdAt,
            },
            profileId,
          );
          inferredCount += 1;
        }

        photos.push({ id, relativePath, width, height, embedding, viewEmbeddings, createdAt });
        observeMemory(runtime.metrics.memory.peakSampled);
      } catch (error) {
        failures.push({
          path: relativePath,
          error: error instanceof Error ? error.message : String(error),
        });
      }
    }

    runtime.manifest = {
      version: 1,
      signature: effective.signature,
      modelId,
      profileId,
      directory: root,
      photos,
      updatedAt: new Date().toISOString(),
    };
    await saveManifest(modelId, runtime.manifest, profileId);

    const indexingMetrics: IndexingMetrics = {
      totalFiles: files.length,
      indexedCount: photos.length,
      cacheHits,
      inferredCount,
      failedCount: failures.length,
      durationMs: performance.now() - startedAt,
      inference: summarizeSamples(localInferenceSamples),
      preprocessing: summarizeSamples(localPreprocessingSamples),
      profileId,
      signature: effective.signature,
      corpusViewCount: effective.profile.corpusViewCount,
      failures: failures.slice(0, 20),
    };
    runtime.metrics.indexing = indexingMetrics;
    runtime.metrics.preprocessing = summarizeSamples(runtime.preprocessingSamples);
    runtime.metrics.memory.afterIndexing = observeMemory(runtime.metrics.memory.peakSampled);
    await saveMetrics(modelId, runtime.metrics, profileId);
    return indexingMetrics;
  } finally {
    busy = false;
  }
}

export async function searchPhotographs(
  input: Buffer,
  region: Region | null,
  excludeId: string | null,
  minSimilarity?: number,
  modelId: ModelId = activeModelId,
  profileId: ProfileId = activeProfileId,
  options: SearchOptions = {},
): Promise<SearchResponse> {
  assertActiveSelection(modelId, profileId);
  const effective = getEffectiveProfile(modelId, profileId);
  const runtime = getRuntime(modelId, profileId);
  const mode = queryModeForRegion(region);
  assertNotBusy();
  if (!runtime.manifest || runtime.manifest.photos.length === 0) {
    throw new Error("Index a photograph directory for the selected model/profile before searching.");
  }

  const thresholdState = getThresholdState(modelId, profileId, mode);
  const threshold =
    minSimilarity === undefined
      ? thresholdState.value
      : validateMinSimilarity(minSimilarity);
  const thresholdSource =
    minSimilarity === undefined ? thresholdState.source : "manual";
  busy = true;
  const startedAt = performance.now();
  try {
    const preprocessingStartedAt = performance.now();
    const views = await prepareImageViews(input, region, effective.profile);
    const preprocessingMs = performance.now() - preprocessingStartedAt;
    const embedded = await embedPreparedViews(modelId, profileId, views);
    runtime.preprocessingSamples.push(preprocessingMs);
    runtime.metrics.preprocessing = summarizeSamples(runtime.preprocessingSamples);

    const photos = runtime.manifest.photos;
    const results =
      effective.profile.strategy === "multiview"
        ? rankMultiviewPhotos(embedded.embeddings, photos, excludeId, threshold)
        : rankPhotos(embedded.embeddings[0], photos, excludeId, threshold);
    const diagnosticThreshold = options.includeUncapped
      ? Number.NEGATIVE_INFINITY
      : threshold;
    const diagnosticResults = options.includeUncapped
      ? effective.profile.strategy === "multiview"
        ? rankMultiviewPhotosUncapped(
          embedded.embeddings,
          photos,
          excludeId,
          diagnosticThreshold,
        )
        : rankPhotosUncapped(
          embedded.embeddings[0],
          photos,
          excludeId,
          diagnosticThreshold,
        )
      : undefined;
    const viewDiagnostics =
      options.includeViewScores && effective.profile.strategy === "multiview"
        ? collectViewScoreDiagnostics(embedded.embeddings, photos, excludeId)
        : undefined;
    const latencyMs = performance.now() - startedAt;

    runtime.searchLatencySamples.push(latencyMs);
    runtime.metrics.search = {
      count: runtime.searchLatencySamples.length,
      lastLatencyMs: latencyMs,
      latency: summarizeSamples(runtime.searchLatencySamples),
    };
    runtime.metrics.memory.lastSearch = observeMemory(runtime.metrics.memory.peakSampled);
    thresholdState.value = threshold;
    thresholdState.source = thresholdSource;
    activeQueryMode = mode;
    await saveMetrics(modelId, runtime.metrics, profileId);
    return {
      modelId,
      profileId,
      signature: effective.signature,
      queryMode: mode,
      embeddingDimensions: effective.model.embeddingDimensions,
      results,
      diagnosticResults,
      viewDiagnostics,
      latencyMs,
      inferenceMs: embedded.inferenceMs,
      perViewInferenceMs: embedded.perViewInferenceMs,
      preprocessingMs,
      queryViewCount: views.length,
      corpusViewCount: effective.profile.corpusViewCount,
      minSimilarity: threshold,
      thresholdSource,
      maxResults: MAX_SEARCH_RESULTS,
    };
  } finally {
    busy = false;
  }
}

export async function getPhotoInput(
  id: string,
  modelId: ModelId = activeModelId,
  profileId: ProfileId = activeProfileId,
): Promise<Buffer> {
  const manifest = getRuntime(modelId, profileId).manifest;
  if (!manifest) {
    throw new Error("No indexed photograph directory is available for the selected model/profile.");
  }
  const photo = manifest.photos.find((candidate) => candidate.id === id);
  if (!photo) throw new Error("Photograph was not found in the current index.");

  const candidate = path.resolve(manifest.directory, photo.relativePath);
  ensureInsideRoot(manifest.directory, candidate);
  const realPath = await fs.realpath(candidate);
  ensureInsideRoot(manifest.directory, realPath);
  return fs.readFile(realPath);
}

export async function getPhotoPreview(id: string): Promise<Buffer> {
  const input = await getPhotoInput(id);
  return readOrCreatePreview(id, input, createPreviewBuffer);
}

async function getModelStatuses(): Promise<ModelStatus[]> {
  return Promise.all(
    MODEL_IDS.map(async (modelId) => {
      const definition = getModelDefinition(modelId);
      const profileId = modelId === activeModelId ? activeProfileId : DEFAULT_PROFILE_ID;
      const effective = getEffectiveProfile(modelId, profileId);
      const runtime = getRuntime(modelId, profileId);
      return {
        id: modelId,
        label: definition.label,
        hubId: definition.hubId,
        revision: definition.revision,
        embeddingDimensions: definition.embeddingDimensions,
        pooling: definition.pooling,
        defaultMinSimilarity: definition.defaultMinSimilarity,
        minSimilarity: getThresholdState(modelId, profileId, "full").value,
        photoCount: runtime.manifest?.photos.length ?? 0,
        directory: runtime.manifest?.directory ?? null,
        updatedAt: runtime.manifest?.updatedAt ?? null,
        modelCacheBytes: await directorySize(effective.modelCacheRoot),
        embeddingCacheBytes: await directorySize(effective.embeddingCacheRoot),
        availableProfiles: getAvailableProfiles(modelId),
      };
    }),
  );
}

export async function getStatus(): Promise<StatusResponse> {
  const effective = getEffectiveProfile(activeModelId, activeProfileId);
  const runtime = getRuntime(activeModelId, activeProfileId);
  const threshold = getThresholdState(activeModelId, activeProfileId, activeQueryMode);
  return {
    activeModelId,
    activeModelLabel: effective.model.label,
    activeProfileId,
    activeProfileLabel: effective.profile.label,
    activeProfileSignature: effective.signature,
    queryMode: activeQueryMode,
    thresholds: {
      full: { ...getThresholdState(activeModelId, activeProfileId, "full") },
      region: { ...getThresholdState(activeModelId, activeProfileId, "region") },
    },
    minSimilarity: threshold.value,
    thresholdSource: threshold.source,
    availableProfiles: getAvailableProfiles(activeModelId),
    models: await getModelStatuses(),
    directory: runtime.manifest?.directory ?? null,
    photoCount: runtime.manifest?.photos.length ?? 0,
    photos:
      runtime.manifest?.photos.map(({ id, relativePath, width, height }) => ({
        id,
        relativePath,
        width,
        height,
      })) ?? [],
    updatedAt: runtime.manifest?.updatedAt ?? null,
    busy,
    metrics: runtime.metrics,
  };
}

export async function inspectPreprocessing(
  input: Buffer,
  region: Region | null,
  modelId: ModelId = activeModelId,
  profileId: ProfileId = activeProfileId,
): Promise<{
  profileId: ProfileId;
  preparedViews: Array<{ view: string; width: number; height: number; bytes: number }>;
  processor: {
    size: unknown;
    cropSize: unknown;
    doCenterCrop: unknown;
    imageMean: unknown;
    imageStd: unknown;
    tensorDims: number[];
    tensorType: string;
    tensorMin: number;
    tensorMax: number;
    tensorMean: number;
  };
}> {
  assertActiveSelection(modelId, profileId);
  const effective = getEffectiveProfile(modelId, profileId);
  const views = await prepareImageViews(input, region, effective.profile);
  const model = await getModel(modelId, profileId);
  const pipelineProcessor = model.processor as unknown as {
    image_processor?: {
      size?: unknown;
      crop_size?: unknown;
      do_center_crop?: unknown;
      image_mean?: unknown;
      image_std?: unknown;
      (image: RawImage): Promise<{ pixel_values: Tensor }>;
    };
    size?: unknown;
    crop_size?: unknown;
    do_center_crop?: unknown;
    image_mean?: unknown;
    image_std?: unknown;
    (image: RawImage): Promise<{ pixel_values: Tensor }>;
  };
  const processor = pipelineProcessor.image_processor ?? pipelineProcessor;
  const preparedViews = await Promise.all(
    views.map(async (view) => {
      const image = await RawImage.read(new Blob([new Uint8Array(view.buffer)]));
      return {
        view: view.view,
        width: image.width,
        height: image.height,
        bytes: view.buffer.length,
      };
    }),
  );
  const raw = await RawImage.read(new Blob([new Uint8Array(views[0].buffer)]));
  const processed = await processor(raw);
  const tensor = processed.pixel_values;
  const values = tensor.data as Float32Array;
  let min = Infinity;
  let max = -Infinity;
  let total = 0;
  for (const value of values) {
    min = Math.min(min, value);
    max = Math.max(max, value);
    total += value;
  }
  return {
    profileId,
    preparedViews,
    processor: {
      size: processor.size,
      cropSize: processor.crop_size,
      doCenterCrop: processor.do_center_crop,
      imageMean: processor.image_mean,
      imageStd: processor.image_std,
      tensorDims: tensor.dims,
      tensorType: tensor.type,
      tensorMin: min,
      tensorMax: max,
      tensorMean: total / values.length,
    },
  };
}
