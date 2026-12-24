/**
 * The collector's own local storage: a separate IndexedDB database, never the race database. Picture bytes are in their own
 * object store and are read one at a time (to upload); only small records are held in memory.
 * IndexedDB rather than OPFS: metadata and bytes commit together, and it works in every mobile browser we support.
 */
import type { Gap, ObservationUpload } from "../../../src/shared/collect/dataset";

export interface FrameRecord {
  id: string;
  raceUuid: string;
  cameraId: string;
  /** Capture number of this camera and the interval then in use: a gap in `seq` means frames between were not kept. */
  seq: number;
  intervalMs: number;
  clockRttMs: number;
  /** Capture time on the server clock. */
  t: number;
  clockOffsetMs: number;
  w: number;
  h: number;
  size: number;
  sha256: string;
  /** Crossings that use this frame. Empty = only in the rolling buffer. */
  refs: string[];
  uploaded: boolean;
  /** Refused by the server for good: kept out of the queue. */
  failed?: boolean;
}

export interface CrossingRecord {
  key: string; // `${raceUuid}:${cameraId}:${crossingId}`
  crossingId: string;
  raceUuid: string;
  cameraId: string;
  at: number;
  done: boolean; // the window is closed
  sent: boolean; // the server has the observation
  observation: ObservationUpload | null;
  /** The judge undid it: kept (the pictures are real), not counted. */
  cancelled?: boolean;
  /** The server will not take this record. */
  refused?: boolean;
}

export interface GapRecord extends Gap { raceUuid: string; cameraId: string; sent: boolean; refused?: boolean }

export interface CollectStore {
  load(): Promise<{ frames: FrameRecord[]; crossings: CrossingRecord[]; gaps: GapRecord[] }>;
  addFrame(f: FrameRecord, blob: Blob): Promise<void>;
  putFrame(f: FrameRecord): Promise<void>;
  blob(id: string): Promise<Blob | null>;
  dropBlob(id: string): Promise<void>;
  deleteFrames(ids: string[]): Promise<void>;
  putCrossing(c: CrossingRecord): Promise<void>;
  putGap(g: GapRecord): Promise<void>;
}

export const COLLECT_DB = "commissaireCollect";

const done = (t: IDBTransaction) => new Promise<void>((resolve, reject) => {
  t.oncomplete = () => resolve();
  t.onabort = () => reject(t.error ?? new Error("storage failed"));
  t.onerror = () => reject(t.error ?? new Error("storage failed"));
});
const result = <T,>(r: IDBRequest<T>) => new Promise<T>((resolve, reject) => { r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error); });

export async function openStore(factory: IDBFactory = indexedDB): Promise<CollectStore> {
  // Some phones close the connection behind the app's back (after a long time in the background): open it again.
  let db: IDBDatabase | null = null;
  const connect = async (): Promise<IDBDatabase> => {
    if (db) return db;
    const open = factory.open(COLLECT_DB, 1);
    open.onupgradeneeded = () => {
      const d = open.result;
      d.createObjectStore("frames", { keyPath: "id" });
      d.createObjectStore("blobs");
      d.createObjectStore("crossings", { keyPath: "key" });
      d.createObjectStore("gaps", { keyPath: "id" });
    };
    const d = await result(open);
    d.onclose = () => { if (db === d) db = null; };
    d.onversionchange = () => { d.close(); if (db === d) db = null; };
    return (db = d);
  };
  /** `use` runs at once on the new transaction, before it can deactivate. */
  const transaction = async <T,>(stores: string[], mode: IDBTransactionMode, use: (t: IDBTransaction) => T): Promise<{ t: IDBTransaction; out: T }> => {
    let t: IDBTransaction;
    try {
      t = (await connect()).transaction(stores, mode);
    } catch {
      db = null;
      t = (await connect()).transaction(stores, mode);
    }
    return { t, out: use(t) };
  };
  const write = async (stores: string[], fn: (t: IDBTransaction) => void) => done((await transaction(stores, "readwrite", fn)).t);
  const read = async <T,>(name: string, fn: (s: IDBObjectStore) => IDBRequest) =>
    (await transaction([name], "readonly", (t) => result(fn(t.objectStore(name)) as IDBRequest<T>))).out;
  const all = <T,>(name: string) => read<T[]>(name, (s) => s.getAll());
  await connect();
  return {
    async load() {
      const [frames, crossings, gaps] = await Promise.all([all<FrameRecord>("frames"), all<CrossingRecord>("crossings"), all<GapRecord>("gaps")]);
      return { frames, crossings, gaps };
    },
    // The bytes as an ArrayBuffer: stored the same way by every browser.
    async addFrame(f, blob) {
      const bytes = await blob.arrayBuffer();
      await write(["frames", "blobs"], (t) => { t.objectStore("frames").put(f); t.objectStore("blobs").put(bytes, f.id); });
    },
    putFrame: (f) => write(["frames"], (t) => t.objectStore("frames").put(f)),
    async blob(id) {
      const v = await read<ArrayBuffer | undefined>("blobs", (s) => s.get(id));
      return v ? new Blob([v], { type: "image/jpeg" }) : null;
    },
    dropBlob: (id) => write(["blobs"], (t) => t.objectStore("blobs").delete(id)),
    deleteFrames: (ids) => write(["frames", "blobs"], (t) => { for (const id of ids) { t.objectStore("frames").delete(id); t.objectStore("blobs").delete(id); } }),
    putCrossing: (c) => write(["crossings"], (t) => t.objectStore("crossings").put(c)),
    putGap: (g) => write(["gaps"], (t) => t.objectStore("gaps").put(g)),
  };
}

/** For tests and for a browser that refuses IndexedDB (nothing survives a reload). */
export function memoryStore(): CollectStore {
  const frames = new Map<string, FrameRecord>(), blobs = new Map<string, Blob>(), crossings = new Map<string, CrossingRecord>(), gaps = new Map<string, GapRecord>();
  const copy = <T,>(v: T): T => structuredClone(v);
  return {
    load: async () => ({ frames: [...frames.values()].map(copy), crossings: [...crossings.values()].map(copy), gaps: [...gaps.values()].map(copy) }),
    addFrame: async (f, b) => { frames.set(f.id, copy(f)); blobs.set(f.id, b); },
    putFrame: async (f) => { frames.set(f.id, copy(f)); },
    blob: async (id) => blobs.get(id) ?? null,
    dropBlob: async (id) => { blobs.delete(id); },
    deleteFrames: async (ids) => { for (const id of ids) { frames.delete(id); blobs.delete(id); } },
    putCrossing: async (c) => { crossings.set(c.key, copy(c)); },
    putGap: async (g) => { gaps.set(g.id, copy(g)); },
  };
}
