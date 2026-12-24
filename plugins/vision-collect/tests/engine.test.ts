import { describe, expect, it } from "vitest";
import type { CrossingEvent, Feed, ObservationUpload, RaceState } from "../../../src/shared/collect/dataset";
import { annotationStatus } from "../../../src/shared/collect/dataset";
import { Collector, newSession, type CollectApi, type Session } from "../client/engine";
import { clockSample, DEFAULT_CONFIG, raceActivity, sanitizeConfig, selectWindow, type CollectConfig } from "../client/logic";
import { memoryStore, type CollectStore, type GapRecord } from "../client/store";

const T0 = Date.UTC(2026, 11, 23, 8, 0, 0);
const running = (heat = 1, startedAt = T0 - 60_000) => ({ heat, status: "running", startTime: "10:00", startedAt, finishedAt: null });
const state = (...waves: RaceState["waves"]): RaceState => ({ name: "Test", date: "2026-12-23", finalized: false, waves });
const failure = (status: number, code = "error") => Object.assign(new Error(code), { status, code });

/** The timing the scenarios below are written for (500 ms, 60 s). The shipped defaults have their own tests at the end. */
const SLOW: CollectConfig = { ...DEFAULT_CONFIG, intervalMs: 500, bufferSec: 60 };

/** A phone on a tripod with a fake clock, a fake camera and a fake server. */
function rig(options: { store?: CollectStore; session?: Session; config?: Partial<CollectConfig> } = {}) {
  let now = T0, ids = 0, seq = 0;
  const server = {
    online: true, race: state(running()), events: [] as CrossingEvent[], frames: new Map<string, number>(), observations: [] as ObservationUpload[],
    gaps: [] as GapRecord[], heartbeats: 0, registered: false, frameFailures: 0, freeMb: 5000 as number | null, offsetMs: 0, refuse: "", deleted: false, off: false,
  };
  const reach = () => { if (!server.online) throw failure(0, "offline"); };
  const api: CollectApi = {
    async feed(_race, after): Promise<Feed> {
      reach();
      if (server.off) throw failure(404, "not_found");
      const crossings = server.events.filter((e) => e.seq > after);
      return { serverTime: now + server.offsetMs, lastSeq: seq, more: false, crossings, cancelled: crossings.filter((e) => e.cancelled).map((e) => e.crossingId), race: server.race };
    },
    async heartbeat() { reach(); server.heartbeats++; server.registered = true; return { serverTime: now + server.offsetMs }; },
    async frame(f, blob) {
      reach();
      if (server.deleted) throw failure(410, "dataset_deleted");
      if (!server.registered) throw failure(409, "unknown_camera");
      if (server.frameFailures) { server.frameFailures--; throw failure(0, "offline"); }
      server.frames.set(f.id, blob.size);
    },
    async observations(_race, _camera, list) {
      reach();
      if (list.some((o) => o.crossingId === server.refuse)) throw failure(400, "invalid");
      server.observations.push(...list);
    },
    async gaps(_race, _camera, list) { reach(); server.gaps.push(...list); },
  };
  const store = options.store ?? memoryStore();
  const config = { ...SLOW, ...options.config };
  const session = options.session ?? newSession("cam-1", "race-1");
  let camera = true;
  const collector = new Collector({
    now: () => now, store, api, config: () => config, save: () => undefined, uuid: () => `id-${++ids}-${session.cameraId}-${now}`,
    shoot: async () => (camera ? { blob: new Blob([new Uint8Array(100_000)]), w: 1280, h: 720 } : null),
    sha256: async () => "0".repeat(64), freeMb: async () => server.freeMb,
  }, session);

  const crossing = (bib: number, at: number, patch: Partial<CrossingEvent> = {}) => {
    const event: CrossingEvent = { seq: ++seq, crossingId: `crossing-${bib}-${at}`, at, bib, riderUuid: `r${bib}`, wave: 1, lap: 1, judgeId: "judge", judgeDeviceId: "d", estimated: false, clockSuspect: false, cancelled: false, ...patch };
    server.events.push(event);
    return event;
  };
  /** Runs the page's timers for `ms`. */
  const run = async (ms: number) => {
    for (let t = 0; t < ms; t += config.intervalMs) {
      now += config.intervalMs;
      await collector.capture();
      if (t % 1000 === 0) { await collector.maintain(); await collector.upload(); }
      if (t % 3000 === 0) await collector.poll();
    }
  };
  const start = async () => {
    await collector.init();
    collector.go("front-left", "FRONT LEFT");
    await collector.heartbeat();
    await collector.poll();
  };
  return { collector, server, store, session, run, start, crossing, now: () => now, advance: (ms: number) => { now += ms; }, camera: (on: boolean) => { camera = on; } };
}

describe("window around a crossing", () => {
  const frames = Array.from({ length: 40 }, (_, i) => ({ id: `f${i}`, t: 1000 + i * 500 }));
  it("takes every picture from 5 s before to 2.5 s after the crossing time", () => {
    const s = selectWindow(frames, 1000 + 20 * 500 + 120, SLOW);
    expect(s.frames).toHaveLength(16);
    expect(s.frames[10]).toEqual({ frameId: "f20", offsetMs: -120 });
    expect([s.missingBefore, s.missingAfter]).toEqual([0, 0]);
  });
  it("takes nothing when the camera has no picture near that moment", () => {
    expect(selectWindow(frames, 100_000, SLOW).frames).toEqual([]);
    expect(selectWindow([], 1000, SLOW).frames).toEqual([]);
  });
  it("is the same stretch of time at any capture interval", () => {
    for (const intervalMs of [250, 500, 1000]) {
      const list = Array.from({ length: 80 }, (_, i) => ({ id: `f${i}`, t: i * intervalMs }));
      const s = selectWindow(list, 40 * intervalMs, { ...DEFAULT_CONFIG, intervalMs });
      expect([s.frames[0]!.offsetMs, s.frames.at(-1)!.offsetMs]).toEqual([-5000, intervalMs === 1000 ? 3000 : 2500]);
      expect([s.missingBefore, s.missingAfter]).toEqual([0, 0]);
    }
  });
  it("says how many pictures are short, but not for one of timer jitter", () => {
    const every = (ms: number) => Array.from({ length: 200 }, (_, i) => ({ id: `f${i}`, t: i * ms }));
    expect(selectWindow(every(262), 100 * 262, DEFAULT_CONFIG)).toMatchObject({ missingBefore: 0, missingAfter: 0 });
    const slow = selectWindow(every(400), 100 * 400, DEFAULT_CONFIG);
    expect([slow.missingBefore, slow.missingAfter]).toEqual([8, 4]);
    expect(selectWindow([], 1000, DEFAULT_CONFIG)).toMatchObject({ missingBefore: 20, missingAfter: 10 });
  });
  it("does not borrow frames from before a pause", () => {
    const gapped = [{ id: "old", t: 0 }, { id: "a", t: 100_000 }, { id: "b", t: 100_500 }];
    expect(selectWindow(gapped, 100_500, SLOW).frames.map((f) => f.frameId)).toEqual(["a", "b"]);
  });
});

describe("race lifecycle", () => {
  it("waits, collects while any wave runs (with a tail), and finishes", () => {
    const waiting = { heat: 2, status: "upcoming", startTime: "10:10", startedAt: null, finishedAt: null };
    const over = { heat: 1, status: "finished", startTime: "10:00", startedAt: T0, finishedAt: T0 + 1000 };
    expect(raceActivity(state(waiting), T0, DEFAULT_CONFIG, false)).toBe("waiting");
    expect(raceActivity(state(over, running(2)), T0 + 600_000, DEFAULT_CONFIG, false)).toBe("collecting");
    expect(raceActivity(state(over, waiting), T0 + 2000, DEFAULT_CONFIG, false)).toBe("collecting"); // last riders' after-frames
    expect(raceActivity(state(over, waiting), T0 + 600_000, DEFAULT_CONFIG, false)).toBe("waiting");
    expect(raceActivity(state(over), T0 + 600_000, DEFAULT_CONFIG, false)).toBe("finished");
  });
  it("offline past a scheduled start on race day: captures although the start was not heard", () => {
    const later = new Date(2026, 11, 23, 10, 5).getTime();
    const waiting = state({ heat: 1, status: "upcoming", startTime: "10:00", startedAt: null, finishedAt: null });
    expect(raceActivity(waiting, later, DEFAULT_CONFIG, false)).toBe("waiting");
    expect(raceActivity(waiting, later, DEFAULT_CONFIG, true)).toBe("collecting");
  });
  it("keeps parameters inside safe limits, and the clock sample uses the round trip", () => {
    expect(sanitizeConfig({ intervalMs: 1, bufferSec: 1e9, quality: "x" })).toMatchObject({ intervalMs: 200, bufferSec: 900, quality: 0.8 });
    expect(clockSample(1000, 1200, 6100)).toEqual({ offsetMs: 5000, rttMs: 200 });
  });
  it("labels stay candidates", () => {
    const base = { cancelled: false, originalBib: 5, currentBib: 5, estimated: false, clockSuspect: false, neighbours: 0 };
    expect(annotationStatus(base)).toBe("AUTO_LABELLED");
    expect(annotationStatus({ ...base, neighbours: 1 })).toBe("AMBIGUOUS");
    expect(annotationStatus({ ...base, currentBib: 6 })).toBe("CORRECTED");
    expect(annotationStatus({ ...base, cancelled: true, currentBib: 6 })).toBe("REJECTED");
  });
});

describe("collector", () => {
  it("does not store anything before GO or before the start", async () => {
    const r = rig();
    await r.collector.init();
    await r.run(3000);
    expect((await r.store.load()).frames).toHaveLength(0);
    r.server.race = state({ heat: 1, status: "upcoming", startTime: "10:00", startedAt: null, finishedAt: null });
    await r.start();
    await r.run(3000);
    expect((await r.store.load()).frames).toHaveLength(0);
  });

  it("drops unreferenced frames after the buffer and keeps a crossing's frames until uploaded", async () => {
    const r = rig();
    await r.start();
    await r.run(90_000);
    const held = (await r.store.load()).frames.length;
    expect(held).toBeGreaterThan(110);
    expect(held).toBeLessThan(135);
    r.crossing(12, r.now() - 20_000);
    await r.run(30_000);
    expect(r.server.observations).toHaveLength(1);
    expect(r.server.observations[0]!.frames).toHaveLength(16);
    expect(r.server.observations[0]!.reason).toBeNull();
    expect(r.server.frames.size).toBe(16);
    expect(r.session.images).toBe(16);
    const sequence = (await r.store.load()).frames.filter((f) => f.refs.length).map((f) => f.seq).sort((a, b) => a - b);
    expect(sequence[15]! - sequence[0]!).toBe(15); // consecutive captures, and later tools can tell
  });

  it("riders crossing together share pictures: each is stored and uploaded once", async () => {
    const r = rig();
    await r.start();
    await r.run(20_000);
    r.crossing(1, r.now() - 3000);
    r.crossing(2, r.now() - 2600);
    await r.run(30_000);
    expect(r.server.observations).toHaveLength(2);
    const referenced = r.server.observations.flatMap((o) => o.frames.map((f) => f.frameId));
    expect(r.server.frames.size).toBe(new Set(referenced).size);
    expect(r.server.frames.size).toBeLessThan(referenced.length);
  });

  it("the same notification twice adds nothing; a cancelled crossing is not counted", async () => {
    const r = rig();
    await r.start();
    await r.run(20_000);
    const c = r.crossing(7, r.now() - 2000);
    await r.run(3000);
    r.session.cursor = 0; // the server sends it again
    await r.run(30_000);
    expect(r.server.observations).toHaveLength(1);
    expect(r.collector.crossingCount()).toBe(1);
    r.server.events.push({ ...c, seq: 999, cancelled: true });
    r.session.cursor = 0;
    await r.collector.poll();
    expect(r.collector.crossingCount()).toBe(0);
    const reloaded = rig({ store: r.store, session: structuredClone(r.session) });
    await reloaded.collector.init();
    expect(reloaded.collector.crossingCount()).toBe(0);
  });

  it("uses the judge's time, not the arrival time, and reports a crossing that arrived too late", async () => {
    const r = rig();
    await r.start();
    await r.run(200_000);
    const late = r.crossing(3, r.now() - 40_000); // still in the buffer
    r.crossing(4, r.now() - 150_000); // left the buffer long ago
    await r.run(30_000);
    const byId = new Map(r.server.observations.map((o) => [o.crossingId, o]));
    expect(byId.get(late.crossingId)!.frames).toHaveLength(16);
    const missed = [...byId.values()].find((o) => o.crossingId !== late.crossingId)!;
    expect(missed).toMatchObject({ frames: [], reason: "expired", missingBefore: 10, missingAfter: 5 });
  });

  it("offline longer than the buffer: nothing is dropped, and missed events are reconciled afterwards", async () => {
    const r = rig();
    await r.start();
    await r.run(20_000);
    r.server.online = false;
    await r.run(10_000);
    const c = r.crossing(9, r.now());
    await r.run(240_000);
    expect(r.collector.offline).toBe(true);
    r.server.online = true;
    await r.run(120_000);
    expect(r.server.observations.find((o) => o.crossingId === c.crossingId)!.frames).toHaveLength(16);
    expect(r.server.frames.size).toBe(16);
    expect((await r.store.load()).frames.length).toBeLessThan(135); // the buffer is pruned again
  });

  it("an interrupted upload resumes after a reload, from local storage", async () => {
    const first = rig();
    await first.start();
    await first.run(20_000);
    first.crossing(5, first.now() - 2000);
    await first.collector.poll();
    first.server.online = false;
    await first.run(10_000);
    const second = rig({ store: first.store, session: structuredClone(first.session) });
    second.advance(first.now() - second.now() + 31_000);
    second.server.events.push(...first.server.events);
    await second.collector.init();
    expect(second.collector.pendingUploads()).toBeGreaterThan(0);
    second.server.frameFailures = 1;
    await second.run(60_000);
    expect(second.server.observations).toHaveLength(1);
    expect(second.server.frames.size).toBe(second.server.observations[0]!.frames.length);
    expect(second.collector.drained()).toBe(true);
    expect(second.server.gaps.some((g) => g.reason === "interrupted")).toBe(true);
  });

  it("at the storage limit the oldest buffer frames go and the loss is recorded; labelled frames stay", async () => {
    const r = rig({ config: { storageLimitMb: 100, bufferSec: 900 } });
    await r.start();
    await r.run(10_000);
    r.server.online = false;
    await r.run(700_000); // 1400 frames of 100 KB against a 100 MB limit
    const { frames, gaps } = await r.store.load();
    expect(frames.reduce((n, f) => n + f.size, 0)).toBeLessThan(101 * 1024 * 1024);
    expect(gaps.some((g) => g.reason === "evicted")).toBe(true);
    expect(r.collector.storageWarning).toBe(true);
  });

  it("follows the waves by itself and records a camera that stopped delivering", async () => {
    const r = rig();
    r.server.race = state({ heat: 1, status: "upcoming", startTime: "10:00", startedAt: null, finishedAt: null });
    await r.start();
    await r.run(5000);
    expect(r.session.framesCaptured).toBe(0);
    r.server.race = state(running(1, r.now()));
    await r.run(10_000);
    r.camera(false);
    await r.run(8000);
    r.camera(true);
    await r.run(8000);
    expect(r.server.gaps.map((g) => g.reason)).toContain("camera_lost");
    r.server.race = state({ heat: 1, status: "finished", startTime: "10:00", startedAt: T0, finishedAt: r.now() });
    await r.run(40_000);
    const captured = r.session.framesCaptured;
    await r.run(20_000);
    expect(r.session.framesCaptured).toBe(captured);
    expect(r.collector.activity()).toBe("finished");
  });

  it("a refused account stops collecting", async () => {
    const r = rig();
    await r.collector.init();
    r.collector.go("rear-right", "REAR RIGHT");
    r.server.online = false;
    await r.collector.poll();
    expect(r.collector.blocked).toBeNull(); // offline is not a refusal
    const refused = rig();
    await refused.collector.init();
    refused.collector.go("rear-right", "REAR RIGHT");
    (refused.collector as unknown as { deps: { api: CollectApi } }).deps.api.feed = async () => { throw failure(404); };
    await refused.collector.poll();
    expect(refused.collector.blocked).toBe("not_allowed");
    await refused.collector.capture();
    expect(refused.session.framesCaptured).toBe(0);
  });
});

describe("what a long race can throw at it", () => {
  it("Stop while offline: crossings read later still get their pictures", async () => {
    const r = rig();
    await r.start();
    await r.run(10_000);
    r.server.online = false;
    r.crossing(12, r.now() - 2000);
    await r.run(20_000);
    r.collector.stop();
    r.advance(30 * 60_000);
    r.server.online = true;
    await r.run(30_000);
    expect(r.server.observations).toHaveLength(1);
    expect(r.server.observations[0]!.frames).toHaveLength(16);
    expect(r.collector.drained()).toBe(true);
  });

  it("a record the server refuses is set aside and shown; the others still arrive", async () => {
    const r = rig();
    await r.start();
    await r.run(10_000);
    const bad = r.crossing(1, r.now() - 3000), good = r.crossing(2, r.now() - 2000);
    r.server.refuse = bad.crossingId;
    await r.run(40_000);
    expect(r.server.observations.map((o) => o.crossingId)).toEqual([good.crossingId]);
    expect(r.collector.failedCount()).toBe(1);
    r.server.refuse = "";
    await r.collector.retryFailed();
    await r.run(10_000);
    expect(r.server.observations).toHaveLength(2);
    expect(r.collector.failedCount()).toBe(0);
  });

  it("lets go of pictures of a dataset the owner deleted", async () => {
    const r = rig();
    await r.start();
    await r.run(10_000);
    r.server.deleted = true;
    r.crossing(3, r.now() - 2000);
    await r.run(30_000);
    expect(r.collector.pendingUploads()).toBe(0);
    expect(r.server.frames.size).toBe(0);
  });

  it("recovers by itself after the server refused it for a while", async () => {
    const r = rig();
    await r.start();
    await r.run(5000);
    r.server.off = true;
    await r.run(20_000);
    expect(r.collector.blocked).toBe("not_allowed");
    const kept = r.session.framesCaptured;
    await r.run(5000);
    expect(r.session.framesCaptured).toBeGreaterThan(kept);
    r.server.off = false;
    await r.run(70_000);
    expect(r.collector.blocked).toBe(null);
  });
});


describe("shipped defaults: 250 ms, 300 s", () => {
  const shipped = () => rig({ config: DEFAULT_CONFIG });

  it("overlapping windows refer to the same stored pictures: none is kept or sent twice", async () => {
    const r = shipped();
    await r.start();
    await r.run(20_000);
    const at = r.now() - 3000;
    r.crossing(1, at);
    r.crossing(2, at + 500);
    r.crossing(3, at + 2000);
    await r.run(60_000);
    expect(r.server.observations.map((o) => o.frames.length)).toEqual([31, 31, 31]);
    const ids = r.server.observations.flatMap((o) => o.frames.map((f) => f.frameId));
    expect(new Set(ids).size).toBe(39); // 93 references, 39 pictures
    expect(r.server.frames.size).toBe(39);
  });

  it("reports the capture rate it really achieves and the captures it missed", async () => {
    const r = shipped();
    await r.start();
    await r.run(10_000);
    expect(r.collector.fps()).toBeCloseTo(4, 1);
    expect(r.collector.missedFrames()).toBe(0);
    r.camera(false);
    await r.run(5000);
    expect(r.collector.fps()).toBe(0);
    expect(r.collector.missedFrames()).toBe(20);
  });

  it("captures 4 pictures a second and holds 5 minutes of them", async () => {
    expect([DEFAULT_CONFIG.intervalMs, DEFAULT_CONFIG.bufferSec]).toEqual([250, 300]);
    const r = shipped();
    await r.start();
    await r.run(420_000);
    const held = (await r.store.load()).frames.length;
    expect(held).toBeGreaterThan(1180);
    expect(held).toBeLessThan(1230);
    expect(r.session.framesCaptured).toBe(1680);
  });

  it("a judge offline for 4 minutes still gets the pictures; after 6 minutes the crossing is recorded as missed", async () => {
    const r = shipped();
    await r.start();
    await r.run(420_000);
    const late = r.crossing(3, r.now() - 240_000), tooLate = r.crossing(4, r.now() - 360_000);
    await r.run(30_000);
    const byId = new Map(r.server.observations.map((o) => [o.crossingId, o]));
    expect(byId.get(late.crossingId)).toMatchObject({ reason: null, missingBefore: 0, missingAfter: 0 });
    expect(byId.get(late.crossingId)!.frames).toHaveLength(31);
    expect(byId.get(tooLate.crossingId)).toMatchObject({ frames: [], reason: "expired" });
  });

  it("a camera offline for 10 minutes keeps everything and reconciles every crossing afterwards", async () => {
    const r = shipped();
    await r.start();
    await r.run(20_000);
    r.server.online = false;
    const missed = [];
    for (let i = 1; i <= 5; i++) { await r.run(120_000); missed.push(r.crossing(i, r.now() - 1000).crossingId); }
    r.server.online = true;
    await r.run(120_000);
    expect(r.server.observations.map((o) => o.crossingId).sort()).toEqual(missed.sort());
    expect(r.server.observations.every((o) => o.frames.length === 31)).toBe(true);
    expect(r.server.gaps).toHaveLength(0);
    expect(r.collector.drained()).toBe(true);
    expect((await r.store.load()).frames.length).toBeLessThan(1230);
  });
});

describe("full storage, slow phones and other trouble (second review)", () => {
  const frameCount = async (r: ReturnType<typeof rig>) => (await r.store.load()).frames.length;

  it("low phone storage gives back only what is missing, keeps the newest pictures and records one gap", async () => {
    const r = rig({ config: { bufferSec: 900 } });
    await r.start();
    await r.run(200_000); // 400 frames of 100 KB
    r.server.freeMb = 290; // 10 MB short, and the browser keeps saying so
    await r.run(20_000);
    expect(await frameCount(r)).toBeGreaterThan(300);
    const gaps = (await r.store.load()).gaps.filter((g) => g.reason === "evicted");
    expect(gaps).toHaveLength(1);
    expect(r.collector.storageFull).toBe(false);
  });

  it("a write that fails is shown, and eviction and upload go on", async () => {
    const store = memoryStore();
    const real = { add: store.addFrame, gap: store.putGap };
    const r = rig({ store, config: { storageLimitMb: 100, bufferSec: 900 } });
    await r.start();
    await r.run(100_000);
    r.crossing(1, r.now() - 3000);
    await r.collector.poll();
    store.addFrame = async () => { throw new Error("quota"); };
    store.putGap = async () => { throw new Error("quota"); };
    await r.run(30_000);
    expect(r.collector.storeFailed).toBe(true);
    expect(r.server.observations).toHaveLength(1);
    store.addFrame = real.add;
    store.putGap = real.gap;
    await r.run(2000);
    expect(r.collector.storeFailed).toBe(false);
  });

  it("opening another race keeps the first race's unread buffer", async () => {
    const store = memoryStore();
    const first = rig({ store });
    await first.start();
    await first.run(120_000);
    const before = await frameCount(first);
    const other = rig({ store, session: newSession("cam-1", "race-2") });
    other.advance(first.now() - other.now() + 600_000);
    await other.start();
    await other.run(5000);
    expect((await store.load()).frames.filter((f) => f.raceUuid === "race-1")).toHaveLength(before);
  });

  it("captures that never ran are counted as missing", async () => {
    const r = rig();
    await r.start();
    await r.run(10_000);
    r.advance(10_000); // the screen was locked
    await r.run(10_000);
    expect(r.session.framesExpected - r.session.framesCaptured).toBeGreaterThanOrEqual(19);
  });

  it("a camera that died just before Stop leaves a gap, and reports until everything arrived", async () => {
    const r = rig();
    await r.start();
    await r.run(10_000);
    r.camera(false);
    await r.run(10_000);
    r.collector.stop();
    await r.run(5000);
    expect(r.server.gaps.map((g) => g.reason)).toContain("camera_lost");
    const beats = r.server.heartbeats;
    await r.collector.heartbeat();
    await r.collector.heartbeat();
    expect(r.server.heartbeats).toBe(beats + 1);
  });

  it("a phone whose clock is 90 s wrong still matches the judge's time", async () => {
    const r = rig();
    r.server.offsetMs = 90_000;
    await r.start();
    await r.run(20_000);
    r.crossing(8, r.now() + 90_000 - 5000);
    await r.run(30_000);
    expect(r.server.observations[0]!.frames).toHaveLength(16);
    expect(Math.abs(r.server.observations[0]!.frames[10]!.offsetMs)).toBeLessThanOrEqual(500);
  });
});
