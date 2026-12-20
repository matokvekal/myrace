/**
 * Isolation of the simulator's app frame, installed BEFORE any app code is loaded:
 *   - localStorage / sessionStorage: every key gets the `sim:` prefix;
 *   - IndexedDB: every database name gets the `sim:` prefix (so the sync queue of the normal app
 *     cannot be reached, and nothing written here is ever in it);
 *   - files (OPFS): a private sub-folder;
 *   - network: only the app's own static files can be requested. No API, no socket, no other host.
 * If any storage cannot be isolated this throws, and the app must not be started.
 */
import { SIM_FILES_DIR, SIM_PREFIX } from "./keys";

/** A `Storage` that only sees (and only writes) keys under `prefix`. */
export function scopedStorage(real: Storage, prefix: string): Storage {
  const keys = () => {
    const out: string[] = [];
    for (let i = 0; i < real.length; i++) {
      const k = real.key(i);
      if (k?.startsWith(prefix)) out.push(k.slice(prefix.length));
    }
    return out;
  };
  return {
    get length() {
      return keys().length;
    },
    key: (i: number) => keys()[i] ?? null,
    getItem: (k: string) => real.getItem(prefix + k),
    setItem: (k: string, v: string) => real.setItem(prefix + k, v),
    removeItem: (k: string) => real.removeItem(prefix + k),
    clear: () => keys().forEach((k) => real.removeItem(prefix + k)),
  };
}

/** True for the only requests the simulator may make: reading this site's own static files. */
export function isAllowedRequest(url: string, method: string, base: string): boolean {
  const target = new URL(url, base);
  if (target.protocol === "data:" || target.protocol === "blob:") return true;
  if (method.toUpperCase() !== "GET" && method.toUpperCase() !== "HEAD") return false;
  if (target.origin !== new URL(base).origin) return false;
  return !/\/(api|socket\.io)(\/|$)/.test(target.pathname);
}

const blocked = (what: string) => new TypeError(`Training mode: ${what} is blocked`);

function isolateNetwork(win: Window & typeof globalThis): void {
  const realFetch = win.fetch.bind(win);
  win.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
    const url = input instanceof Request ? input.url : String(input);
    const method = init?.method ?? (input instanceof Request ? input.method : "GET");
    return isAllowedRequest(url, method, win.location.href) ? realFetch(input, init) : Promise.reject(blocked(url));
  };
  const realOpen = win.XMLHttpRequest.prototype.open;
  win.XMLHttpRequest.prototype.open = function (this: XMLHttpRequest, method: string, url: string | URL, ...rest: unknown[]) {
    if (!isAllowedRequest(String(url), method, win.location.href)) throw blocked(String(url));
    return (realOpen as (...a: unknown[]) => void).call(this, method, url, ...rest);
  } as typeof realOpen;
  const refuse = (what: string) =>
    function () {
      throw blocked(what);
    } as unknown;
  win.WebSocket = refuse("a socket") as typeof WebSocket;
  win.EventSource = refuse("an event stream") as typeof EventSource;
  win.navigator.sendBeacon = () => false;
}

function isolateDatabases(win: Window & typeof globalThis): void {
  const proto = win.IDBFactory.prototype;
  const { open, deleteDatabase } = proto;
  proto.open = function (this: IDBFactory, name: string, version?: number) {
    return version === undefined ? open.call(this, SIM_PREFIX + name) : open.call(this, SIM_PREFIX + name, version);
  };
  proto.deleteDatabase = function (this: IDBFactory, name: string) {
    return deleteDatabase.call(this, SIM_PREFIX + name);
  };
}

function isolateFiles(win: Window & typeof globalThis): void {
  const storage = win.navigator.storage;
  if (!storage?.getDirectory) return;
  const realRoot = storage.getDirectory.bind(storage);
  Object.defineProperty(storage, "getDirectory", {
    configurable: true,
    value: async () => (await realRoot()).getDirectoryHandle(SIM_FILES_DIR, { create: true }),
  });
}

/** Returns the REAL localStorage, for the one-way copy of display preferences. */
export function isolate(win: Window & typeof globalThis = window): { realLocal: Storage } {
  const realLocal = win.localStorage;
  const realSession = win.sessionStorage;
  const local = scopedStorage(realLocal, SIM_PREFIX);
  const session = scopedStorage(realSession, SIM_PREFIX);
  Object.defineProperty(win, "localStorage", { configurable: true, get: () => local });
  Object.defineProperty(win, "sessionStorage", { configurable: true, get: () => session });
  if (win.localStorage !== local || win.sessionStorage !== session) {
    throw new Error("Training mode: this browser cannot isolate storage");
  }
  isolateDatabases(win);
  isolateFiles(win);
  isolateNetwork(win);
  return { realLocal };
}
