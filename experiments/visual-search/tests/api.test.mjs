import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { promises as fs } from "node:fs";
import { createServer } from "node:net";
import os from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";
import sharp from "sharp";

let temporaryDirectory;
let photographDirectory;
let server;
let baseUrl;
let startupOutput = "";

function availablePort() {
  return new Promise((resolve, reject) => {
    const probe = createServer();
    probe.on("error", reject);
    probe.listen(0, "127.0.0.1", () => {
      const address = probe.address();
      const port = typeof address === "object" && address ? address.port : null;
      probe.close((error) => {
        if (error) reject(error);
        else if (port) resolve(port);
        else reject(new Error("Unable to allocate a test port."));
      });
    });
  });
}

async function waitForServer() {
  for (let attempt = 0; attempt < 200; attempt += 1) {
    if (server.exitCode !== null) {
      throw new Error(`Visual search test server exited early:\n${startupOutput}`);
    }
    try {
      const response = await fetch(`${baseUrl}/api/status`);
      if (response.ok) return;
    } catch {
      // The server may still be starting.
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(`Visual search test server did not start:\n${startupOutput}`);
}

async function postJson(pathname, body) {
  const response = await fetch(`${baseUrl}${pathname}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  return { status: response.status, body: await response.json() };
}

before(async () => {
  temporaryDirectory = await fs.mkdtemp(path.join(os.tmpdir(), "bnjcc-api-test-"));
  photographDirectory = path.join(temporaryDirectory, "photos");
  await fs.mkdir(photographDirectory);
  for (let index = 0; index < 12; index += 1) {
    const image = await sharp({
      create: {
        width: 48,
        height: 48,
        channels: 3,
        background: { r: 20 + index * 8, g: 30 + index * 5, b: 50 + index * 7 },
      },
    })
      .png()
      .toBuffer();
    await fs.writeFile(path.join(photographDirectory, `${index}.png`), image);
  }

  const port = await availablePort();
  baseUrl = `http://127.0.0.1:${port}`;
  server = spawn(process.execPath, ["dist/server.js"], {
    cwd: path.resolve(import.meta.dirname, ".."),
    env: {
      ...process.env,
      VISUAL_SEARCH_DATA_DIR: path.join(temporaryDirectory, "data"),
      VISUAL_SEARCH_PORT: String(port),
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  server.stdout.on("data", (chunk) => {
    startupOutput += chunk.toString();
  });
  server.stderr.on("data", (chunk) => {
    startupOutput += chunk.toString();
  });
  await waitForServer();
}, { timeout: 300_000 });

after(async () => {
  if (server && server.exitCode === null) {
    const exited = new Promise((resolve) => server.once("exit", resolve));
    server.kill("SIGTERM");
    await Promise.race([
      exited,
      new Promise((resolve) => setTimeout(resolve, 5000)),
    ]);
    if (server.exitCode === null) server.kill("SIGKILL");
  }
  if (temporaryDirectory) await fs.rm(temporaryDirectory, { recursive: true, force: true });
});

test("API and UI smoke tests preserve baseline requests, raw scores, and the ten-result cap", { timeout: 300_000 }, async () => {
  const statusResponse = await fetch(`${baseUrl}/api/status`);
  assert.equal(statusResponse.status, 200);
  const status = await statusResponse.json();
  assert.equal(status.activeModelId, "clip");
  assert.equal(status.activeProfileId, "baseline");
  assert.deepEqual(
    status.availableProfiles.map((profile) => profile.id),
    ["baseline", "multiview"],
  );

  const html = await (await fetch(`${baseUrl}/`)).text();
  const app = await (await fetch(`${baseUrl}/app.js`)).text();
  assert.match(html, /id="profile-select"/);
  assert.match(app, /raw cosine similarity/);
  assert.doesNotMatch(app, /confidence percentage/i);

  const indexed = await postJson("/api/index", { directory: photographDirectory });
  assert.equal(indexed.status, 200);
  assert.equal(indexed.body.indexedCount, 12);
  assert.equal(indexed.body.profileId, "baseline");

  const image = await fs.readFile(path.join(photographDirectory, "0.png"));
  const searched = await postJson("/api/search", {
    image: `data:image/png;base64,${image.toString("base64")}`,
    minSimilarity: 0,
  });
  assert.equal(searched.status, 200);
  assert.equal(searched.body.profileId, "baseline");
  assert.equal(searched.body.maxResults, 10);
  assert.equal(searched.body.results.length, 10);
  assert.equal(searched.body.thresholdSource, "manual");
  for (const result of searched.body.results) {
    assert.ok(Number.isFinite(result.score));
    assert.ok(result.score >= -1 && result.score <= 1);
    assert.match(result.previewUrl, /^\/api\/photo\/[a-f0-9]{64}$/);
  }

  const switched = await postJson("/api/model", { modelId: "clip", profileId: "multiview" });
  assert.equal(switched.status, 200);
  assert.equal(switched.body.activeProfileId, "multiview");
  const mismatched = await postJson("/api/search", {
    image: `data:image/png;base64,${image.toString("base64")}`,
    modelId: "clip",
    profileId: "baseline",
    minSimilarity: 0,
  });
  assert.equal(mismatched.status, 409);
  assert.match(mismatched.body.error, /does not match active/);
});
