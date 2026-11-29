import path from "node:path";
import { memorySnapshot } from "../dist/metrics.js";
import {
  measureDinoCenterCropRetention,
  prepareImageBuffer,
} from "../dist/images.js";
import { cosineSimilarity } from "../dist/similarity.js";
import {
  beginHoldoutRun,
  completeHoldoutRun,
  failHoldoutRun,
  loadCalibrationDataset,
  loadHoldoutDataset,
  parseModelProfile,
  requireDataRoot,
  splitDirectory,
  writeJson,
} from "./phase-2.4/lib.mjs";

const [split, modelId, profileId] = process.argv.slice(2);
if (!["calibration", "holdout"].includes(split)) {
  throw new Error("Usage: node evaluation/evaluate-split.mjs <calibration|holdout> <model> <profile>");
}
parseModelProfile(modelId, profileId);
const outputPath = process.env.VISUAL_SEARCH_EVALUATION_OUTPUT;
if (!outputPath) throw new Error("VISUAL_SEARCH_EVALUATION_OUTPUT is required.");
if (!process.env.VISUAL_SEARCH_DATA_DIR) {
  throw new Error("VISUAL_SEARCH_DATA_DIR is required so split evaluation cannot overwrite baseline manifests.");
}

let holdoutMarker = null;
try {
  holdoutMarker = split === "holdout"
    ? await beginHoldoutRun(
        modelId,
        profileId,
        process.env.VISUAL_SEARCH_THRESHOLD_ARTIFACT,
      )
    : null;
  await evaluateSplit(split, modelId, profileId, holdoutMarker);
} catch (error) {
  if (holdoutMarker) {
    try {
      await failHoldoutRun(holdoutMarker, error);
    } catch {
      // Preserve the original evaluation failure if the audit marker cannot be updated.
    }
  }
  throw error;
}

async function evaluateSplit(split, modelId, profileId, holdoutMarker) {
  const dataset =
    split === "calibration" ? await loadCalibrationDataset() : await loadHoldoutDataset();
  const { manifest } = dataset;
  const querySet = split === "calibration" ? dataset.calibrationQueries : dataset.holdoutQueries;
  const dataRoot = requireDataRoot();
  const corpus = splitDirectory(manifest, dataRoot, split);
  const engine = await import("../dist/engine.js");
  await engine.setActiveModel(modelId, profileId);
  const indexing = await engine.indexDirectory(corpus, modelId, profileId);
  if (indexing.failedCount > 0) {
    throw new Error(`Indexing failures: ${JSON.stringify(indexing.failures)}`);
  }
  const status = await engine.getStatus();
  const normalizePath = (value) => value.replaceAll("\\", "/");
  const photosByPath = new Map(
    status.photos.map((photo) => [normalizePath(photo.relativePath), photo]),
  );
  const groupsById = new Map(manifest.groups.map((group) => [group.id, group]));
  const includeViewScores = process.env.VISUAL_SEARCH_INCLUDE_VIEW_SCORES === "1";
  const includePreprocessingVariants =
    split === "calibration" &&
    profileId === "baseline" &&
    process.env.VISUAL_SEARCH_PREPROCESSING_VARIANTS !== "0";
  const includeOracleRegions =
    split === "calibration" && process.env.VISUAL_SEARCH_INCLUDE_ORACLE !== "0";
  const variantLimit = boundedInteger("VISUAL_SEARCH_PREPROCESSING_VARIANT_LIMIT", 8, 32);
  const oracleEntryLimit = boundedInteger("VISUAL_SEARCH_ORACLE_ENTRY_LIMIT", 12, 32);
  const regionSpecs = querySet.queries.filter((query) => query.mode === "region");
  const variantSpecIds = new Set(
    includePreprocessingVariants
      ? sampleEvenly(regionSpecs, variantLimit).map((query) => query.id)
      : [],
  );
  const queries = [];

  function boundedInteger(name, fallback, maximum) {
    const value = Number(process.env[name] ?? fallback);
    if (!Number.isInteger(value) || value < 1) return fallback;
    return Math.min(maximum, value);
  }

  function sampleEvenly(items, limit) {
    if (items.length <= limit) return items;
    return Array.from({ length: limit }, (_, index) => items[Math.floor(index * items.length / limit)]);
  }

  function processorMeanRgb(inspection) {
    const mean = inspection.processor.imageMean;
    if (!Array.isArray(mean) || mean.length < 3) return null;
    const rgb = mean.slice(0, 3).map((value) => Math.max(0, Math.min(255, Math.round(value * 255))));
    return rgb.every(Number.isFinite) ? rgb : null;
  }

  function maximumCosine(left, right) {
    let best = -Infinity;
    for (const leftView of left) {
      for (const rightView of right) best = Math.max(best, cosineSimilarity(leftView, rightView));
    }
    return best;
  }

  for (const spec of querySet.queries) {
    const source = photosByPath.get(normalizePath(spec.source));
    if (!source) throw new Error(`Query source not indexed: ${spec.source}`);
    const group = groupsById.get(spec.groupId);
    const relevantIds = new Set(
      spec.relevant.map((relativePath) => {
        const photo = photosByPath.get(normalizePath(relativePath));
        if (!photo) throw new Error(`Relevant photograph not indexed: ${relativePath}`);
        return photo.id;
      }),
    );
    const irrelevantIds = new Set(
      spec.irrelevant.map((relativePath) => {
        const photo = photosByPath.get(normalizePath(relativePath));
        if (!photo) throw new Error(`Irrelevant photograph not indexed: ${relativePath}`);
        return photo.id;
      }),
    );
    relevantIds.delete(source.id);
    irrelevantIds.delete(source.id);
    const input = await engine.getPhotoInput(source.id, modelId, profileId);
    const search = await engine.searchPhotographs(
      input,
      spec.region ?? null,
      source.id,
      0,
      modelId,
      profileId,
      { includeUncapped: true, includeViewScores },
    );
    const mapResults = (results) =>
      results.map((result) => ({
        id: result.photo.id,
        path: normalizePath(result.photo.relativePath),
        score: result.score,
        relevant: relevantIds.has(result.photo.id),
        irrelevant: irrelevantIds.has(result.photo.id),
        labeled: relevantIds.has(result.photo.id) || irrelevantIds.has(result.photo.id),
      }));
    const nativeShortEdge = spec.region
      ? Math.max(
          8,
          Math.round(
            Math.min(spec.region.width * source.width, spec.region.height * source.height),
          ),
        )
      : Math.min(source.width, source.height);
    const scale = nativeShortEdge <= 32 ? "le32" : nativeShortEdge <= 96 ? "33-96" : "gt96";
    const queryRecord = {
      id: spec.id,
      groupId: spec.groupId,
      category: spec.category,
      mode: spec.mode,
      sourcePath: normalizePath(source.relativePath),
      sourceSceneId: group?.sourceSceneId ?? spec.groupId,
      duplicateClusterId: group?.duplicateClusterId ?? spec.groupId,
      relevantCount: relevantIds.size,
      irrelevantCount: irrelevantIds.size,
      thresholdEligible: spec.thresholdEligible,
      nativeShortEdge,
      scale,
      ranked: mapResults(search.results),
      diagnosticRanked: mapResults(search.diagnosticResults ?? []),
      inferenceMs: search.inferenceMs,
      perViewInferenceMs: search.perViewInferenceMs,
      preprocessingMs: search.preprocessingMs,
      latencyMs: search.latencyMs,
      queryViewCount: search.queryViewCount,
      corpusViewCount: search.corpusViewCount,
      ...(includeViewScores ? { viewDiagnostics: search.viewDiagnostics ?? [] } : {}),
    };

    if (modelId === "dinov2" && profileId === "baseline") {
      queryRecord.dinoCenterCropRetention = measureDinoCenterCropRetention(
        source.width,
        source.height,
        spec.region ?? { x: 0, y: 0, width: 1, height: 1 },
      );
    }

    if (variantSpecIds.has(spec.id)) {
      const inspection = await engine.inspectPreprocessing(input, spec.region, modelId, profileId);
      const meanRgb = processorMeanRgb(inspection);
      const variants = [
        { name: "gray", background: "#808080", fit: "contain" },
        ...(meanRgb ? [{ name: "processor-mean", background: `rgb(${meanRgb.join(",")})`, fit: "contain" }] : []),
        { name: "white", background: "#ffffff", fit: "contain" },
        { name: "no-padding", background: "#808080", fit: "cover" },
      ];
      queryRecord.preprocessingInspection = inspection;
      queryRecord.preprocessingVariants = [];
      for (const variant of variants) {
        const preparationStartedAt = performance.now();
        const prepared = await prepareImageBuffer(input, spec.region, {
          background: variant.background,
          fit: variant.fit,
          targetSize: 224,
        });
        const sharpPreparationMs = performance.now() - preparationStartedAt;
        const tensorInspection = await engine.inspectPreprocessing(
          prepared.buffer,
          null,
          modelId,
          profileId,
        );
        const variantSearch = await engine.searchPhotographs(
          prepared.buffer,
          null,
          source.id,
          0,
          modelId,
          profileId,
          { includeUncapped: true },
        );
        queryRecord.preprocessingVariants.push({
          name: variant.name,
          background: variant.background,
          fit: variant.fit,
          sharpPreparationMs,
          sharpOutput: {
            width: tensorInspection.preparedViews[0].width,
            height: tensorInspection.preparedViews[0].height,
            bytes: prepared.buffer.length,
          },
          processor: tensorInspection.processor,
          ranked: mapResults(variantSearch.results),
          diagnosticRanked: mapResults(variantSearch.diagnosticResults ?? []),
          inferenceMs: variantSearch.inferenceMs,
          preprocessingMs: variantSearch.preprocessingMs,
          latencyMs: variantSearch.latencyMs,
        });
      }
    }

    if (includeOracleRegions && spec.mode === "region" && spec.oracleRegions) {
      const entries = Object.entries(spec.oracleRegions)
        .filter(([relativePath]) => normalizePath(relativePath) !== normalizePath(source.relativePath));
      if (entries.length > 0) {
        const sourceEmbedding = await engine.embedImageViews(input, spec.region, modelId, profileId);
        const sampledEntries = sampleEvenly(entries, oracleEntryLimit);
        const oracleRanked = [];
        for (const [relativePath, region] of sampledEntries) {
          const photo = photosByPath.get(normalizePath(relativePath));
          if (!photo) throw new Error(`Oracle region photograph not indexed: ${relativePath}`);
          const candidateInput = await engine.getPhotoInput(photo.id, modelId, profileId);
          const candidateEmbedding = await engine.embedImageViews(
            candidateInput,
            region,
            modelId,
            profileId,
          );
          oracleRanked.push({
            id: photo.id,
            path: normalizePath(photo.relativePath),
            score: maximumCosine(sourceEmbedding.embeddings, candidateEmbedding.embeddings),
            relevant: relevantIds.has(photo.id),
            irrelevant: irrelevantIds.has(photo.id),
            labeled: relevantIds.has(photo.id) || irrelevantIds.has(photo.id),
          });
        }
        oracleRanked.sort(
          (left, right) => right.score - left.score || left.path.localeCompare(right.path),
        );
        queryRecord.oracleRegionDiagnostic = {
          available: entries.length,
          sampled: sampledEntries.length,
          omitted: entries.length - sampledEntries.length,
          ranked: oracleRanked.map((result, index) => ({ ...result, rank: index + 1 })),
          sourceInferenceMs: sourceEmbedding.inferenceMs,
        };
      }
    }

    queries.push(queryRecord);
    console.log(
      `${split} ${modelId}/${profileId} ${spec.id}: ${search.results[0]?.path ?? "none"} @ ${search.results[0]?.score.toFixed(4) ?? "—"}`,
    );
  }

  const report = {
    generatedAt: new Date().toISOString(),
    runtime: { node: process.version, platform: process.platform, arch: process.arch },
    split,
    modelId,
    profileId,
    signature: status.activeProfileSignature,
    cacheNamespace: path.resolve(process.env.VISUAL_SEARCH_DATA_DIR),
    corpus: {
      directory: corpus,
      photoCount: status.photos.length,
      queryCount: queries.length,
      fullImageQueryCount: queries.filter((query) => query.mode === "full").length,
      regionQueryCount: queries.filter((query) => query.mode === "region").length,
    },
    diagnostics: {
      preprocessingVariantQueries: variantSpecIds.size,
      oracleRegionQueries: queries.filter((query) => query.oracleRegionDiagnostic).length,
      includeViewScores,
    },
    indexing,
    metrics: status.metrics,
    finalMemory: memorySnapshot(),
    queries,
  };
  await writeJson(path.resolve(outputPath), report);
  if (holdoutMarker) await completeHoldoutRun(holdoutMarker, outputPath);
  console.log(`Report: ${path.resolve(outputPath)}`);
  console.log(`Cache namespace: ${report.cacheNamespace}`);
}
