const elements = {
  directory: document.querySelector("#directory"),
  modelSelect: document.querySelector("#model-select"),
  profileSelect: document.querySelector("#profile-select"),
  indexButton: document.querySelector("#index-button"),
  indexStatus: document.querySelector("#index-status"),
  corpusCount: document.querySelector("#corpus-count"),
  queryFile: document.querySelector("#query-file"),
  photoSelect: document.querySelector("#photo-select"),
  cropStage: document.querySelector("#crop-stage"),
  queryImage: document.querySelector("#query-image"),
  cropBox: document.querySelector("#crop-box"),
  fullImageButton: document.querySelector("#full-image-button"),
  excludeSource: document.querySelector("#exclude-source"),
  threshold: document.querySelector("#threshold"),
  thresholdValue: document.querySelector("#threshold-value"),
  thresholdSource: document.querySelector("#threshold-source"),
  searchButton: document.querySelector("#search-button"),
  searchStatus: document.querySelector("#search-status"),
  results: document.querySelector("#results"),
  resultModelLabel: document.querySelector("#result-model-label"),
  metricsGrid: document.querySelector("#metrics-grid"),
};

const state = {
  status: null,
  imageDataUrl: null,
  sourceId: null,
  region: null,
  queryMode: "full",
  manualThreshold: false,
  drag: null,
  busy: false,
};

function formatMs(value) {
  if (value === null || value === undefined) return "—";
  if (value < 1000) return `${Math.round(value)} ms`;
  return `${(value / 1000).toFixed(2)} s`;
}

function formatBytes(value) {
  if (!value) return "—";
  return `${(value / (1024 * 1024)).toFixed(1)} MB`;
}

function thresholdSourceLabel(source) {
  if (source === "manual") return "Manual override";
  if (source === "calibrated") return "Calibrated threshold";
  return "Default threshold";
}

function renderThreshold(value, source) {
  elements.threshold.value = String(value);
  elements.thresholdValue.value = Number(value).toFixed(4);
  elements.thresholdSource.textContent = thresholdSourceLabel(source);
}

function applyQueryMode(mode) {
  state.queryMode = mode;
  state.manualThreshold = false;
  const threshold = state.status?.thresholds?.[mode];
  if (threshold) renderThreshold(threshold.value, threshold.source);
}

function setStatus(element, message, kind = "") {
  element.textContent = message;
  element.className = `status ${kind}`.trim();
}

async function requestJson(url, options) {
  const response = await fetch(url, options);
  const body = await response.json();
  if (!response.ok) {
    throw new Error(body.error || `Request failed with status ${response.status}.`);
  }
  return body;
}

function renderMetrics(status) {
  const metrics = status.metrics;
  const indexing = metrics.indexing;
  const values = [
    ["Model load", metrics.modelLoadMs === null ? "Not loaded" : formatMs(metrics.modelLoadMs)],
    [
      "Inference p50",
      metrics.inference.count ? formatMs(metrics.inference.p50Ms) : "—",
    ],
    ["Index duration", indexing ? formatMs(indexing.durationMs) : "—"],
    [
      "Search latency p50",
      metrics.search.count ? formatMs(metrics.search.latency.p50Ms) : "—",
    ],
    ["Peak sampled RSS", formatBytes(metrics.memory.peakSampled.rssBytes)],
    ["Model cache", formatBytes(metrics.modelArtifactBytes)],
  ];

  elements.metricsGrid.replaceChildren();
  for (const [label, value] of values) {
    const card = document.createElement("div");
    const labelElement = document.createElement("span");
    const valueElement = document.createElement("strong");
    labelElement.textContent = label;
    valueElement.textContent = value;
    card.append(labelElement, valueElement);
    elements.metricsGrid.append(card);
  }
}

async function refreshStatus() {
  state.status = await requestJson("/api/status");
  state.busy = state.status.busy;
  elements.corpusCount.textContent = state.status.photoCount
    ? `${state.status.photoCount} photographs indexed · ${state.status.activeModelLabel} · ${state.status.activeProfileLabel}`
    : "No folder indexed";
  elements.directory.value = state.status.directory ?? elements.directory.value;
  elements.modelSelect.value = state.status.activeModelId;
  elements.profileSelect.replaceChildren();
  for (const profile of state.status.availableProfiles) {
    elements.profileSelect.add(new Option(profile.label, profile.id));
  }
  elements.profileSelect.value = state.status.activeProfileId;
  state.queryMode = state.status.queryMode;
  state.manualThreshold = state.status.thresholdSource === "manual";
  renderThreshold(state.status.minSimilarity, state.status.thresholdSource);
  elements.resultModelLabel.textContent =
    `${state.status.activeModelLabel} · ${state.status.activeProfileLabel} · raw cosine similarity`;

  const selectedValue = elements.photoSelect.value;
  elements.photoSelect.replaceChildren(new Option("Select a photograph", ""));
  for (const photo of state.status.photos) {
    elements.photoSelect.add(new Option(photo.relativePath, photo.id));
  }
  if (state.status.photos.some((photo) => photo.id === selectedValue)) {
    elements.photoSelect.value = selectedValue;
  }

  renderMetrics(state.status);
  updateButtons();
}

function updateButtons() {
  elements.indexButton.disabled = state.busy;
  elements.modelSelect.disabled = state.busy;
  elements.profileSelect.disabled = state.busy;
  elements.searchButton.disabled =
    state.busy || !state.imageDataUrl || !state.status?.photoCount;
  elements.fullImageButton.disabled = !state.imageDataUrl;
  elements.threshold.disabled = state.busy;
  elements.indexButton.textContent = state.busy ? "Working…" : "Index photographs";
  elements.searchButton.textContent = state.busy ? "Working…" : "Find matches (up to 10)";
}

function fileToDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error || new Error("Unable to read image."));
    reader.readAsDataURL(file);
  });
}

async function blobToDataUrl(blob) {
  return fileToDataUrl(new File([blob], "query.jpg", { type: blob.type }));
}

async function loadQueryImage(dataUrl, sourceId) {
  state.imageDataUrl = dataUrl;
  state.sourceId = sourceId;
  state.region = null;
  state.drag = null;
  elements.cropBox.hidden = true;
  elements.queryImage.src = dataUrl;
  elements.cropStage.hidden = false;
  await elements.queryImage.decode();
  setStatus(elements.searchStatus, "Drag on the image to select a region, or search the full image.");
  updateButtons();
}

function clearRegion() {
  state.region = null;
  state.drag = null;
  elements.cropBox.hidden = true;
  applyQueryMode("full");
}

function normalizedPoint(event) {
  const bounds = elements.cropStage.getBoundingClientRect();
  return {
    x: Math.max(0, Math.min(bounds.width, event.clientX - bounds.left)) / bounds.width,
    y: Math.max(0, Math.min(bounds.height, event.clientY - bounds.top)) / bounds.height,
  };
}

function updateCropBox(region) {
  elements.cropBox.hidden = false;
  elements.cropBox.style.left = `${region.x * 100}%`;
  elements.cropBox.style.top = `${region.y * 100}%`;
  elements.cropBox.style.width = `${region.width * 100}%`;
  elements.cropBox.style.height = `${region.height * 100}%`;
}

elements.cropStage.addEventListener("pointerdown", (event) => {
  if (!state.imageDataUrl || state.busy || event.button !== 0) return;
  const point = normalizedPoint(event);
  state.drag = { start: point };
  elements.cropStage.setPointerCapture(event.pointerId);
  updateCropBox({ x: point.x, y: point.y, width: 0, height: 0 });
});

elements.cropStage.addEventListener("pointermove", (event) => {
  if (!state.drag) return;
  const point = normalizedPoint(event);
  const region = {
    x: Math.min(state.drag.start.x, point.x),
    y: Math.min(state.drag.start.y, point.y),
    width: Math.abs(point.x - state.drag.start.x),
    height: Math.abs(point.y - state.drag.start.y),
  };
  updateCropBox(region);
});

elements.cropStage.addEventListener("pointerup", (event) => {
  if (!state.drag) return;
  const point = normalizedPoint(event);
  const region = {
    x: Math.min(state.drag.start.x, point.x),
    y: Math.min(state.drag.start.y, point.y),
    width: Math.abs(point.x - state.drag.start.x),
    height: Math.abs(point.y - state.drag.start.y),
  };
  state.drag = null;

  if (region.width < 0.015 || region.height < 0.015) {
    clearRegion();
    setStatus(elements.searchStatus, "Selection was too small. Drag a larger rectangle.", "error");
    return;
  }

  state.region = region;
  updateCropBox(region);
  applyQueryMode("region");
  setStatus(elements.searchStatus, "Region selected. Run the search to compare it with full photographs.");
});

elements.fullImageButton.addEventListener("click", () => {
  clearRegion();
  setStatus(elements.searchStatus, "Using the full query image.");
});

elements.threshold.addEventListener("input", () => {
  state.manualThreshold = true;
  elements.thresholdValue.value = Number(elements.threshold.value).toFixed(4);
  elements.thresholdSource.textContent = thresholdSourceLabel("manual");
});

elements.queryFile.addEventListener("change", async () => {
  const file = elements.queryFile.files?.[0];
  if (!file) return;
  try {
    const dataUrl = await fileToDataUrl(file);
    elements.photoSelect.value = "";
    await loadQueryImage(dataUrl, null);
  } catch (error) {
    setStatus(elements.searchStatus, error.message, "error");
  }
});

elements.photoSelect.addEventListener("change", async () => {
  const id = elements.photoSelect.value;
  if (!id) return;
  try {
    const response = await fetch(`/api/photo/${id}`);
    if (!response.ok) throw new Error("Unable to load the selected photograph.");
    await loadQueryImage(await blobToDataUrl(await response.blob()), id);
  } catch (error) {
    setStatus(elements.searchStatus, error.message, "error");
  }
});

async function switchSelection() {
  if (state.busy) return;
  state.busy = true;
  updateButtons();
  setStatus(elements.indexStatus, "Switching visual model or processing profile…");

  try {
    const result = await requestJson("/api/model", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        modelId: elements.modelSelect.value,
        profileId: elements.profileSelect.value,
      }),
    });
    elements.results.replaceChildren();
    await refreshStatus();
    const empty = document.createElement("p");
    empty.className = "empty";
    empty.textContent = state.status.photoCount
      ? "Selection switched. Run the search again."
      : "Selection switched. Index the folder for this model/profile before searching.";
    elements.results.append(empty);
    setStatus(
      elements.indexStatus,
      `${result.activeModelLabel} · ${result.activeProfileLabel} active. Each profile uses its own embedding cache and mode thresholds.`,
      "success",
    );
  } catch (error) {
    setStatus(elements.indexStatus, error.message, "error");
    await refreshStatus();
  } finally {
    state.busy = false;
    updateButtons();
  }
}

elements.modelSelect.addEventListener("change", switchSelection);
elements.profileSelect.addEventListener("change", switchSelection);

elements.indexButton.addEventListener("click", async () => {
  if (!elements.directory.value.trim()) {
    setStatus(elements.indexStatus, "Enter a local directory path first.", "error");
    return;
  }

  state.busy = true;
  updateButtons();
  setStatus(
    elements.indexStatus,
    "Indexing. The first run may download the selected model and can take several minutes.",
  );

  try {
    const result = await requestJson("/api/index", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        directory: elements.directory.value.trim(),
        modelId: state.status.activeModelId,
        profileId: state.status.activeProfileId,
      }),
    });
    const failureText = result.failedCount ? `, ${result.failedCount} failed` : "";
    setStatus(
      elements.indexStatus,
      `Indexed ${result.indexedCount}/${result.totalFiles} in ${formatMs(result.durationMs)}. ` +
        `${result.cacheHits} cache hits, ${result.inferredCount} inferences${failureText}.`,
      "success",
    );
    await refreshStatus();
  } catch (error) {
    setStatus(elements.indexStatus, error.message, "error");
    await refreshStatus();
  } finally {
    state.busy = false;
    updateButtons();
  }
});

elements.searchButton.addEventListener("click", async () => {
  if (!state.imageDataUrl) return;
  state.busy = true;
  updateButtons();
  setStatus(elements.searchStatus, "Embedding the query and ranking photographs…");
  const startedAt = performance.now();

  try {
    const excludeId =
      elements.excludeSource.checked && state.sourceId ? state.sourceId : null;
    const minSimilarity = Number(elements.threshold.value);
    const payload = {
      image: state.imageDataUrl,
      region: state.region,
      excludeId,
      modelId: state.status.activeModelId,
      profileId: state.status.activeProfileId,
    };
    if (state.manualThreshold) payload.minSimilarity = minSimilarity;
    const result = await requestJson("/api/search", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const roundTripMs = performance.now() - startedAt;
    const appliedThreshold = result.minSimilarity;
    state.manualThreshold = result.thresholdSource === "manual";
    renderThreshold(appliedThreshold, result.thresholdSource);
    renderResults(
      result.results,
      appliedThreshold,
      `${state.status.activeModelLabel} · ${state.status.activeProfileLabel}`,
    );
    if (result.results.length === 0) {
      setStatus(
        elements.searchStatus,
        `No relevant photographs found at cosine similarity ≥ ${appliedThreshold.toFixed(4)}. ` +
          `Server ${formatMs(result.latencyMs)}.`,
        "success",
      );
    } else {
      setStatus(
        elements.searchStatus,
        `${result.results.length} match${result.results.length === 1 ? "" : "es"} · ` +
          `cosine ≥ ${appliedThreshold.toFixed(4)} · server ${formatMs(result.latencyMs)} · ` +
          `browser round trip ${formatMs(roundTripMs)}`,
        "success",
      );
    }
    await refreshStatus();
  } catch (error) {
    setStatus(elements.searchStatus, error.message, "error");
  } finally {
    state.busy = false;
    updateButtons();
  }
});

function renderResults(results, minSimilarity, modelLabel) {
  elements.results.replaceChildren();
  if (results.length === 0) {
    const empty = document.createElement("p");
    empty.className = "empty";
    empty.textContent =
      `No relevant photographs found. No result met the minimum cosine ` +
      `similarity of ${minSimilarity.toFixed(4)}. Try lowering the threshold.`;
    elements.results.append(empty);
    return;
  }

  for (const result of results) {
    const card = document.createElement("article");
    card.className = "result";

    const image = document.createElement("img");
    image.src = result.previewUrl;
    image.alt = result.photo.relativePath;
    image.loading = "lazy";

    const body = document.createElement("div");
    body.className = "result-body";
    const title = document.createElement("div");
    title.className = "result-title";
    const rank = document.createElement("strong");
    rank.textContent = `#${result.rank}`;
    const score = document.createElement("span");
    score.className = "score";
    score.textContent = result.score.toFixed(4);
    score.title = `Raw ${modelLabel} cosine similarity`;
    const path = document.createElement("p");
    path.className = "result-path";
    path.textContent = result.photo.relativePath;
    path.title = result.photo.relativePath;

    title.append(rank, score);
    body.append(title, path);
    card.append(image, body);
    elements.results.append(card);
  }
}

refreshStatus().catch((error) => {
  setStatus(elements.indexStatus, error.message, "error");
});
