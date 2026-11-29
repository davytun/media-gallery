import { createHash } from "node:crypto";
import { promises as fs } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { validatePhase24Dataset } from "../dist/dataset.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const phaseRoot = path.join(root, "evaluation", "phase-2.4");
const dataRootArgument = process.argv.indexOf("--data-root");
const dataRoot =
  dataRootArgument >= 0
    ? path.resolve(process.argv[dataRootArgument + 1])
    : process.env.VISUAL_SEARCH_PHASE24_DATA_ROOT
      ? path.resolve(process.env.VISUAL_SEARCH_PHASE24_DATA_ROOT)
      : null;

async function readJson(name) {
  return JSON.parse(await fs.readFile(path.join(phaseRoot, name), "utf8"));
}

const [manifest, calibrationQueries, holdoutQueries] = await Promise.all([
  readJson("dataset-manifest.json"),
  readJson("calibration-queries.json"),
  readJson("holdout-queries.json"),
]);
const result = validatePhase24Dataset(manifest, calibrationQueries, holdoutQueries);
const fileErrors = [];

if (dataRoot) {
  const realRoot = await fs.realpath(dataRoot);
  for (const split of ["calibration", "holdout"]) {
    const splitRelative = manifest.splitDirectories?.[split];
    if (typeof splitRelative !== "string") continue;
    const splitRoot = path.resolve(realRoot, splitRelative);
    for (const group of manifest.groups.filter((candidate) => candidate.split === split)) {
      for (const file of group.files) {
        const candidate = path.resolve(splitRoot, file.path);
        const relative = path.relative(splitRoot, candidate);
        if (relative.startsWith("..") || path.isAbsolute(relative)) {
          fileErrors.push(`Unsafe dataset path: ${file.path}`);
          continue;
        }
        try {
          const realPath = await fs.realpath(candidate);
          const realRelative = path.relative(splitRoot, realPath);
          if (realRelative.startsWith("..") || path.isAbsolute(realRelative)) {
            fileErrors.push(`Dataset path escapes split root: ${file.path}`);
            continue;
          }
          const stats = await fs.stat(realPath);
          if (!stats.isFile()) {
            fileErrors.push(`Dataset path is not a file: ${file.path}`);
            continue;
          }
          const digest = createHash("sha256").update(await fs.readFile(realPath)).digest("hex");
          if (digest !== file.sha256) fileErrors.push(`SHA-256 mismatch: ${file.path}`);
        } catch (error) {
          fileErrors.push(`Unable to verify ${file.path}: ${error instanceof Error ? error.message : error}`);
        }
      }
    }
  }
}

const report = {
  valid: result.errors.length === 0 && fileErrors.length === 0,
  dataRoot,
  summary: result.summary,
  errors: [...result.errors, ...fileErrors],
  warnings: result.warnings,
};
const outputPath = process.env.VISUAL_SEARCH_DATASET_REPORT;
if (outputPath) {
  await fs.mkdir(path.dirname(outputPath), { recursive: true });
  await fs.writeFile(outputPath, `${JSON.stringify(report, null, 2)}\n`);
}
console.log(JSON.stringify(report, null, 2));
if (!report.valid) process.exitCode = 1;
