import type { MemorySnapshot, SampleSummary } from "./types.js";

export function memorySnapshot(): MemorySnapshot {
  const usage = process.memoryUsage();
  const maxRss = process.resourceUsage().maxRSS;

  return {
    rssBytes: usage.rss,
    heapUsedBytes: usage.heapUsed,
    heapTotalBytes: usage.heapTotal,
    externalBytes: usage.external,
    arrayBuffersBytes: usage.arrayBuffers,
    maxRssBytes: maxRss > 0 ? maxRss * 1024 : null,
  };
}

export function observeMemory(peak: MemorySnapshot): MemorySnapshot {
  const current = memorySnapshot();
  if (current.rssBytes > peak.rssBytes) {
    peak.rssBytes = current.rssBytes;
    peak.heapUsedBytes = current.heapUsedBytes;
    peak.heapTotalBytes = current.heapTotalBytes;
    peak.externalBytes = current.externalBytes;
    peak.arrayBuffersBytes = current.arrayBuffersBytes;
    peak.maxRssBytes = current.maxRssBytes;
  }
  return current;
}

export function summarizeSamples(samples: number[]): SampleSummary {
  if (samples.length === 0) {
    return { count: 0, meanMs: 0, p50Ms: 0, p95Ms: 0 };
  }

  const sorted = [...samples].sort((a, b) => a - b);
  const total = sorted.reduce((sum, value) => sum + value, 0);
  const percentile = (fraction: number) =>
    sorted[Math.min(sorted.length - 1, Math.ceil(sorted.length * fraction) - 1)];

  return {
    count: sorted.length,
    meanMs: total / sorted.length,
    p50Ms: percentile(0.5),
    p95Ms: percentile(0.95),
  };
}
