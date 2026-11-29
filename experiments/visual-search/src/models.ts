import { createHash } from "node:crypto";
import path from "node:path";
import {
  CACHE_ROOT,
  DINOV2_MODEL_CACHE_ROOT,
  MODEL_CACHE_ROOT,
} from "./config.js";

export type ModelId = "clip" | "dinov2";
export type PoolingMode = "projected" | "cls";

export interface ModelDefinition {
  id: ModelId;
  label: string;
  hubId: string;
  revision: string;
  dtype: "q8";
  embeddingDimensions: 512 | 384;
  pooling: PoolingMode;
  preprocessingVersion: number;
  defaultMinSimilarity: number;
  signature: string;
  signatureDirectory: string;
  dataRoot: string;
  modelCacheRoot: string;
  embeddingCacheRoot: string;
  manifestPath: string;
  metricsPath: string;
}

export const DEFAULT_MODEL_ID: ModelId = "clip";
export const MODEL_IDS: readonly ModelId[] = ["clip", "dinov2"];

function signatureDirectory(signature: string): string {
  return createHash("sha256").update(signature).digest("hex").slice(0, 12);
}

function defineModel(
  definition: Omit<
    ModelDefinition,
    "signature" | "signatureDirectory" | "dataRoot" | "modelCacheRoot" |
    "embeddingCacheRoot" | "manifestPath" | "metricsPath"
  >,
  dataRoot: string,
  modelCacheRoot: string,
): ModelDefinition {
  const signatureParts = [
    definition.hubId,
    definition.revision,
    definition.dtype,
    `preprocess-${definition.preprocessingVersion}`,
  ];
  if (definition.pooling === "cls") {
    signatureParts.push(definition.pooling);
  }
  const signature = signatureParts.join(":");
  const signatureHash = signatureDirectory(signature);

  return {
    ...definition,
    signature,
    signatureDirectory: signatureHash,
    dataRoot,
    modelCacheRoot,
    embeddingCacheRoot: path.join(dataRoot, "embeddings", signatureHash),
    manifestPath: path.join(dataRoot, "manifest.json"),
    metricsPath: path.join(dataRoot, "metrics.json"),
  };
}

export const MODELS: Record<ModelId, ModelDefinition> = {
  clip: defineModel(
    {
      id: "clip",
      label: "CLIP baseline",
      hubId: "Xenova/clip-vit-base-patch32",
      revision: "6b7c523703ae26e39be4b03774966f8571c7f523",
      dtype: "q8",
      embeddingDimensions: 512,
      pooling: "projected",
      preprocessingVersion: 1,
      defaultMinSimilarity: 0.7,
    },
    CACHE_ROOT,
    MODEL_CACHE_ROOT,
  ),
  dinov2: defineModel(
    {
      id: "dinov2",
      label: "DINOv2-small",
      hubId: "Xenova/dinov2-small",
      revision: "c2bb04a51fab207c420665f1946016107bffc701",
      dtype: "q8",
      embeddingDimensions: 384,
      pooling: "cls",
      preprocessingVersion: 1,
      defaultMinSimilarity: 0.4,
    },
    path.join(CACHE_ROOT, "dinov2"),
    DINOV2_MODEL_CACHE_ROOT,
  ),
};

export function isModelId(value: unknown): value is ModelId {
  return typeof value === "string" && MODEL_IDS.includes(value as ModelId);
}

export function getModelDefinition(modelId: ModelId): ModelDefinition {
  if (!isModelId(modelId)) {
    throw new Error(`Unknown visual search model: ${String(modelId)}.`);
  }
  return MODELS[modelId];
}
