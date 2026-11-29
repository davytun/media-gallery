import type { Region } from "./types.js";

export const DATASET_CATEGORIES = ["clothing", "object", "texture", "scene"] as const;
export const DATASET_SPLITS = ["calibration", "holdout"] as const;
export const QUERY_MODES = ["full", "region"] as const;
export type DatasetCategory = (typeof DATASET_CATEGORIES)[number];
export type DatasetSplit = (typeof DATASET_SPLITS)[number];
export type DatasetQueryMode = (typeof QUERY_MODES)[number];

export interface DatasetFile {
  path: string;
  sha256: string;
  role: "source" | "candidate";
}

export interface DatasetGroup {
  id: string;
  split: DatasetSplit;
  category: DatasetCategory;
  sourceSceneId: string;
  duplicateClusterId: string;
  files: DatasetFile[];
}

export interface DatasetManifest {
  version: 1;
  status: "awaiting-local-data" | "frozen";
  frozenAt: string | null;
  reducedSupportApproved: boolean;
  splitDirectories: Record<DatasetSplit, string>;
  groups: DatasetGroup[];
}

export interface Phase24Query {
  id: string;
  groupId: string;
  category: DatasetCategory;
  mode: DatasetQueryMode;
  source: string;
  region: Region | null;
  relevant: string[];
  irrelevant: string[];
  thresholdEligible: boolean;
  reviewed: boolean;
  oracleRegions?: Record<string, Region>;
}

export interface Phase24QuerySet {
  version: 1;
  split: DatasetSplit;
  status: "awaiting-labels" | "frozen";
  frozenAt: string | null;
  queries: Phase24Query[];
}

export interface DatasetValidationOptions {
  requireFrozen?: boolean;
  allowReducedSupport?: boolean;
}

export interface DatasetValidationResult {
  errors: string[];
  warnings: string[];
  summary: {
    groups: Record<DatasetSplit, number>;
    queries: Record<DatasetSplit, number>;
    groupsByCategory: Record<DatasetCategory, Record<DatasetSplit, number>>;
    eligibleQueries: Record<DatasetSplit, number>;
  };
}

export const PHASE24_TARGET_GROUPS: Record<DatasetCategory, Record<DatasetSplit, number>> = {
  clothing: { calibration: 8, holdout: 4 },
  object: { calibration: 8, holdout: 4 },
  texture: { calibration: 8, holdout: 4 },
  scene: { calibration: 8, holdout: 4 },
};

export const PHASE24_TARGET_QUERIES: Record<DatasetSplit, number> = {
  calibration: 64,
  holdout: 32,
};

const FORBIDDEN_FIELD =
  /(^|_)(face|facial|biometric|biometrics|person|identity|embedding|landmark|landmarks)(_|$)/i;

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function isSha256(value: unknown): value is string {
  return typeof value === "string" && /^[a-f0-9]{64}$/.test(value);
}

function isRelativePath(value: unknown): value is string {
  return (
    isNonEmptyString(value) &&
    !pathIsAbsolute(value) &&
    !value.split(/[\\/]/).some((part) => part === "..") &&
    !value.startsWith("\\") &&
    !value.startsWith("/")
  );
}

function pathIsAbsolute(value: string): boolean {
  return /^[a-zA-Z]:[\\/]/.test(value) || value.startsWith("\\\\");
}

export function isValidDatasetRegion(value: unknown): value is Region {
  if (!isRecord(value)) return false;
  return ["x", "y", "width", "height"].every(
    (key) => typeof value[key] === "number" && Number.isFinite(value[key]),
  ) &&
    (value.x as number) >= 0 &&
    (value.y as number) >= 0 &&
    (value.width as number) > 0 &&
    (value.height as number) > 0 &&
    (value.x as number) + (value.width as number) <= 1 + 1e-6 &&
    (value.y as number) + (value.height as number) <= 1 + 1e-6;
}

function findForbiddenFields(value: unknown, location = "dataset", found: string[] = []): string[] {
  if (Array.isArray(value)) {
    value.forEach((item, index) => findForbiddenFields(item, `${location}[${index}]`, found));
  } else if (isRecord(value)) {
    for (const [key, child] of Object.entries(value)) {
      const normalized = key
        .replace(/([a-z0-9])([A-Z])/g, "$1_$2")
        .replace(/[ -]/g, "_");
      if (FORBIDDEN_FIELD.test(normalized) || normalized === "name" || normalized === "alias") {
        found.push(`${location}.${key}`);
      }
      findForbiddenFields(child, `${location}.${key}`, found);
    }
  }
  return found;
}

function emptySummary(): DatasetValidationResult["summary"] {
  return {
    groups: { calibration: 0, holdout: 0 },
    queries: { calibration: 0, holdout: 0 },
    groupsByCategory: {
      clothing: { calibration: 0, holdout: 0 },
      object: { calibration: 0, holdout: 0 },
      texture: { calibration: 0, holdout: 0 },
      scene: { calibration: 0, holdout: 0 },
    },
    eligibleQueries: { calibration: 0, holdout: 0 },
  };
}

export function validateDatasetManifest(
  manifest: DatasetManifest,
  options: DatasetValidationOptions = {},
): DatasetValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];
  const summary = emptySummary();
  const allowReducedSupport = options.allowReducedSupport ?? manifest.reducedSupportApproved;

  if (!isRecord(manifest)) {
    return { errors: ["Dataset manifest must be an object."], warnings, summary };
  }
  if (manifest.version !== 1) errors.push("Dataset manifest version must be 1.");
  if (options.requireFrozen !== false && manifest.status !== "frozen") {
    errors.push("Dataset manifest must be frozen before evaluation.");
  }
  if (manifest.status === "frozen" && !isNonEmptyString(manifest.frozenAt)) {
    errors.push("Frozen dataset manifest requires frozenAt.");
  }
  if (typeof manifest.reducedSupportApproved !== "boolean") {
    errors.push("reducedSupportApproved must be a boolean.");
  }
  if (!isRecord(manifest.splitDirectories)) {
    errors.push("splitDirectories must contain calibration and holdout paths.");
  } else {
    for (const split of DATASET_SPLITS) {
      if (!isRelativePath(manifest.splitDirectories[split])) {
        errors.push(`${split} split directory must be a safe relative path.`);
      }
    }
  }
  if (!Array.isArray(manifest.groups)) {
    errors.push("Dataset groups must be an array.");
    return { errors, warnings, summary };
  }

  const groupIds = new Set<string>();
  const sceneSplits = new Map<string, DatasetSplit>();
  const clusterSplits = new Map<string, DatasetSplit>();
  const sourcePaths = new Set<string>();
  const splitPaths = new Map<DatasetSplit, Set<string>>();
  const splitHashes = new Map<DatasetSplit, Map<string, string>>();
  const groupById = new Map<string, DatasetGroup>();
  for (const split of DATASET_SPLITS) {
    splitPaths.set(split, new Set());
    splitHashes.set(split, new Map());
  }

  for (const [index, group] of manifest.groups.entries()) {
    const location = `groups[${index}]`;
    if (!isRecord(group)) {
      errors.push(`${location} must be an object.`);
      continue;
    }
    if (!isNonEmptyString(group.id) || groupIds.has(group.id)) {
      errors.push(`${location}.id must be a unique non-empty string.`);
      continue;
    }
    groupIds.add(group.id);
    groupById.set(group.id, group as DatasetGroup);

    if (!DATASET_SPLITS.includes(group.split)) errors.push(`${location}.split is invalid.`);
    if (!DATASET_CATEGORIES.includes(group.category)) errors.push(`${location}.category is invalid.`);
    if (!isNonEmptyString(group.sourceSceneId)) errors.push(`${location}.sourceSceneId is required.`);
    if (!isNonEmptyString(group.duplicateClusterId)) {
      errors.push(`${location}.duplicateClusterId is required.`);
    }
    if (!Array.isArray(group.files) || group.files.length < 2) {
      errors.push(`${location}.files must contain one source and at least one candidate.`);
      continue;
    }

    if (DATASET_SPLITS.includes(group.split) && DATASET_CATEGORIES.includes(group.category)) {
      summary.groups[group.split] += 1;
      summary.groupsByCategory[group.category][group.split] += 1;
    }

    const previousSceneSplit = sceneSplits.get(group.sourceSceneId);
    if (previousSceneSplit && previousSceneSplit !== group.split) {
      errors.push(`Source scene ${group.sourceSceneId} crosses calibration and holdout.`);
    } else if (previousSceneSplit === group.split) {
      errors.push(`Source scene ${group.sourceSceneId} is reused by multiple groups in ${group.split}.`);
    } else if (isNonEmptyString(group.sourceSceneId)) {
      sceneSplits.set(group.sourceSceneId, group.split);
    }
    const previousClusterSplit = clusterSplits.get(group.duplicateClusterId);
    if (previousClusterSplit && previousClusterSplit !== group.split) {
      errors.push(`Duplicate cluster ${group.duplicateClusterId} crosses calibration and holdout.`);
    } else if (isNonEmptyString(group.duplicateClusterId)) {
      clusterSplits.set(group.duplicateClusterId, group.split);
    }

    let sourceCount = 0;
    for (const [fileIndex, file] of group.files.entries()) {
      const fileLocation = `${location}.files[${fileIndex}]`;
      if (!isRecord(file)) {
        errors.push(`${fileLocation} must be an object.`);
        continue;
      }
      if (!isRelativePath(file.path)) errors.push(`${fileLocation}.path must be a safe relative path.`);
      if (!isSha256(file.sha256)) errors.push(`${fileLocation}.sha256 must be a lowercase SHA-256.`);
      if (file.role !== "source" && file.role !== "candidate") {
        errors.push(`${fileLocation}.role must be source or candidate.`);
      }
      if (file.role === "source") {
        sourceCount += 1;
        if (sourcePaths.has(file.path)) errors.push(`Source photograph ${file.path} is reused across groups.`);
        sourcePaths.add(file.path);
      }
      if (isRelativePath(file.path) && DATASET_SPLITS.includes(group.split)) {
        const paths = splitPaths.get(group.split)!;
        if (paths.has(file.path)) errors.push(`Photograph ${file.path} is assigned more than once in ${group.split}.`);
        paths.add(file.path);
        if (isSha256(file.sha256)) {
          const hashes = splitHashes.get(group.split)!;
          const previousPath = hashes.get(file.sha256);
          if (previousPath && previousPath !== file.path) {
            warnings.push(`Exact duplicate in ${group.split}: ${previousPath} and ${file.path}.`);
          }
          hashes.set(file.sha256, file.path);
        }
      }
    }
    if (sourceCount !== 1) errors.push(`${location} must contain exactly one source photograph.`);
  }

  const calibrationHashes = splitHashes.get("calibration")!;
  const holdoutHashes = splitHashes.get("holdout")!;
  for (const [hash, calibrationPath] of calibrationHashes) {
    const holdoutPath = holdoutHashes.get(hash);
    if (holdoutPath) errors.push(`Exact duplicate crosses partitions: ${calibrationPath} and ${holdoutPath}.`);
  }

  for (const category of DATASET_CATEGORIES) {
    for (const split of DATASET_SPLITS) {
      const actual = summary.groupsByCategory[category][split];
      const target = PHASE24_TARGET_GROUPS[category][split];
      if (actual !== target) {
        const message = `${category} ${split} has ${actual} groups; target is ${target}.`;
        if (actual < target && allowReducedSupport) warnings.push(`${message} Reduced power applies.`);
        else errors.push(message);
      }
    }
  }

  const forbidden = findForbiddenFields(manifest);
  if (forbidden.length > 0) {
    errors.push(`Identity/face/biometric fields are forbidden: ${forbidden.join(", ")}.`);
  }
  return { errors, warnings, summary };
}

export function validateQuerySet(
  querySet: Phase24QuerySet,
  manifest: DatasetManifest,
  options: DatasetValidationOptions = {},
): DatasetValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];
  const summary = emptySummary();
  const requireFrozen = options.requireFrozen ?? true;
  const allowReducedSupport = options.allowReducedSupport ?? manifest.reducedSupportApproved;
  const split = querySet?.split;

  if (!isRecord(querySet)) return { errors: ["Query set must be an object."], warnings, summary };
  if (querySet.version !== 1) errors.push("Query set version must be 1.");
  if (!DATASET_SPLITS.includes(split)) errors.push("Query set split is invalid.");
  if (requireFrozen && querySet.status !== "frozen") {
    errors.push(`${String(split)} query labels must be frozen before evaluation.`);
  }
  if (querySet.status === "frozen" && !isNonEmptyString(querySet.frozenAt)) {
    errors.push("Frozen query set requires frozenAt.");
  }
  if (!Array.isArray(querySet.queries)) {
    errors.push("Queries must be an array.");
    return { errors, warnings, summary };
  }

  const groups = new Map(manifest.groups.map((group) => [group.id, group]));
  const filesBySplit = new Map<DatasetSplit, Map<string, DatasetFile>>();
  for (const datasetSplit of DATASET_SPLITS) {
    filesBySplit.set(datasetSplit, new Map());
  }
  for (const group of manifest.groups) {
    const files = filesBySplit.get(group.split)!;
    for (const file of group.files) files.set(file.path, file);
  }

  const queryIds = new Set<string>();
  const modesByGroup = new Map<string, Set<DatasetQueryMode>>();
  for (const [index, query] of querySet.queries.entries()) {
    const location = `queries[${index}]`;
    if (!isRecord(query)) {
      errors.push(`${location} must be an object.`);
      continue;
    }
    if (!isNonEmptyString(query.id) || queryIds.has(query.id)) {
      errors.push(`${location}.id must be a unique non-empty string.`);
    } else {
      queryIds.add(query.id);
    }
    const group = groups.get(query.groupId);
    if (!group) errors.push(`${location}.groupId does not exist.`);
    if (group && group.split !== split) errors.push(`${location}.groupId belongs to another split.`);
    if (group && group.category !== query.category) errors.push(`${location}.category does not match its group.`);
    if (!DATASET_CATEGORIES.includes(query.category)) errors.push(`${location}.category is invalid.`);
    if (!QUERY_MODES.includes(query.mode)) errors.push(`${location}.mode is invalid.`);
    if (query.mode === "full" && query.region !== null) errors.push(`${location}.region must be null for full mode.`);
    if (query.mode === "region" && !isValidDatasetRegion(query.region)) {
      errors.push(`${location}.region must be a normalized rectangle inside the image.`);
    }
    if (query.reviewed !== true) errors.push(`${location}.reviewed must be true.`);
    if (typeof query.thresholdEligible !== "boolean") {
      errors.push(`${location}.thresholdEligible must be a boolean.`);
    }

    const files = filesBySplit.get(split);
    const sourceFile = files?.get(query.source);
    if (!sourceFile || sourceFile.role !== "source") {
      errors.push(`${location}.source must name a source photograph in this split.`);
    }
    if (group && sourceFile && !group.files.some((file) => file.path === query.source)) {
      errors.push(`${location}.source must belong to its group.`);
    }
    if (!Array.isArray(query.relevant) || !Array.isArray(query.irrelevant)) {
      errors.push(`${location}.relevant and irrelevant must be arrays.`);
      continue;
    }
    const relevant = new Set(query.relevant);
    const irrelevant = new Set(query.irrelevant);
    if (group) {
      for (const file of group.files.filter((candidate) => candidate.role === "candidate")) {
        if (!relevant.has(file.path) && !irrelevant.has(file.path)) {
          errors.push(`${location} leaves group candidate ${file.path} unlabeled.`);
        }
      }
    }
    if (relevant.size !== query.relevant.length) errors.push(`${location}.relevant contains duplicates.`);
    if (irrelevant.size !== query.irrelevant.length) errors.push(`${location}.irrelevant contains duplicates.`);
    for (const path of [...relevant, ...irrelevant]) {
      if (!files?.has(path)) errors.push(`${location} references unmanifested photograph ${path}.`);
      if (path === query.source) errors.push(`${location} must exclude its source photograph from labels.`);
    }
    for (const path of relevant) {
      if (irrelevant.has(path)) errors.push(`${location} labels ${path} both relevant and irrelevant.`);
    }
    if (query.thresholdEligible === true) {
      const relevantHashes = new Set(
        [...relevant].map((path) => files?.get(path)?.sha256).filter(Boolean),
      );
      const irrelevantHashes = new Set(
        [...irrelevant].map((path) => files?.get(path)?.sha256).filter(Boolean),
      );
      if (relevantHashes.size < 2) errors.push(`${location} needs at least two relevant non-source photographs.`);
      if (irrelevantHashes.size < 10) errors.push(`${location} needs at least ten labeled negatives.`);
    } else {
      warnings.push(`${location} is diagnostic-only and excluded from threshold calibration.`);
    }

    if (query.oracleRegions !== undefined) {
      if (!isRecord(query.oracleRegions)) errors.push(`${location}.oracleRegions must be an object.`);
      else {
        for (const [path, region] of Object.entries(query.oracleRegions)) {
          if (!files?.has(path)) errors.push(`${location}.oracleRegions references unmanifested ${path}.`);
          if (!isValidDatasetRegion(region)) errors.push(`${location}.oracleRegions.${path} is invalid.`);
        }
      }
    }

    if (DATASET_SPLITS.includes(split) && QUERY_MODES.includes(query.mode)) {
      summary.queries[split] += 1;
      if (query.thresholdEligible === true) summary.eligibleQueries[split] += 1;
    }
    if (isNonEmptyString(query.groupId) && QUERY_MODES.includes(query.mode)) {
      const modes = modesByGroup.get(query.groupId) ?? new Set<DatasetQueryMode>();
      modes.add(query.mode);
      modesByGroup.set(query.groupId, modes);
    }
  }

  for (const group of manifest.groups.filter((candidate) => candidate.split === split)) {
    const modes = modesByGroup.get(group.id);
    if (!modes?.has("full") || !modes?.has("region")) {
      errors.push(`Group ${group.id} requires one full-image and one region query.`);
    } else if (modes.size !== 2) {
      errors.push(`Group ${group.id} has duplicate query modes.`);
    }
  }
  const target = PHASE24_TARGET_QUERIES[split];
  if (summary.queries[split] !== target) {
    const message = `${String(split)} has ${summary.queries[split]} queries; target is ${target}.`;
    if (summary.queries[split] < target && allowReducedSupport) warnings.push(`${message} Reduced power applies.`);
    else errors.push(message);
  }

  const forbidden = findForbiddenFields(querySet);
  if (forbidden.length > 0) {
    errors.push(`Identity/face/biometric fields are forbidden: ${forbidden.join(", ")}.`);
  }
  for (const category of DATASET_CATEGORIES) {
    for (const datasetSplit of DATASET_SPLITS) {
      summary.groupsByCategory[category][datasetSplit] = manifest.groups.filter(
        (group) => group.category === category && group.split === datasetSplit,
      ).length;
    }
  }
  summary.groups.calibration = manifest.groups.filter((group) => group.split === "calibration").length;
  summary.groups.holdout = manifest.groups.filter((group) => group.split === "holdout").length;
  return { errors, warnings, summary };
}

export function validatePhase24Dataset(
  manifest: DatasetManifest,
  calibrationQueries: Phase24QuerySet,
  holdoutQueries?: Phase24QuerySet,
  options: DatasetValidationOptions = {},
): DatasetValidationResult {
  const results = [
    validateDatasetManifest(manifest, options),
    validateQuerySet(calibrationQueries, manifest, options),
  ];
  if (holdoutQueries) results.push(validateQuerySet(holdoutQueries, manifest, options));
  const summary = emptySummary();
  for (const result of results) {
    for (const split of DATASET_SPLITS) {
      summary.groups[split] = Math.max(summary.groups[split], result.summary.groups[split]);
      summary.queries[split] = Math.max(summary.queries[split], result.summary.queries[split]);
      summary.eligibleQueries[split] = Math.max(
        summary.eligibleQueries[split],
        result.summary.eligibleQueries[split],
      );
      for (const category of DATASET_CATEGORIES) {
        summary.groupsByCategory[category][split] = Math.max(
          summary.groupsByCategory[category][split],
          result.summary.groupsByCategory[category][split],
        );
      }
    }
  }
  return {
    errors: results.flatMap((result) => result.errors),
    warnings: results.flatMap((result) => result.warnings),
    summary,
  };
}
