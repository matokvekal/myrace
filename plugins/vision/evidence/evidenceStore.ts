/**
 * Evidence frames stay on this device, in the plugin's OWN IndexedDB (never the core's database).
 * One JPEG of the scanning zone per passage or unconfirmed plate; the oldest are dropped above `KEEP`.
 */
const DB = "vision-evidence";
const STORE = "frames";
export const KEEP = 300;

export interface Evidence { eventId: string; bib: string | null; atSec: number; savedAt: number; frame: Blob }

const done = <T>(r: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });

let opened: Promise<IDBDatabase> | null = null;
function db(): Promise<IDBDatabase> {
  return (opened ??= (() => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE, { keyPath: "eventId" }).createIndex("savedAt", "savedAt");
    return done(r);
  })());
}

export async function saveEvidence(e: Evidence): Promise<void> {
  const store = (await db()).transaction(STORE, "readwrite").objectStore(STORE);
  store.put(e);
  let extra = (await done(store.count())) - KEEP;
  if (extra <= 0) return;
  store.index("savedAt").openKeyCursor().onsuccess = (event) => {
    const cursor = (event.target as IDBRequest<IDBCursor | null>).result;
    if (!cursor || extra-- <= 0) return;
    store.delete(cursor.primaryKey);
    cursor.continue();
  };
}

export const countEvidence = async (): Promise<number> => done((await db()).transaction(STORE).objectStore(STORE).count());

export async function clearEvidence(): Promise<void> {
  await done((await db()).transaction(STORE, "readwrite").objectStore(STORE).clear());
}
