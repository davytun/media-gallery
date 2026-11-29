import { isModelId } from "../dist/models.js";
import { assertProfileAvailable, isProfileId } from "../dist/profiles.js";

const modelId = process.argv[2];
const profileId = process.argv[3] ?? "baseline";
if (!isModelId(modelId) || !isProfileId(profileId)) {
  throw new Error("Usage: node evaluation/preload-model.mjs <clip|dinov2> [profile]");
}
assertProfileAvailable(modelId, profileId);

const { preloadModel, setActiveModel, getStatus } = await import("../dist/engine.js");
await setActiveModel(modelId, profileId);
await preloadModel();
const status = await getStatus();
console.log(
  `${status.activeModelLabel}/${status.activeProfileLabel} model cache ready (${status.metrics.modelArtifactBytes} bytes).`,
);
