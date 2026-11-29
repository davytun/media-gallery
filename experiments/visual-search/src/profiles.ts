import { createHash } from "node:crypto";
import path from "node:path";
import { getModelDefinition, type ModelDefinition, type ModelId } from "./models.js";

export type ProfileId = "baseline" | "multiview" | "dinov2-native-518";
export type QueryMode = "full" | "region";

export interface ProcessingProfile {
  id: ProfileId;
  label: string;
  description: string;
  modelIds: readonly ModelId[];
  strategy: "single" | "multiview" | "native";
  inputSize: 224 | 518;
  corpusViewCount: number;
  fullQueryViewCount: number;
  regionQueryViewCount: number;
  availability: "available" | "gated";
  gateReason: string | null;
}

export interface EffectiveProfile {
  modelId: ModelId;
  profileId: ProfileId;
  model: ModelDefinition;
  profile: ProcessingProfile;
  signature: string;
  signatureDirectory: string;
  dataRoot: string;
  modelCacheRoot: string;
  embeddingCacheRoot: string;
  manifestPath: string;
  metricsPath: string;
}

export const DEFAULT_PROFILE_ID: ProfileId = "baseline";
export const PROFILE_IDS: readonly ProfileId[] = [
  "baseline",
  "multiview",
  "dinov2-native-518",
];

export const PROCESSING_PROFILES: Record<ProfileId, ProcessingProfile> = {
  baseline: {
    id: "baseline",
    label: "Baseline",
    description: "Exact Phase 2.3 single-view preprocessing and caches.",
    modelIds: ["clip", "dinov2"],
    strategy: "single",
    inputSize: 224,
    corpusViewCount: 1,
    fullQueryViewCount: 1,
    regionQueryViewCount: 1,
    availability: "available",
    gateReason: null,
  },
  multiview: {
    id: "multiview",
    label: "Multiview 224",
    description: "One global view plus nine overlapping crops; same weights and dtypes.",
    modelIds: ["clip", "dinov2"],
    strategy: "multiview",
    inputSize: 224,
    corpusViewCount: 10,
    fullQueryViewCount: 1,
    regionQueryViewCount: 2,
    availability: "available",
    gateReason: null,
  },
  "dinov2-native-518": {
    id: "dinov2-native-518",
    label: "DINOv2 native 518",
    description: "Gated same-weight high-resolution experiment; not selectable before review.",
    modelIds: ["dinov2"],
    strategy: "native",
    inputSize: 518,
    corpusViewCount: 1,
    fullQueryViewCount: 1,
    regionQueryViewCount: 1,
    availability: "gated",
    gateReason: "Requires a passing isolated 518×518 feasibility report and review approval.",
  },
};

function signatureDirectory(signature: string): string {
  return createHash("sha256").update(signature).digest("hex").slice(0, 12);
}

export function isProfileId(value: unknown): value is ProfileId {
  return typeof value === "string" && PROFILE_IDS.includes(value as ProfileId);
}

export function getProfileDefinition(profileId: ProfileId): ProcessingProfile {
  if (!isProfileId(profileId)) {
    throw new Error(`Unknown visual search processing profile: ${String(profileId)}.`);
  }
  return PROCESSING_PROFILES[profileId];
}

export function assertProfileAvailable(modelId: ModelId, profileId: ProfileId): void {
  const profile = getProfileDefinition(profileId);
  if (!profile.modelIds.includes(modelId)) {
    throw new Error(`Processing profile ${profileId} is not available for ${modelId}.`);
  }
  if (profile.availability !== "available") {
    throw new Error(profile.gateReason ?? `Processing profile ${profileId} is not available.`);
  }
}

export function getAvailableProfiles(modelId: ModelId): ProcessingProfile[] {
  return PROFILE_IDS.map((profileId) => PROCESSING_PROFILES[profileId]).filter(
    (profile) => profile.modelIds.includes(modelId) && profile.availability === "available",
  );
}

export function getEffectiveProfile(
  modelId: ModelId,
  profileId: ProfileId = DEFAULT_PROFILE_ID,
): EffectiveProfile {
  const model = getModelDefinition(modelId);
  const profile = getProfileDefinition(profileId);
  if (!profile.modelIds.includes(modelId)) {
    throw new Error(`Processing profile ${profileId} is not available for ${modelId}.`);
  }

  if (profileId === "baseline") {
    return {
      modelId,
      profileId,
      model,
      profile,
      signature: model.signature,
      signatureDirectory: model.signatureDirectory,
      dataRoot: model.dataRoot,
      modelCacheRoot: model.modelCacheRoot,
      embeddingCacheRoot: model.embeddingCacheRoot,
      manifestPath: model.manifestPath,
      metricsPath: model.metricsPath,
    };
  }

  const signature = `${model.signature}:profile:${profileId}:v1`;
  const signatureHash = signatureDirectory(signature);
  const dataRoot = path.join(model.dataRoot, "profiles", profileId);
  return {
    modelId,
    profileId,
    model,
    profile,
    signature,
    signatureDirectory: signatureHash,
    dataRoot,
    modelCacheRoot: model.modelCacheRoot,
    embeddingCacheRoot: path.join(dataRoot, "embeddings", signatureHash),
    manifestPath: path.join(dataRoot, "manifest.json"),
    metricsPath: path.join(dataRoot, "metrics.json"),
  };
}

export function profileRuntimeKey(modelId: ModelId, profileId: ProfileId): string {
  return `${modelId}:${profileId}`;
}

export function queryModeForRegion(region: unknown): QueryMode {
  return region === null || region === undefined ? "full" : "region";
}
