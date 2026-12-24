/**
 * Model and runtime files, downloaded once per asset release and then served from the Cache API.
 *
 * Why not the browser's own HTTP cache: in production the files are fetched through a ticket in the URL
 * (/api/v1/vision/assets/<ticket>/models/...). A new ticket is a new URL, so every time CAMERA was opened the
 * same 30 MB were downloaded again. The cache key here is the asset RELEASE version plus the file's relative
 * path; the ticket is not part of it. A new release (new version) is a new cache; older ones are deleted.
 *
 * Download and initialization are measured separately: `prefetch` (main thread, before the workers start)
 * reports what was fetched and what came from the cache; the workers then only read the cache and report
 * their own initialization time.
 */
export interface LoadStats {
  /** Wall time spent fetching files that were not cached yet. 0 when everything was cached. */
  downloadMs: number;
  /** Wall time spent reading cached files. */
  cacheReadMs: number;
  downloadedBytes: number;
  cachedBytes: number;
  downloadedFiles: number;
  cachedFiles: number;
}
export const emptyStats = (): LoadStats => ({ downloadMs: 0, cacheReadMs: 0, downloadedBytes: 0, cachedBytes: 0, downloadedFiles: 0, cachedFiles: 0 });

const PREFIX = "vision-assets-";
/** Any previous cache name from earlier builds is removed too. */
const LEGACY = ["vision-models-v2"];
const ORIGIN = "https://vision-assets.invalid/";

const safeVersion = (v: string | null | undefined): string => (v && /^[A-Za-z0-9._-]{1,40}$/.test(v) ? v : "unversioned");
/** The URL the cache is keyed by: release version and relative path only. Never the ticket, never the host. */
export const cacheKey = (version: string | null | undefined, rel: string): string => `${ORIGIN}${safeVersion(version)}/${rel.replace(/^\/+/, "")}`;
export const cacheName = (version: string | null | undefined): string => `${PREFIX}${safeVersion(version)}`;

const hasCache = (): boolean => typeof caches !== "undefined";

/** Deletes caches of other releases (best effort). */
export async function dropOldCaches(version: string | null | undefined): Promise<void> {
  if (!hasCache()) return;
  const keep = cacheName(version);
  const names = await caches.keys().catch(() => [] as string[]);
  await Promise.all(names.filter((n) => (n.startsWith(PREFIX) && n !== keep) || LEGACY.includes(n)).map((n) => caches.delete(n).catch(() => false)));
}

const isHtml = (res: Response) => res.headers.get("content-type")?.includes("text/html");

/** One file: from the cache when present, else fetched and stored. Updates `stats` when given. */
export async function loadAsset(assetsUrl: string, version: string | null | undefined, rel: string, stats?: LoadStats): Promise<ArrayBuffer> {
  const cache = hasCache() ? await caches.open(cacheName(version)).catch(() => null) : null;
  const key = cacheKey(version, rel);
  const t0 = performance.now();
  const hit = await cache?.match(key).catch(() => undefined);
  if (hit) {
    const buf = await hit.arrayBuffer();
    if (stats) { stats.cacheReadMs += performance.now() - t0; stats.cachedBytes += buf.byteLength; stats.cachedFiles++; }
    return buf;
  }
  const res = await fetch(`${assetsUrl}${rel}`);
  // A dev or SPA server answers a missing file with its HTML page and status 200: never keep that.
  if (!res.ok || isHtml(res)) throw new Error(`Model file not found (${res.status}): ${rel}. Run "npm run assets" in plugins/vision.`);
  const copy = res.clone();
  const buf = await res.arrayBuffer();
  if (stats) { stats.downloadMs += performance.now() - t0; stats.downloadedBytes += buf.byteLength; stats.downloadedFiles++; }
  // Stored only when it arrived whole: a truncated body must never be served later.
  const expected = Number(copy.headers.get("content-length"));
  if (!expected || expected === buf.byteLength) await cache?.put(key, new Response(buf, { headers: { "content-type": copy.headers.get("content-type") ?? "application/octet-stream" } })).catch(() => undefined);
  return buf;
}

/**
 * Makes sure every listed file is in the cache, in parallel, and reports the download time on its own.
 * Called by the page before the workers start, so the workers' own time is pure initialization.
 */
export async function prefetch(assetsUrl: string, version: string | null | undefined, files: string[]): Promise<LoadStats> {
  const stats = emptyStats();
  if (!hasCache()) return stats;
  await dropOldCaches(version);
  const cache = await caches.open(cacheName(version)).catch(() => null);
  if (!cache) return stats;
  const t0 = performance.now();
  const missing: string[] = [];
  for (const rel of new Set(files)) {
    if (await cache.match(cacheKey(version, rel)).catch(() => undefined)) stats.cachedFiles++;
    else missing.push(rel);
  }
  await Promise.all(missing.map(async (rel) => {
    const one = emptyStats();
    await loadAsset(assetsUrl, version, rel, one);
    stats.downloadedBytes += one.downloadedBytes; stats.downloadedFiles += one.downloadedFiles;
  }));
  if (missing.length) stats.downloadMs = performance.now() - t0;
  return stats;
}

/** The files one recognition setup needs, and nothing else (unused models are never fetched or initialised). */
export function filesFor(opts: { modelSetDet: string; modelSetRec: string; objects: "off" | "yolox-nano" | "yolox-tiny"; wasmRuntime: boolean }): string[] {
  const list = [`models/${opts.modelSetDet}/inference.onnx`, `models/${opts.modelSetRec}/inference.onnx`, `models/${opts.modelSetRec}/dict.json`];
  if (opts.objects !== "off") list.push(`models/${opts.objects}/inference.onnx`);
  if (opts.wasmRuntime) list.push("ort/ort-wasm-simd-threaded.wasm");
  return list;
}

/** A blob URL for a cached runtime file, so ONNX Runtime does not download it again. Null when it cannot be had. */
export async function runtimeBlobUrl(assetsUrl: string, version: string | null | undefined, rel: string, stats?: LoadStats): Promise<string | null> {
  try {
    const buf = await loadAsset(assetsUrl, version, rel, stats);
    return URL.createObjectURL(new Blob([buf], { type: "application/wasm" }));
  } catch { return null; }
}
