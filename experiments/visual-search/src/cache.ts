import { createHash, randomUUID } from "node:crypto";
import { promises as fs } from "node:fs";
import path from "node:path";
import { PREVIEW_CACHE_ROOT } from "./config.js";
import type { ModelId } from "./models.js";
import {
  DEFAULT_PROFILE_ID,
  getEffectiveProfile,
  type EffectiveProfile,
  type ProfileId,
} from "./profiles.js";
import type {
  CachedEmbedding,
  Manifest,
  RuntimeMetrics,
} from "./types.js";

function embeddingPath(
  modelId: ModelId,
  id: string,
  profileId: ProfileId = DEFAULT_PROFILE_ID,
): string {
  if (!/^[a-f0-9]{64}$/.test(id)) {
    throw new Error("Invalid embedding cache ID.");
  }
  const effective = getEffectiveProfile(modelId, profileId);
  return path.join(effective.embeddingCacheRoot, `${id}.json`);
}

function validVector(vector: unknown, dimensions: number): vector is number[] {
  return (
    Array.isArray(vector) &&
    vector.length === dimensions &&
    vector.every((value) => typeof value === "number" && Number.isFinite(value))
  );
}

function validCachedEmbedding(cached: CachedEmbedding, effective: EffectiveProfile): boolean {
  if (
    typeof cached.id !== "string" ||
    !/^[a-f0-9]{64}$/.test(cached.id) ||
    cached.signature !== effective.signature ||
    !validVector(cached.embedding, effective.model.embeddingDimensions) ||
    !Number.isFinite(cached.width) ||
    !Number.isFinite(cached.height) ||
    cached.width <= 0 ||
    cached.height <= 0
  ) {
    return false;
  }
  if (effective.profileId === "baseline") {
    return (
      (cached.modelId === undefined || cached.modelId === effective.modelId) &&
      (cached.profileId === undefined || cached.profileId === effective.profileId) &&
      (cached.viewEmbeddings === undefined || cached.viewEmbeddings.length === 1)
    );
  }
  return (
    cached.modelId === effective.modelId &&
    cached.profileId === effective.profileId &&
    Array.isArray(cached.viewEmbeddings) &&
    cached.viewEmbeddings.length === effective.profile.corpusViewCount &&
    cached.viewEmbeddings.every((vector) =>
      validVector(vector, effective.model.embeddingDimensions),
    )
  );
}

export function sha256(input: Buffer): string {
  return createHash("sha256").update(input).digest("hex");
}

export async function readCachedEmbedding(
  modelId: ModelId,
  id: string,
  profileId: ProfileId = DEFAULT_PROFILE_ID,
): Promise<CachedEmbedding | null> {
  try {
    const effective = getEffectiveProfile(modelId, profileId);
    const raw = await fs.readFile(embeddingPath(modelId, id, profileId), "utf8");
    const cached = JSON.parse(raw) as CachedEmbedding;
    if (cached.id !== id || !validCachedEmbedding(cached, effective)) {
      return null;
    }
    return cached;
  } catch {
    return null;
  }
}

export async function writeCachedEmbedding(
  modelId: ModelId,
  cached: CachedEmbedding,
  profileId: ProfileId = DEFAULT_PROFILE_ID,
): Promise<void> {
  const effective = getEffectiveProfile(modelId, profileId);
  if (!validCachedEmbedding(cached, effective)) {
    throw new Error("Embedding does not match the selected model/profile signature or dimensions.");
  }

  const destination = embeddingPath(modelId, cached.id, profileId);
  await fs.mkdir(path.dirname(destination), { recursive: true });
  const temporary = `${destination}.${process.pid}.${randomUUID()}.tmp`;
  await fs.writeFile(temporary, JSON.stringify(cached), "utf8");
  await fs.rename(temporary, destination);
}

function validManifest(manifest: Manifest, effective: EffectiveProfile): boolean {
  if (
    manifest.version !== 1 ||
    manifest.signature !== effective.signature ||
    !Array.isArray(manifest.photos) ||
    !manifest.photos.every(
      (photo) =>
        validVector(photo.embedding, effective.model.embeddingDimensions) &&
        (effective.profileId === "baseline" ||
          (Array.isArray(photo.viewEmbeddings) &&
            photo.viewEmbeddings.length === effective.profile.corpusViewCount &&
            photo.viewEmbeddings.every((vector) =>
              validVector(vector, effective.model.embeddingDimensions),
            ))),
    )
  ) {
    return false;
  }
  if (effective.profileId === "baseline") {
    return (
      (manifest.modelId === undefined || manifest.modelId === effective.modelId) &&
      (manifest.profileId === undefined || manifest.profileId === effective.profileId)
    );
  }
  return manifest.modelId === effective.modelId && manifest.profileId === effective.profileId;
}

export async function loadManifest(
  modelId: ModelId,
  profileId: ProfileId = DEFAULT_PROFILE_ID,
): Promise<Manifest | null> {
  try {
    const effective = getEffectiveProfile(modelId, profileId);
    const raw = await fs.readFile(effective.manifestPath, "utf8");
    const manifest = JSON.parse(raw) as Manifest;
    return validManifest(manifest, effective) ? manifest : null;
  } catch {
    return null;
  }
}

export async function saveManifest(
  modelId: ModelId,
  manifest: Manifest,
  profileId: ProfileId = DEFAULT_PROFILE_ID,
): Promise<void> {
  const effective = getEffectiveProfile(modelId, profileId);
  if (!validManifest(manifest, effective)) {
    throw new Error("Manifest does not match the selected model/profile signature or dimensions.");
  }
  await fs.mkdir(effective.dataRoot, { recursive: true });
  const temporary = `${effective.manifestPath}.${process.pid}.${randomUUID()}.tmp`;
  await fs.writeFile(temporary, JSON.stringify(manifest), "utf8");
  await fs.rename(temporary, effective.manifestPath);
}

export async function saveMetrics(
  modelId: ModelId,
  metrics: RuntimeMetrics,
  profileId: ProfileId = DEFAULT_PROFILE_ID,
): Promise<void> {
  const effective = getEffectiveProfile(modelId, profileId);
  await fs.mkdir(effective.dataRoot, { recursive: true });
  const temporary = `${effective.metricsPath}.${process.pid}.${randomUUID()}.tmp`;
  await fs.writeFile(temporary, JSON.stringify(metrics, null, 2), "utf8");
  await fs.rename(temporary, effective.metricsPath);
}

export async function readOrCreatePreview(
  id: string,
  input: Buffer,
  create: (input: Buffer) => Promise<Buffer>,
): Promise<Buffer> {
  if (!/^[a-f0-9]{64}$/.test(id)) {
    throw new Error("Invalid photograph ID.");
  }

  const destination = path.join(PREVIEW_CACHE_ROOT, `${id}.jpg`);
  try {
    return await fs.readFile(destination);
  } catch {
    const preview = await create(input);
    await fs.mkdir(PREVIEW_CACHE_ROOT, { recursive: true });
    const temporary = `${destination}.${process.pid}.${randomUUID()}.tmp`;
    await fs.writeFile(temporary, preview);
    await fs.rename(temporary, destination);
    return preview;
  }
}

export async function directorySize(directory: string): Promise<number> {
  let total = 0;
  try {
    const entries = await fs.readdir(directory, { withFileTypes: true });
    for (const entry of entries) {
      const entryPath = path.join(directory, entry.name);
      if (entry.isSymbolicLink()) {
        continue;
      }
      if (entry.isDirectory()) {
        total += await directorySize(entryPath);
      } else if (entry.isFile()) {
        total += (await fs.stat(entryPath)).size;
      }
    }
  } catch {
    return total;
  }
  return total;
}
