import {
  MAX_SEARCH_RESULTS,
  MAX_SIMILARITY,
  MIN_SIMILARITY,
} from "./config.js";
import type { PhotoRecord, SearchResult, ViewScoreDiagnostic } from "./types.js";

export function l2Normalize(
  values: ArrayLike<number>,
  expectedDimensions: number,
): number[] {
  const vector = Array.from(values);
  if (vector.length !== expectedDimensions) {
    throw new Error(`Expected ${expectedDimensions} embedding values.`);
  }

  let squaredLength = 0;
  for (const value of vector) {
    if (!Number.isFinite(value)) {
      throw new Error("Embedding contains a non-finite value.");
    }
    squaredLength += value * value;
  }

  const length = Math.sqrt(squaredLength);
  if (length === 0) {
    throw new Error("Cannot normalize a zero-length embedding.");
  }

  return vector.map((value) => value / length);
}

export function cosineSimilarity(left: ArrayLike<number>, right: ArrayLike<number>): number {
  if (left.length !== right.length || left.length === 0) {
    throw new Error("Cosine similarity requires equal-length non-empty vectors.");
  }

  let dot = 0;
  let leftLength = 0;
  let rightLength = 0;
  for (let index = 0; index < left.length; index += 1) {
    const leftValue = left[index];
    const rightValue = right[index];
    dot += leftValue * rightValue;
    leftLength += leftValue * leftValue;
    rightLength += rightValue * rightValue;
  }

  if (leftLength === 0 || rightLength === 0) {
    throw new Error("Cosine similarity is undefined for a zero-length vector.");
  }

  const similarity = dot / (Math.sqrt(leftLength) * Math.sqrt(rightLength));
  return Math.max(-1, Math.min(1, similarity));
}

export function validateMinSimilarity(value: number): number {
  if (!Number.isFinite(value) || value < MIN_SIMILARITY || value > MAX_SIMILARITY) {
    throw new Error(`Minimum similarity must be between ${MIN_SIMILARITY} and ${MAX_SIMILARITY}.`);
  }
  return value;
}

export function rankPhotos(
  queryEmbedding: ArrayLike<number>,
  photos: PhotoRecord[],
  excludeId: string | null,
  minSimilarity: number,
  limit = MAX_SEARCH_RESULTS,
): SearchResult[] {
  const threshold = validateMinSimilarity(minSimilarity);
  if (!Number.isInteger(limit) || limit < 1 || limit > MAX_SEARCH_RESULTS) {
    throw new Error(`Result limit must be an integer between 1 and ${MAX_SEARCH_RESULTS}.`);
  }

  const seenIds = new Set<string>();
  return photos
    .filter((photo) => {
      if (photo.id === excludeId || seenIds.has(photo.id)) {
        return false;
      }
      seenIds.add(photo.id);
      return true;
    })
    .map((photo) => ({
      score: cosineSimilarity(queryEmbedding, photo.embedding),
      photo: {
        id: photo.id,
        relativePath: photo.relativePath,
        width: photo.width,
        height: photo.height,
      },
    }))
    .filter((result) => result.score >= threshold)
    .sort(
      (left, right) =>
        right.score - left.score || left.photo.relativePath.localeCompare(right.photo.relativePath),
    )
    .slice(0, limit)
    .map((result, index) => ({ ...result, rank: index + 1 }));
}

function uniquePhotos(photos: PhotoRecord[], excludeId: string | null): PhotoRecord[] {
  const seenIds = new Set<string>();
  return photos.filter((photo) => {
    if (photo.id === excludeId || seenIds.has(photo.id)) return false;
    seenIds.add(photo.id);
    return true;
  });
}

function photoMetadata(photo: PhotoRecord): SearchResult["photo"] {
  return {
    id: photo.id,
    relativePath: photo.relativePath,
    width: photo.width,
    height: photo.height,
  };
}

export function rankPhotosUncapped(
  queryEmbedding: ArrayLike<number>,
  photos: PhotoRecord[],
  excludeId: string | null,
  minSimilarity: number,
): SearchResult[] {
  const threshold =
    minSimilarity === Number.NEGATIVE_INFINITY
      ? Number.NEGATIVE_INFINITY
      : validateMinSimilarity(minSimilarity);
  return uniquePhotos(photos, excludeId)
    .map((photo) => ({
      score: cosineSimilarity(queryEmbedding, photo.embedding),
      photo: photoMetadata(photo),
    }))
    .filter((result) => result.score >= threshold)
    .sort(
      (left, right) =>
        right.score - left.score || left.photo.relativePath.localeCompare(right.photo.relativePath),
    )
    .map((result, index) => ({ ...result, rank: index + 1 }));
}

function corpusViews(photo: PhotoRecord): number[][] {
  return photo.viewEmbeddings ?? [photo.embedding];
}

export function scoreMultiviewPhoto(
  queryEmbeddings: ArrayLike<number>[],
  photo: PhotoRecord,
): { score: number; queryViewIndex: number; corpusViewIndex: number } {
  let best = { score: -Infinity, queryViewIndex: 0, corpusViewIndex: 0 };
  for (const [queryViewIndex, queryEmbedding] of queryEmbeddings.entries()) {
    for (const [corpusViewIndex, corpusEmbedding] of corpusViews(photo).entries()) {
      const score = cosineSimilarity(queryEmbedding, corpusEmbedding);
      if (score > best.score) best = { score, queryViewIndex, corpusViewIndex };
    }
  }
  if (!Number.isFinite(best.score)) throw new Error("Multiview search requires at least one view.");
  return best;
}

export function rankMultiviewPhotos(
  queryEmbeddings: ArrayLike<number>[],
  photos: PhotoRecord[],
  excludeId: string | null,
  minSimilarity: number,
  limit = MAX_SEARCH_RESULTS,
): SearchResult[] {
  const threshold = validateMinSimilarity(minSimilarity);
  if (!Number.isInteger(limit) || limit < 1 || limit > MAX_SEARCH_RESULTS) {
    throw new Error(`Result limit must be an integer between 1 and ${MAX_SEARCH_RESULTS}.`);
  }
  return rankMultiviewPhotosUncapped(queryEmbeddings, photos, excludeId, threshold).slice(0, limit);
}

export function rankMultiviewPhotosUncapped(
  queryEmbeddings: ArrayLike<number>[],
  photos: PhotoRecord[],
  excludeId: string | null,
  minSimilarity: number,
): SearchResult[] {
  const threshold =
    minSimilarity === Number.NEGATIVE_INFINITY
      ? Number.NEGATIVE_INFINITY
      : validateMinSimilarity(minSimilarity);
  return uniquePhotos(photos, excludeId)
    .map((photo) => ({
      score: scoreMultiviewPhoto(queryEmbeddings, photo).score,
      photo: photoMetadata(photo),
    }))
    .filter((result) => result.score >= threshold)
    .sort(
      (left, right) =>
        right.score - left.score || left.photo.relativePath.localeCompare(right.photo.relativePath),
    )
    .map((result, index) => ({ ...result, rank: index + 1 }));
}

export function collectViewScoreDiagnostics(
  queryEmbeddings: ArrayLike<number>[],
  photos: PhotoRecord[],
  excludeId: string | null,
): ViewScoreDiagnostic[] {
  const diagnostics: ViewScoreDiagnostic[] = [];
  for (const photo of uniquePhotos(photos, excludeId)) {
    for (const [queryViewIndex, queryEmbedding] of queryEmbeddings.entries()) {
      for (const [corpusViewIndex, corpusEmbedding] of corpusViews(photo).entries()) {
        diagnostics.push({
          photoId: photo.id,
          queryViewIndex,
          corpusViewIndex,
          score: cosineSimilarity(queryEmbedding, corpusEmbedding),
        });
      }
    }
  }
  return diagnostics;
}
