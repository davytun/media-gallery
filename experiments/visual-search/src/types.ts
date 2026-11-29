import type { ModelId, PoolingMode } from "./models.js";
import type { ProcessingProfile, ProfileId, QueryMode } from "./profiles.js";

export interface Region {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface PixelRegion {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface PhotoRecord {
  id: string;
  relativePath: string;
  width: number;
  height: number;
  embedding: number[];
  viewEmbeddings?: number[][];
  createdAt: string;
}

export interface PhotoMetadata {
  id: string;
  relativePath: string;
  width: number;
  height: number;
}

export interface Manifest {
  version: 1;
  signature: string;
  modelId?: ModelId;
  profileId?: ProfileId;
  directory: string;
  photos: PhotoRecord[];
  updatedAt: string;
}

export interface CachedEmbedding {
  id: string;
  signature: string;
  modelId?: ModelId;
  profileId?: ProfileId;
  width: number;
  height: number;
  embedding: number[];
  viewEmbeddings?: number[][];
  createdAt: string;
}

export interface MemorySnapshot {
  rssBytes: number;
  heapUsedBytes: number;
  heapTotalBytes: number;
  externalBytes: number;
  arrayBuffersBytes: number;
  maxRssBytes: number | null;
}

export interface SampleSummary {
  count: number;
  meanMs: number;
  p50Ms: number;
  p95Ms: number;
}

export interface IndexingMetrics {
  totalFiles: number;
  indexedCount: number;
  cacheHits: number;
  inferredCount: number;
  failedCount: number;
  durationMs: number;
  inference: SampleSummary;
  preprocessing: SampleSummary;
  profileId: ProfileId;
  signature: string;
  corpusViewCount: number;
  failures: Array<{ path: string; error: string }>;
}

export interface SearchMetrics {
  count: number;
  lastLatencyMs: number;
  latency: SampleSummary;
}

export interface RuntimeMetrics {
  modelLoadMs: number | null;
  modelCacheWarm: boolean | null;
  modelArtifactBytes: number;
  inference: SampleSummary;
  preprocessing: SampleSummary;
  indexing: IndexingMetrics | null;
  search: SearchMetrics;
  memory: {
    baseline: MemorySnapshot;
    afterModelLoad: MemorySnapshot | null;
    afterIndexing: MemorySnapshot | null;
    lastSearch: MemorySnapshot | null;
    peakSampled: MemorySnapshot;
  };
}

export interface SearchResult {
  rank: number;
  score: number;
  photo: PhotoMetadata;
}

export interface ViewScoreDiagnostic {
  photoId: string;
  queryViewIndex: number;
  corpusViewIndex: number;
  score: number;
}

export interface SearchOptions {
  includeUncapped?: boolean;
  includeViewScores?: boolean;
}

export interface SearchResponse {
  modelId: ModelId;
  profileId: ProfileId;
  signature: string;
  queryMode: QueryMode;
  embeddingDimensions: number;
  results: SearchResult[];
  diagnosticResults?: SearchResult[];
  viewDiagnostics?: ViewScoreDiagnostic[];
  latencyMs: number;
  inferenceMs: number;
  perViewInferenceMs: number[];
  preprocessingMs: number;
  queryViewCount: number;
  corpusViewCount: number;
  minSimilarity: number;
  thresholdSource: ThresholdSource;
  maxResults: number;
}

export type ThresholdSource = "default" | "manual" | "calibrated";

export interface ThresholdState {
  value: number;
  source: ThresholdSource;
}

export interface ModelStatus {
  id: ModelId;
  label: string;
  hubId: string;
  revision: string;
  embeddingDimensions: number;
  pooling: PoolingMode;
  defaultMinSimilarity: number;
  minSimilarity: number;
  photoCount: number;
  directory: string | null;
  updatedAt: string | null;
  modelCacheBytes: number;
  embeddingCacheBytes: number;
  availableProfiles: ProcessingProfile[];
}

export interface StatusResponse {
  activeModelId: ModelId;
  activeModelLabel: string;
  activeProfileId: ProfileId;
  activeProfileLabel: string;
  activeProfileSignature: string;
  queryMode: QueryMode;
  thresholds: Record<QueryMode, ThresholdState>;
  minSimilarity: number;
  thresholdSource: ThresholdSource;
  availableProfiles: ProcessingProfile[];
  models: ModelStatus[];
  directory: string | null;
  photoCount: number;
  photos: PhotoMetadata[];
  updatedAt: string | null;
  busy: boolean;
  metrics: RuntimeMetrics;
}

export interface ModelSwitchResponse {
  activeModelId: ModelId;
  activeModelLabel: string;
  activeProfileId: ProfileId;
  activeProfileLabel: string;
  activeProfileSignature: string;
  embeddingDimensions: number;
  minSimilarity: number;
  thresholdSource: ThresholdSource;
  thresholds: Record<QueryMode, ThresholdState>;
}
