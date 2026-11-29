import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { promises as fs } from "node:fs";
import path from "node:path";
import {
  EXPERIMENT_ROOT,
  MAX_FILE_BYTES,
  MAX_JSON_BYTES,
  MAX_SIMILARITY,
  MIN_SIMILARITY,
  PORT,
} from "./config.js";
import {
  getPhotoPreview,
  getStatus,
  indexDirectory,
  searchPhotographs,
  setActiveModel,
} from "./engine.js";
import { isModelId } from "./models.js";
import { DEFAULT_PROFILE_ID, isProfileId, type ProfileId } from "./profiles.js";
import type { Region } from "./types.js";

class HttpError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

const PUBLIC_ROOT = path.join(EXPERIMENT_ROOT, "public");
const STATIC_FILES: Record<string, { file: string; contentType: string }> = {
  "/": { file: "index.html", contentType: "text/html; charset=utf-8" },
  "/app.js": { file: "app.js", contentType: "text/javascript; charset=utf-8" },
  "/styles.css": { file: "styles.css", contentType: "text/css; charset=utf-8" },
};

function sendJson(response: ServerResponse, status: number, body: unknown): void {
  const payload = JSON.stringify(body);
  response.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(payload),
    "Cache-Control": "no-store",
  });
  response.end(payload);
}

async function readJson(request: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  let totalBytes = 0;

  for await (const chunk of request) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    totalBytes += buffer.length;
    if (totalBytes > MAX_JSON_BYTES) {
      throw new HttpError("Request body is too large.", 413);
    }
    chunks.push(buffer);
  }

  try {
    const parsed = JSON.parse(Buffer.concat(chunks).toString("utf8")) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw new Error("Expected an object.");
    }
    return parsed as Record<string, unknown>;
  } catch {
    throw new HttpError("Request body must be valid JSON.", 400);
  }
}

function parseRegion(value: unknown): Region | null {
  if (value === null || value === undefined) {
    return null;
  }
  if (typeof value !== "object" || Array.isArray(value)) {
    throw new HttpError("Region must be an object or null.", 400);
  }

  const region = value as Record<string, unknown>;
  const keys = ["x", "y", "width", "height"] as const;
  for (const key of keys) {
    if (typeof region[key] !== "number" || !Number.isFinite(region[key])) {
      throw new HttpError("Region values must be finite numbers.", 400);
    }
  }

  return {
    x: region.x as number,
    y: region.y as number,
    width: region.width as number,
    height: region.height as number,
  };
}

function parseMinSimilarity(value: unknown): number | undefined {
  if (value === null || value === undefined) {
    return undefined;
  }
  if (
    typeof value !== "number" ||
    !Number.isFinite(value) ||
    value < MIN_SIMILARITY ||
    value > MAX_SIMILARITY
  ) {
    throw new HttpError(
      `minSimilarity must be between ${MIN_SIMILARITY} and ${MAX_SIMILARITY}.`,
      400,
    );
  }
  return value;
}

function parseProfileId(value: unknown): ProfileId {
  if (value === null || value === undefined) return DEFAULT_PROFILE_ID;
  if (!isProfileId(value)) {
    throw new HttpError("profileId must be baseline, multiview, or dinov2-native-518.", 400);
  }
  return value;
}

function parseRequestedModelId(value: unknown, activeModelId: string): string {
  if (value === null || value === undefined) return activeModelId;
  if (!isModelId(value)) throw new HttpError("modelId must be clip or dinov2.", 400);
  return value;
}

async function assertRequestedSelection(
  body: Record<string, unknown>,
): Promise<{ modelId: "clip" | "dinov2"; profileId: ProfileId }> {
  const status = await getStatus();
  const modelId = parseRequestedModelId(body.modelId, status.activeModelId) as "clip" | "dinov2";
  const profileId = parseProfileId(body.profileId);
  if (modelId !== status.activeModelId || profileId !== status.activeProfileId) {
    throw new HttpError(
      `Requested model/profile ${modelId}/${profileId} does not match active ${status.activeModelId}/${status.activeProfileId}.`,
      409,
    );
  }
  return { modelId, profileId };
}

function parseImageDataUrl(value: unknown): Buffer {
  if (typeof value !== "string") {
    throw new HttpError("A query image is required.", 400);
  }

  const match = /^data:(image\/(?:jpeg|png|webp));base64,([\s\S]+)$/.exec(value);
  if (!match) {
    throw new HttpError("Query image must be a JPEG, PNG, or WebP data URL.", 400);
  }

  const image = Buffer.from(match[2], "base64");
  if (image.length === 0 || image.length > MAX_FILE_BYTES) {
    throw new HttpError("Query image is empty or exceeds the 20 MB limit.", 413);
  }
  return image;
}

async function serveStatic(response: ServerResponse, pathname: string): Promise<void> {
  const staticFile = STATIC_FILES[pathname];
  if (!staticFile) {
    throw new HttpError("Not found.", 404);
  }

  const body = await fs.readFile(path.join(PUBLIC_ROOT, staticFile.file));
  response.writeHead(200, {
    "Content-Type": staticFile.contentType,
    "Content-Length": body.length,
    "Cache-Control": "no-store",
  });
  response.end(body);
}

async function route(request: IncomingMessage, response: ServerResponse): Promise<void> {
  const url = new URL(request.url ?? "/", "http://127.0.0.1");
  const pathname = url.pathname;

  if (request.method === "GET") {
    if (pathname === "/api/status") {
      sendJson(response, 200, await getStatus());
      return;
    }

    if (pathname.startsWith("/api/photo/")) {
      const id = decodeURIComponent(pathname.slice("/api/photo/".length));
      if (!/^[a-f0-9]{64}$/.test(id)) {
        throw new HttpError("Invalid photograph ID.", 400);
      }
      const preview = await getPhotoPreview(id);
      response.writeHead(200, {
        "Content-Type": "image/jpeg",
        "Content-Length": preview.length,
        "Cache-Control": "private, max-age=3600",
      });
      response.end(preview);
      return;
    }

    await serveStatic(response, pathname);
    return;
  }

  if (request.method === "POST" && pathname === "/api/model") {
    const body = await readJson(request);
    if (!isModelId(body.modelId)) {
      throw new HttpError("modelId must be clip or dinov2.", 400);
    }
    const profileId = parseProfileId(body.profileId);
    if ((await getStatus()).busy) {
      throw new HttpError("Wait for the current operation to finish before switching models/profiles.", 409);
    }
    sendJson(response, 200, await setActiveModel(body.modelId, profileId));
    return;
  }

  if (request.method === "POST" && pathname === "/api/index") {
    const body = await readJson(request);
    if (typeof body.directory !== "string" || body.directory.trim().length === 0) {
      throw new HttpError("A local directory path is required.", 400);
    }
    const { modelId, profileId } = await assertRequestedSelection(body);
    const result = await indexDirectory(body.directory.trim(), modelId, profileId);
    sendJson(response, 200, result);
    return;
  }

  if (request.method === "POST" && pathname === "/api/search") {
    const body = await readJson(request);
    const image = parseImageDataUrl(body.image);
    const region = parseRegion(body.region);
    const minSimilarity = parseMinSimilarity(body.minSimilarity);
    const excludeId =
      body.excludeId === null || body.excludeId === undefined ? null : body.excludeId;
    if (excludeId !== null && typeof excludeId !== "string") {
      throw new HttpError("excludeId must be a string or null.", 400);
    }

    const { modelId, profileId } = await assertRequestedSelection(body);
    const result = await searchPhotographs(
      image,
      region,
      excludeId,
      minSimilarity,
      modelId,
      profileId,
    );
    sendJson(response, 200, {
      ...result,
      results: result.results.map((item) => ({
        ...item,
        previewUrl: `/api/photo/${item.photo.id}`,
      })),
    });
    return;
  }

  throw new HttpError("Not found.", 404);
}

if (!Number.isInteger(PORT) || PORT < 1 || PORT > 65_535) {
  throw new Error("VISUAL_SEARCH_PORT must be a valid TCP port.");
}

const server = createServer((request, response) => {
  route(request, response).catch((error: unknown) => {
    const status = error instanceof HttpError ? error.status : 500;
    const message = error instanceof Error ? error.message : String(error);
    if (status >= 500) {
      console.error(error);
    }
    if (!response.headersSent) {
      sendJson(response, status, { error: message });
    } else {
      response.end();
    }
  });
});

server.requestTimeout = 0;
server.listen(PORT, "127.0.0.1", () => {
  console.log(`Visual search POC: http://127.0.0.1:${PORT}`);
  console.log("Photographs and embeddings remain local. No face identification is performed.");
});

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => {
    server.close(() => process.exit(0));
  });
}
