/**
 * The private dataset store: plain files under VISION_COLLECT_DIR, outside the web root and outside the database. No route serves
 * a picture by URL; the only way out is the authorised export. Layout: docs/vision-collect/VISION-COLLECT-DATASET-SPEC.md.
 *
 *   <root>/.deleted/<raceUuid>.json   (when a dataset was deleted: phones may not bring older data back)
 *   <root>/<raceUuid>/race.json
 *   <root>/<raceUuid>/<cameraId>/camera.json
 *   <root>/<raceUuid>/<cameraId>/frames/<frameId>.jpg + .json   (the .json is written last: it marks a complete frame)
 *   <root>/<raceUuid>/<cameraId>/annotations/<crossingId>.json
 *   <root>/<raceUuid>/<cameraId>/gaps/<gapId>.json
 */
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, renameSync, statSync, writeFileSync } from "node:fs";
import { mkdir, readdir, readFile, rename, rm, stat, statfs, writeFile } from "node:fs/promises";
import path from "node:path";
import { CAMERA_LIVE_MS, DATASET_SCHEMA, type CameraStats, type CrossingEvent, type FrameRef, type Gap, type MissReason } from "../../../src/shared/collect/dataset.js";
import { env } from "../config/env.js";
import { ApiError } from "../lib/core.js";
import { serverRoot } from "../lib/paths.js";

const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Every path segment that comes from a request passes here: an id, nothing that can climb out. */
export function safeId(v: unknown): string {
  if (typeof v !== "string" || !ID.test(v)) throw new ApiError(400, "invalid", "Invalid id");
  return v.toLowerCase();
}

export interface CameraFile { cameraId: string; userId: string; name: string; position: string; stats: CameraStats; firstSeenAt: string; lastSeenAt: string }
export interface FrameFile { frameId: string; seq: number; intervalMs: number; capturedAt: number; clockOffsetMs: number; clockRttMs: number; width: number; height: number; bytes: number; sha256: string; receivedAt: string }
export interface AnnotationFile {
  crossing: CrossingEvent; // as it was when the pictures were first uploaded: the original judge label, never rewritten
  frames: FrameRef[];
  missingBefore: number;
  missingAfter: number;
  reason: MissReason | null;
  clockOffsetMs: number;
  clockRttMs: number;
  uploadedAt: string;
}

const root = () => path.resolve(env.VISION_COLLECT_DIR);
export const raceDir = (race: string) => path.join(root(), safeId(race));
export const cameraDir = (race: string, camera: string) => path.join(raceDir(race), safeId(camera));

const readJsonSync = <T>(file: string): T | null => { try { return JSON.parse(readFileSync(file, "utf8")) as T; } catch { return null; } };
export const readJson = async <T>(file: string): Promise<T | null> => { try { return JSON.parse(await readFile(file, "utf8")) as T; } catch { return null; } };

let tmp = 0;
async function writeAtomic(file: string, data: string | Buffer): Promise<void> {
  const part = `${file}.${process.pid}.${++tmp}.part`;
  await writeFile(part, data);
  await rename(part, file);
}

export const listDirs = async (dir: string): Promise<string[]> => {
  try { return (await readdir(dir, { withFileTypes: true })).filter((e) => e.isDirectory() && ID.test(e.name)).map((e) => e.name); } catch { return []; }
};
export const listJson = async <T>(dir: string): Promise<T[]> => {
  let names: string[];
  try { names = (await readdir(dir)).filter((n) => n.endsWith(".json")).sort(); } catch { return []; }
  const out: T[] = [];
  for (let i = 0; i < names.length; i += 64) {
    for (const v of await Promise.all(names.slice(i, i + 64).map((n) => readJson<T>(path.join(dir, n))))) if (v) out.push(v);
  }
  return out;
};

// ---- cameras -------------------------------------------------------------------------------------------------------

export function camera(race: string, cameraId: string): CameraFile | null {
  return readJsonSync<CameraFile>(path.join(cameraDir(race, cameraId), "camera.json"));
}

/** The camera that may write here: registered, and by this user. */
export function ownCamera(race: string, cameraId: string, userId: string): CameraFile {
  const c = camera(race, cameraId);
  if (!c || c.userId !== userId) throw new ApiError(409, "unknown_camera", "This camera has not registered for this race");
  return c;
}

/**
 * Registers or refreshes a camera. At most VISION_COLLECT_MAX_CAMERAS connected at once per race; each has its own id, so two
 * phones on the same account never replace each other. Synchronous on purpose: two heartbeats cannot both take the last place.
 */
export function heartbeat(race: string, raceName: { name: string; date: string | null }, userId: string, b: { cameraId: string; name: string; position: string; stats: CameraStats }): CameraFile {
  const id = safeId(b.cameraId), dir = cameraDir(race, id), file = path.join(dir, "camera.json");
  const mine = readJsonSync<CameraFile>(file);
  if (mine && mine.userId !== userId) throw new ApiError(409, "camera_taken", "This camera id belongs to another user");
  const now = Date.now();
  let others = 0;
  if (existsSync(raceDir(race))) {
    for (const name of readdirSync(raceDir(race))) {
      if (name === id || !ID.test(name)) continue;
      const c = readJsonSync<CameraFile>(path.join(raceDir(race), name, "camera.json"));
      if (c && c.stats.phase !== "stopped" && now - Date.parse(c.lastSeenAt) < CAMERA_LIVE_MS) others++;
    }
  }
  // A stopped camera that is still sending does not hold one of the places.
  if (b.stats.phase !== "stopped" && others >= env.VISION_COLLECT_MAX_CAMERAS) throw new ApiError(409, "camera_limit", `At most ${env.VISION_COLLECT_MAX_CAMERAS} cameras can be connected at once`);
  for (const sub of ["frames", "annotations", "gaps"]) mkdirSync(path.join(dir, sub), { recursive: true });
  writeFileSync(path.join(raceDir(race), "race.json"), JSON.stringify({ schema: DATASET_SCHEMA, raceId: safeId(race), ...raceName }));
  const next: CameraFile = { cameraId: id, userId, name: b.name, position: b.position, stats: { ...mine?.stats, ...b.stats }, firstSeenAt: mine?.firstSeenAt ?? new Date(now).toISOString(), lastSeenAt: new Date(now).toISOString() };
  writeFileSync(`${file}.part`, JSON.stringify(next));
  renameSync(`${file}.part`, file);
  return next;
}

// ---- frames --------------------------------------------------------------------------------------------------------

let used: number | null = null; // bytes of pictures stored, counted once and then kept up to date
let counting: Promise<number> | null = null; // one walk over the files, however many uploads are waiting for it
function usedBytes(): Promise<number> {
  if (used !== null) return Promise.resolve(used);
  return (counting ??= (async () => {
    let n = 0;
    for (const race of await listDirs(root())) for (const cam of await listDirs(raceDir(race)))
      for (const f of await listJson<FrameFile>(path.join(cameraDir(race, cam), "frames"))) n += f.bytes;
    return (used = n);
  })().finally(() => { counting = null; }));
}

const inside = (dir: string, parent: string) => {
  const rel = path.relative(parent, dir);
  return !rel.startsWith("..") && !path.isAbsolute(rel);
};
/** Through any links, as far as the path exists. */
function real(dir: string): string {
  try { return realpathSync(dir); } catch {
    const up = path.dirname(dir);
    return up === dir ? dir : path.join(real(up), path.basename(dir));
  }
}
/**
 * Why this folder would not keep the pictures, or null. A deployment replaces (and later deletes) the release folder, so the
 * dataset must be an absolute path outside it.
 */
export function unsafeDir(dir: string, release = path.dirname(serverRoot())): string | null {
  if (!path.isAbsolute(dir)) return "VISION_COLLECT_DIR must be an absolute path";
  if (inside(real(dir), real(release))) return "VISION_COLLECT_DIR is inside the release folder: a deployment would lose the pictures";
  return null;
}

/** At start-up: the folder exists, is private to the server's user, and can be written. Returns what is wrong, or null. */
export async function checkStorage(): Promise<string | null> {
  const bad = unsafeDir(env.VISION_COLLECT_DIR);
  if (bad) return bad;
  try {
    await mkdir(root(), { recursive: true, mode: 0o700 });
    const probe = path.join(root(), `.write-check-${process.pid}`);
    await writeFile(probe, "ok");
    await rm(probe);
    return null;
  } catch (e) {
    return `VISION_COLLECT_DIR cannot be written: ${(e as Error).message}`;
  }
}

export async function storageInfo(): Promise<{ dir: string; usedMb: number; quotaMb: number; freeDiskMb: number | null; minFreeMb: number }> {
  const s = await statfs(root()).catch(() => null);
  const mb = (n: number) => Math.round(n / 1024 / 1024);
  return { dir: root(), usedMb: mb(await usedBytes()), quotaMb: env.VISION_COLLECT_QUOTA_MB, freeDiskMb: s ? mb(s.bavail * s.bsize) : null, minFreeMb: env.VISION_COLLECT_MIN_FREE_MB };
}

/** The pictures share the server's disk with the API and the database: refuse long before it fills. */
async function assertRoom(bytes: number): Promise<void> {
  const bad = unsafeDir(env.VISION_COLLECT_DIR);
  if (bad) throw new ApiError(507, "storage_full", bad);
  const full = () => new ApiError(507, "storage_full", "Dataset storage is full");
  if ((await usedBytes()) + bytes > env.VISION_COLLECT_QUOTA_MB * 1024 * 1024) throw full();
  const s = await statfs(root()).catch(() => null);
  if (s && s.bavail * s.bsize < env.VISION_COLLECT_MIN_FREE_MB * 1024 * 1024) throw full();
}

/** Idempotent: the same frame again is accepted and changes nothing; different bytes under the same id are refused. */
export async function saveFrame(race: string, cameraId: string, meta: Omit<FrameFile, "bytes" | "receivedAt">, body: Buffer): Promise<FrameFile> {
  if (body.length < 4 || body[0] !== 0xff || body[1] !== 0xd8 || body[2] !== 0xff) throw new ApiError(400, "invalid", "Not a JPEG picture");
  if (createHash("sha256").update(body).digest("hex") !== meta.sha256) throw new ApiError(400, "checksum", "The picture does not match its checksum");
  const base = path.join(cameraDir(race, cameraId), "frames", safeId(meta.frameId));
  const existing = await readJson<FrameFile>(`${base}.json`);
  if (existing) {
    if (existing.sha256 !== meta.sha256) throw new ApiError(409, "frame_conflict", "A different picture already has this id");
    return existing;
  }
  await mkdir(path.dirname(base), { recursive: true });
  await assertRoom(body.length);
  await writeAtomic(`${base}.jpg`, body);
  // Confirmed only after reading it back: the phone deletes its copy on this answer.
  if (createHash("sha256").update(await readFile(`${base}.jpg`)).digest("hex") !== meta.sha256) throw new ApiError(500, "write_failed", "The picture was not stored correctly");
  const record: FrameFile = { ...meta, bytes: body.length, receivedAt: new Date().toISOString() };
  await writeAtomic(`${base}.json`, JSON.stringify(record));
  if (used !== null) used += body.length;
  return record;
}

export const hasFrame = (race: string, cameraId: string, frameId: string) =>
  existsSync(path.join(cameraDir(race, cameraId), "frames", `${safeId(frameId)}.json`));
export const framePath = (race: string, cameraId: string, frameId: string) => path.join(cameraDir(race, cameraId), "frames", `${safeId(frameId)}.jpg`);

// ---- annotations and gaps ------------------------------------------------------------------------------------------

/** A retry adds nothing and never removes a picture; the original label stays as first stored. */
export async function saveAnnotation(race: string, cameraId: string, a: AnnotationFile): Promise<void> {
  const file = path.join(cameraDir(race, cameraId), "annotations", `${safeId(a.crossing.crossingId)}.json`);
  const before = await readJson<AnnotationFile>(file);
  if (before) {
    const have = new Set(a.frames.map((f) => f.frameId));
    a = { ...a, crossing: before.crossing, frames: [...a.frames, ...before.frames.filter((f) => !have.has(f.frameId))], uploadedAt: before.uploadedAt };
    if (a.frames.length) a.reason = a.reason === "partial" ? "partial" : null;
  }
  a.frames.sort((x, y) => x.offsetMs - y.offsetMs);
  await writeAtomic(file, JSON.stringify(a));
}

export async function saveGap(race: string, cameraId: string, gap: Gap): Promise<void> {
  await writeAtomic(path.join(cameraDir(race, cameraId), "gaps", `${safeId(gap.id)}.json`), JSON.stringify(gap));
}

// ---- deletion and retention ----------------------------------------------------------------------------------------

const tombstone = (race: string) => path.join(root(), ".deleted", `${safeId(race)}.json`);
/** Anything recorded up to this moment was deleted by the owner (0 = never deleted). */
export const deletedAt = (race: string): number => readJsonSync<{ deletedAt: number }>(tombstone(race))?.deletedAt ?? 0;

export async function deleteDataset(race: string): Promise<boolean> {
  const dir = raceDir(race);
  if (!existsSync(dir)) return false;
  await mkdir(path.join(root(), ".deleted"), { recursive: true });
  await writeAtomic(tombstone(race), JSON.stringify({ deletedAt: Date.now() }));
  await rm(dir, { recursive: true, force: true });
  used = null;
  return true;
}

/** Deletes datasets nothing has touched for VISION_COLLECT_RETENTION_DAYS (0 = keep until deleted). Returns their ids. */
export async function sweepExpired(now = Date.now()): Promise<string[]> {
  if (!env.VISION_COLLECT_ENABLED || !env.VISION_COLLECT_RETENTION_DAYS) return [];
  const limit = now - env.VISION_COLLECT_RETENTION_DAYS * 86_400_000;
  const gone: string[] = [];
  for (const race of await listDirs(root())) {
    const times = [statSync(raceDir(race)).mtimeMs];
    for (const cam of await listDirs(raceDir(race))) {
      const c = camera(race, cam);
      if (c) times.push(Date.parse(c.lastSeenAt));
      times.push((await stat(path.join(cameraDir(race, cam), "frames")).catch(() => ({ mtimeMs: 0 }))).mtimeMs);
    }
    if (Math.max(...times) < limit) { await deleteDataset(race); gone.push(race); }
  }
  return gone;
}
