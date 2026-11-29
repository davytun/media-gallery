import path from "node:path";
import { fileURLToPath } from "node:url";

const moduleDirectory = path.dirname(fileURLToPath(import.meta.url));

export const EXPERIMENT_ROOT =
  process.env.VISUAL_SEARCH_ROOT ?? path.resolve(moduleDirectory, "..");

export const CACHE_ROOT = process.env.VISUAL_SEARCH_DATA_DIR
  ? path.resolve(process.env.VISUAL_SEARCH_DATA_DIR)
  : path.join(EXPERIMENT_ROOT, ".cache");
export const MODEL_CACHE_ROOT = process.env.VISUAL_SEARCH_MODEL_CACHE_DIR
  ? path.resolve(process.env.VISUAL_SEARCH_MODEL_CACHE_DIR)
  : path.join(EXPERIMENT_ROOT, ".cache", "models");
export const DINOV2_MODEL_CACHE_ROOT = process.env.VISUAL_SEARCH_DINOV2_MODEL_CACHE_DIR
  ? path.resolve(process.env.VISUAL_SEARCH_DINOV2_MODEL_CACHE_DIR)
  : path.join(EXPERIMENT_ROOT, ".cache", "dinov2", "models");
export const PREVIEW_CACHE_ROOT = path.join(CACHE_ROOT, "previews");

export const PORT = Number(process.env.VISUAL_SEARCH_PORT ?? 4173);
export const MAX_SEARCH_RESULTS = 10;
export const MIN_SIMILARITY = 0;
export const MAX_SIMILARITY = 1;
export const MAX_FILE_BYTES = 20 * 1024 * 1024;
export const MAX_JSON_BYTES = 30 * 1024 * 1024;
export const MAX_INPUT_PIXELS = 100_000_000;
export const MAX_SOURCE_FILES = 5_000;
export const SUPPORTED_EXTENSIONS = new Set([".jpg", ".jpeg", ".png", ".webp"]);
