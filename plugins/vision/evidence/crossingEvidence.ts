/**
 * Photographic evidence for EVERY detected line crossing, kept on this phone (the plugin's own IndexedDB) unless the
 * organiser exports or, later, uploads it. Saved at the moment of the crossing, whatever happens to the number
 * (never read, read late, already registered by a judge). Fire and forget: callers never wait for it.
 *
 * Original timestamps: `crossingMs` is the capture time of the crossing, `crossingAtWall` the estimated wall clock.
 * A number read later only fills `bib*` / `models`; it never touches the crossing fields.
 */
import { DEFAULT_LIMITS, toDelete, type Limits } from "./retention";
import { zip } from "./zip";

const DB = "vision-evidence-v2", STORE = "crossings";
export interface ModelResult { bib: string | null; confidence: number; reads: number }
export interface CrossingEvidence {
  id: string;
  /** The race this crossing belongs to ("" when the harness runs outside a race). */
  raceId: string;
  sessionId: string;
  cameraId: string;
  cameraName: string;
  cameraRole: "front" | "rear";
  trackId: number;
  createdAt: number;
  crossingMs: number;
  crossingAtWall: number;
  uncertaintyMs: number;
  /** The crossing time was extrapolated (rider first seen at or past the line). */
  estimated: boolean;
  /** Rider (rider + bicycle) box at the crossing, picture coordinates. */
  riderBox: { x: number; y: number; w: number; h: number };
  crossingFrame: Blob | null;
  crossingFrameAtMs: number | null;
  bib: string | null;
  confidence: number | null;
  /** Per recognition model (key = model + strategy), so two models on one camera stay separate. */
  models: Record<string, ModelResult>;
  sizeBytes: number;
}

const done = <T>(r: IDBRequest<T>) => new Promise<T>((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
let opened: Promise<IDBDatabase> | null = null;
const db = () => (opened ??= (() => {
  const r = indexedDB.open(DB, 1);
  r.onupgradeneeded = () => r.result.createObjectStore(STORE, { keyPath: "id" }).createIndex("createdAt", "createdAt");
  return done(r);
})());

export const limits = {
  get(): Limits { try { return { ...DEFAULT_LIMITS, ...JSON.parse(localStorage.getItem("vision.evidenceLimits") ?? "{}") }; } catch { return DEFAULT_LIMITS; } },
  set(l: Limits): void { localStorage.setItem("vision.evidenceLimits", JSON.stringify(l)); },
};
const size = (e: CrossingEvidence) => (e.crossingFrame?.size ?? 0) + 1200;

export async function saveCrossing(e: Omit<CrossingEvidence, "sizeBytes">): Promise<void> {
  const full: CrossingEvidence = { ...e, sizeBytes: 0 };
  full.sizeBytes = size(full);
  await done((await db()).transaction(STORE, "readwrite").objectStore(STORE).put(full));
  await prune();
}

/** Adds the number and the confidence. Never changes a crossing field, never replaces a stored value with an empty one. */
export async function updateCrossing(id: string, patch: Partial<Pick<CrossingEvidence, "bib" | "confidence" | "models">>): Promise<void> {
  const store = (await db()).transaction(STORE, "readwrite").objectStore(STORE);
  const row = (await done(store.get(id))) as CrossingEvidence | undefined;
  if (!row) return; // already pruned
  const known = Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== null && v !== undefined));
  Object.assign(row, known, { models: { ...row.models, ...(patch.models ?? {}) } });
  row.sizeBytes = size(row);
  await done(store.put(row));
}

export async function listCrossings(): Promise<CrossingEvidence[]> {
  return ((await done((await db()).transaction(STORE).objectStore(STORE).getAll())) as CrossingEvidence[]).sort((a, b) => a.crossingMs - b.crossingMs);
}
export async function usage(): Promise<{ count: number; bytes: number }> {
  const all = await listCrossings();
  return { count: all.length, bytes: all.reduce((s, r) => s + r.sizeBytes, 0) };
}
export async function prune(now = Date.now()): Promise<number> {
  const all = await listCrossings();
  const gone = toDelete(all, limits.get(), now);
  if (!gone.length) return 0;
  const store = (await db()).transaction(STORE, "readwrite").objectStore(STORE);
  for (const id of gone) store.delete(id);
  return gone.length;
}
export async function clearCrossings(): Promise<void> {
  await done((await db()).transaction(STORE, "readwrite").objectStore(STORE).clear());
}

/** Post-race export: one ZIP with manifest.json and the pictures. Contains real rider information: handle it as such. */
export async function exportCrossings(): Promise<Blob> {
  const all = await listCrossings();
  const files: { name: string; data: Blob | string }[] = [];
  const manifest = all.map((e, i) => {
    const base = `${String(i + 1).padStart(3, "0")}-${e.cameraName.replace(/[^\w-]+/g, "_")}-track${e.trackId}`;
    if (e.crossingFrame) files.push({ name: `${base}-crossing.jpg`, data: e.crossingFrame });
    const { crossingFrame, ...rest } = e;
    return { ...rest, crossingFrameFile: e.crossingFrame ? `${base}-crossing.jpg` : null };
  });
  files.unshift({ name: "manifest.json", data: JSON.stringify({ format: "vision-evidence/1", exportedAt: new Date().toISOString(), note: "Contains real rider information and photographs. Keep it private.", crossings: manifest }, null, 2) });
  return zip(files);
}

/** One stored photo, on demand: a judge asks for it by crossing id. Null = not on this phone (never saved, or already cleaned up). */
export async function getCrossingPhoto(id: string): Promise<{ photo: Blob; bib: string | null; crossingAtWall: number; raceId: string } | null> {
  const row = (await done((await db()).transaction(STORE).objectStore(STORE).get(id))) as CrossingEvidence | undefined;
  return row?.crossingFrame ? { photo: row.crossingFrame, bib: row.bib, crossingAtWall: row.crossingAtWall, raceId: row.raceId } : null;
}
