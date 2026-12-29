/**
 * public/sw.js: account data is never cached or answered from a cache (regression:
 * v2 served a cached /api/v1/me of the previous account on a shared phone).
 * Runs the real file against a fake service-worker global.
 */
import { describe, it, expect, beforeEach, vi } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const SRC = readFileSync(resolve(__dirname, "../../../../../public/sw.js"), "utf8");
const ORIGIN = "https://commissaire.us";

type Listener = (e: unknown) => void;
let listeners: Record<string, Listener>;
let store: Map<string, Map<string, Response>>;
let skipWaiting: ReturnType<typeof vi.fn>;

function fakeCaches() {
  const open = async (name: string) => {
    if (!store.has(name)) store.set(name, new Map());
    const m = store.get(name)!;
    const key = (r: Request | string) => (typeof r === "string" ? new URL(r, ORIGIN).href : new URL(r.url, ORIGIN).href);
    return {
      keys: async () => [...m.keys()].map((u) => new Request(u)),
      match: async (r: Request | string) => m.get(key(r))?.clone(),
      put: async (r: Request | string, res: Response) => void m.set(key(r), res),
      delete: async (r: Request | string) => m.delete(key(r)),
      add: async (u: string) => void m.set(key(u), new Response("shell")),
      addAll: async (list: string[]) => list.forEach((u) => m.set(key(u), new Response("shell"))),
    };
  };
  return {
    open,
    keys: async () => [...store.keys()],
    delete: async (n: string) => store.delete(n),
    match: async (r: Request | string) => {
      for (const n of store.keys()) {
        const hit = await (await open(n)).match(r);
        if (hit) return hit;
      }
      return undefined;
    },
  };
}

/** Node's Request refuses relative URLs; a worker's does not. */
class FakeRequest {
  url: string;
  constructor(u: string) { this.url = new URL(u, ORIGIN).href; }
}

async function lifecycle(type: "install" | "activate"): Promise<void> {
  let done: Promise<unknown> = Promise.resolve();
  listeners[type]({ waitUntil: (p: Promise<unknown>) => (done = p) });
  await done;
}

function boot() {
  listeners = {};
  skipWaiting = vi.fn();
  const self = {
    location: { origin: ORIGIN },
    addEventListener: (t: string, l: Listener) => (listeners[t] = l),
    skipWaiting,
    clients: { claim: vi.fn(async () => {}) },
  };
  new Function("self", "caches", "fetch", "Request", SRC)(self, fakeCaches(), (globalThis as { fetch: typeof fetch }).fetch, FakeRequest);
}

async function dispatchFetch(url: string, mode: RequestMode = "cors"): Promise<Response | null> {
  // `as` keeps TS from narrowing to `null`: it's assigned inside the respondWith callback.
  let responded = null as Promise<Response> | null;
  const request = { url, method: "GET", mode } as unknown as Request;
  listeners.fetch({ request, respondWith: (p: Promise<Response>) => (responded = p) });
  return responded ? await responded : null;
}

beforeEach(() => {
  store = new Map();
  vi.stubGlobal("fetch", vi.fn(async () => {
    const r = new Response('net <script src="/assets/index-new.js"></script>', { status: 200 });
    Object.defineProperty(r, "type", { value: "basic" });
    return r;
  }));
  boot();
});

describe("service worker: account data", () => {
  it("never answers /api/* or /socket.io/* (the browser goes to the network)", async () => {
    store.set("commissire-v10", new Map([[`${ORIGIN}/api/v1/me`, new Response('{"email":"other@x"}')]]));
    expect(await dispatchFetch(`${ORIGIN}/api/v1/me`)).toBeNull();
    expect(await dispatchFetch(`${ORIGIN}/api/v1/races`)).toBeNull();
    expect(await dispatchFetch(`${ORIGIN}/socket.io/?EIO=4&transport=polling`)).toBeNull();
  });

  it("static assets are still cached (offline app shell)", async () => {
    const r = await dispatchFetch(`${ORIGIN}/assets/index-abc.js`);
    expect(await r!.text()).toContain("net");
    await new Promise((res) => setTimeout(res, 0));
    expect(store.get("commissire-v10")!.has(`${ORIGIN}/assets/index-abc.js`)).toBe(true);
  });

  it("drops the previous cache's API responses on activate, keeping its static files", async () => {
    store.set("commissire-v5", new Map([
      [`${ORIGIN}/api/v1/me`, new Response("giladdlv")],
      [`${ORIGIN}/api/v1/races/x/snapshot`, new Response("private")],
      [`${ORIGIN}/assets/old-chunk.js`, new Response("old")],
    ]));
    await lifecycle("install");
    await lifecycle("activate");
    expect(store.has("commissire-v5")).toBe(false);
    const now = [...store.get("commissire-v10")!.keys()];
    expect(now).toContain(`${ORIGIN}/assets/old-chunk.js`);
    expect(now.some((u) => u.includes("/api/"))).toBe(false);
  });
});

describe("service worker: updates", () => {
  it("a new version waits for Update now", async () => {
    store.set("commissire-v9", new Map());
    await lifecycle("install");
    expect(skipWaiting).not.toHaveBeenCalled();
    listeners.message({ data: { type: "SKIP_WAITING" } });
    expect(skipWaiting).toHaveBeenCalledOnce();
  });

  it("still replaces a v1 / v2 worker at once (it answered the API from its cache)", async () => {
    store.set("commissire-v2", new Map());
    await lifecycle("install");
    expect(skipWaiting).toHaveBeenCalled();
  });

  it("caches the start-up files named by the new index.html", async () => {
    await lifecycle("install");
    expect([...store.get("commissire-v10")!.keys()]).toContain(`${ORIGIN}/assets/index-new.js`);
  });

  it("a failed download fails the install and keeps the running cache", async () => {
    store.set("commissire-v9", new Map([[`${ORIGIN}/index.html`, new Response("running")]]));
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("offline"); }));
    boot();
    await expect(lifecycle("install")).rejects.toThrow("offline");
    expect([...store.keys()]).toEqual(["commissire-v9"]);
  });

  it("translations come from the network, not from the copy an update carried over", async () => {
    const url = `${ORIGIN}/locales/he/common.json`;
    store.set("commissire-v10", new Map([[url, new Response("stale")]]));
    expect(await (await dispatchFetch(url))!.text()).toContain("net");
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("offline"); }));
    boot();
    expect(await (await dispatchFetch(url))!.text()).toContain("net");
  });
});
