/**
 * TV Connect without a database: the session store (rotation, 120 s expiry, single use, limits,
 * cleanup) and the TV's HTTP/SSE endpoints. Pairing with permissions: db/tv-connect.test.ts.
 */
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp } from "../src/app.js";
import { tvStore } from "../src/tv/routes.js";
import { TvStore, type TvSession, type TvSink } from "../src/tv/store.js";

const sink = () => {
  const s = { events: [] as [string, any][], pings: 0, closed: false, send: (e: string, d: unknown) => void s.events.push([e, d]), ping: () => void s.pings++, close: () => void (s.closed = true) };
  return s satisfies TvSink;
};

describe("TV session store", () => {
  let store: TvStore;
  const make = (ip = "a") => store.create(ip) as TvSession;
  beforeEach(() => {
    vi.useFakeTimers();
    store = new TvStore({ maxSessions: 3, maxPerIp: 2 });
  });
  afterEach(() => {
    store.clear();
    vi.useRealTimers();
  });

  it("gives six digits (leading zeros kept), unique among sessions", () => {
    const codes = [make("a"), make("a"), make("b")].map((s) => s.code);
    for (const c of codes) expect(c).toMatch(/^\d{6}$/);
    expect(new Set(codes).size).toBe(3);
  });

  it("rotates the code at 60 s without extending the session, and expires at 120 s", () => {
    const s = make();
    const first = s.code;
    const out = sink();
    store.attach(s.token, out);
    vi.advanceTimersByTime(60_000);
    expect(s.code).not.toBe(first);
    expect(store.view(s).expiresInMs).toBe(60_000);
    expect(store.claim({ code: first }, "/share/x")).toBe("invalid"); // the rotated code is dead
    const second = s.code;
    vi.advanceTimersByTime(60_000);
    expect(out.events.map((e) => e[0])).toEqual(["pairing-code", "pairing-code", "expired"]);
    expect(out.closed).toBe(true);
    expect([store.size, store.listeners]).toEqual([0, 0]);
    expect(store.claim({ code: second }, "/share/x")).toBe("invalid");
    expect(store.claim({ qr: s.qrToken }, "/share/x")).toBe("invalid");
    expect(vi.getTimerCount()).toBe(0); // no heartbeat or rotation left behind
  });

  it("pairs once, by code or QR, and tells only that TV", () => {
    const [a, b] = [make("a"), make("b")];
    const [outA, outB] = [sink(), sink()];
    store.attach(a.token, outA);
    store.attach(b.token, outB);
    expect(store.claim({ code: a.code }, "/share/race")).toBe("ok");
    expect(outA.events.at(-1)).toMatchObject(["paired", { url: "/share/race" }]);
    expect(outA.closed).toBe(true);
    expect(outB.events.map((e) => e[0])).toEqual(["pairing-code"]);
    expect(store.claim({ code: a.code }, "/share/other")).toBe("used");
    expect(store.claim({ qr: a.qrToken }, "/share/other")).toBe("used");
    expect(store.claim({ qr: b.qrToken }, "/share/second")).toBe("ok");
    expect(a.url).toBe("/share/race");
  });

  it("gives the link to a TV that reconnects after being paired while away", () => {
    const s = make();
    const detach = store.attach(s.token, sink())!;
    detach(); // the connection dropped
    store.claim({ code: s.code }, "/share/race");
    const back = sink();
    store.attach(s.token, back);
    expect(back.events).toMatchObject([["paired", { url: "/share/race" }]]);
  });

  it("keeps one connection per session and pings it every 30 s", () => {
    const s = make();
    const [first, second] = [sink(), sink()];
    store.attach(s.token, first);
    store.attach(s.token, second);
    expect(first.closed).toBe(true);
    expect(store.listeners).toBe(1);
    vi.advanceTimersByTime(30_000);
    expect([first.pings, second.pings]).toEqual([0, 1]);
  });

  it("is bounded: per address and in total, and frees the room when sessions expire", () => {
    make("a");
    make("a");
    expect(store.create("a")).toBe("per_ip");
    make("b");
    expect(store.create("c")).toBe("capacity");
    vi.advanceTimersByTime(120_000);
    expect(store.size).toBe(0);
    expect(typeof store.create("a")).toBe("object");
  });
});

describe("TV endpoints (no account, no database)", () => {
  let http: Server;
  let base = "";
  beforeAll(async () => {
    http = createServer(createApp());
    await new Promise<void>((r) => http.listen(0, "127.0.0.1", () => r()));
    base = `http://127.0.0.1:${(http.address() as AddressInfo).port}/api/v1/tv`;
  });
  afterAll(async () => {
    tvStore.clear();
    http.closeAllConnections();
    await new Promise((r) => http.close(r));
  });
  const json = async (path: string, init?: RequestInit) => {
    const r = await fetch(`${base}${path}`, init);
    return { status: r.status, body: (await r.json()) as any };
  };
  const create = () => json("/sessions", { method: "POST" });

  it("creates a session with code and QR, and reports its status", async () => {
    expect((await json("/config")).body).toEqual({ enabled: true });
    const made = await create();
    expect(made.status).toBe(201);
    expect(made.body).toMatchObject({ status: "WAITING", code: expect.stringMatching(/^\d{6}$/), qr: expect.stringMatching(/^data:image\/png;base64,/) });
    expect(made.body.expiresInMs).toBeGreaterThan(119_000);
    expect((await json(`/sessions/${made.body.token}/status`)).body).toMatchObject({ status: "WAITING", code: made.body.code });
    // Unknown (also: after an API restart) reads as expired.
    expect((await json("/sessions/nothing/status")).body).toEqual({ status: "EXPIRED" });
  });

  it("streams the code, then the link, then closes; the listener is released", async () => {
    const { token, code } = (await create()).body;
    const res = await fetch(`${base}/sessions/${token}/events`);
    expect(res.headers.get("content-type")).toContain("text/event-stream");
    expect(res.headers.get("x-accel-buffering")).toBe("no");
    const reader = res.body!.getReader();
    let text = "";
    const until = async (part: string) => {
      while (!text.includes(part)) {
        const chunk = await reader.read();
        if (chunk.done) return;
        text += new TextDecoder().decode(chunk.value);
      }
    };
    await until("pairing-code");
    expect(text).toContain(`"code":"${code}"`);
    expect(tvStore.claim({ code }, "/share/abc?view=tv")).toBe("ok");
    await until("\u0000"); // to the end
    expect(text).toContain("event: paired");
    expect(text).toContain("/share/abc?view=tv");
    expect(tvStore.listeners).toBe(0);
  });

  it("drops the listener when the TV leaves, and answers an unknown session with expired", async () => {
    const { token } = (await create()).body;
    const gone = new AbortController();
    const res = await fetch(`${base}/sessions/${token}/events`, { signal: gone.signal });
    await res.body!.getReader().read();
    expect(tvStore.listeners).toBe(1);
    gone.abort();
    await vi.waitFor(() => expect(tvStore.listeners).toBe(0));
    expect(await (await fetch(`${base}/sessions/nothing/events`)).text()).toContain("event: expired");
  });

  it("rejects a malformed pairing request before looking anything up", async () => {
    const send = (body: unknown) => json("/pair", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    const raceId = "472d3fa0-d2cd-47bf-8d79-7cba480fd0fc";
    for (const bad of [{ raceId }, { raceId, code: "12345" }, { raceId, code: "123456", url: "https://evil.example" }, { raceId: "x", code: "123456" }]) {
      expect((await send(bad)).status).toBe(400);
    }
  });
});
