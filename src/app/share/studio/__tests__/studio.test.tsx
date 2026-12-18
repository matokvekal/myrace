/** Broadcast Studio on the TV: protected moments, advertisements, Rider Spotlight, consent rules, playback totals. */
import React from "react";
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clampGuards, consentValid, DEFAULT_GUARDS, isMinor, placementAccepts, type BroadcastPayload } from "../../../../shared/broadcast/studio";
import { AdvertisingProvider } from "../../advertising/AdvertisingProvider";
import { staticSource, ADVERTISING_DISABLED } from "../../advertising/source";
import { DEFAULT_BROADCAST_CONFIG } from "../../broadcast/core/config";
import { buildSnapshot, type SnapshotInput } from "../../broadcast/core/snapshot";
import { simRace } from "../../broadcast/dev/simData";
import ModernBroadcast from "../../broadcast/modern/ModernBroadcast";
import { categoryKey, ridersByCategory, summarizeWaves } from "../../waves/activeWaves";
import { studioAdvertising } from "../adSource";
import { StudioContext, type StudioView } from "../context";
import { createPlayRecorder } from "../plays";
import { protection } from "../protection";
import { featuredRiders, profileSource } from "../spotlight";

const MIN = 60_000;

function input(mode: "live" | "before", change: (c: ReturnType<typeof simRace>["categories"][number]) => object = () => ({})): SnapshotInput {
  const d = simRace(2, "live", 3, Date.now());
  const categories = d.categories.map((c) => ({
    ...c,
    ...(mode === "live" ? { status: "running" as const, startedAt: Date.now() - 20 * MIN, finishedAt: null } : { status: null, startedAt: null, finishedAt: null, startTime: null }),
    ...change(c),
  }));
  const riders = mode === "live" ? d.riders : d.riders.map((r) => ({ ...r, raceStatus: undefined, status: undefined, lapsCounter: 0, lapsDetails: [], timeArrive: undefined }));
  const byCat = ridersByCategory(riders);
  return {
    race: { ...d.race, status: "running" } as SnapshotInput["race"],
    waves: summarizeWaves(categories, byCat),
    categories,
    ridersByCat: byCat,
    categoriesByKey: new Map(categories.map((c) => [categoryKey(c.name, c.subCategory), c])),
    approvals: new Map(),
    resultsApproval: null,
    clockOffsetMs: 0,
    freshness: "fresh",
    updatedAt: Date.now(),
  };
}
const check = (i: SnapshotInput) => protection(buildSnapshot(i, Date.now()), DEFAULT_GUARDS, Date.now());

const AD = { id: "11111111-1111-4111-8111-111111111111", name: "Bike shop", kind: "text" as const, text: "Visit the bike shop", placements: ["TV_FULLSCREEN" as const], durationSec: 10, minIntervalMin: null, startsOn: null, endsOn: null };
const payload = (over: Partial<BroadcastPayload["settings"] & object> = {}, riders: BroadcastPayload["riders"] = []): BroadcastPayload => ({
  rev: 1,
  stopped: false,
  settings: { leaders: false, selected: false, breakEveryMin: 5, spotlightEveryMin: 1, spotlightSec: 10, guards: DEFAULT_GUARDS, ...over },
  ads: [AD],
  riders,
});

describe("shared rules", () => {
  it("a minor or an unknown birth year needs a guardian", () => {
    const now = new Date("2026-12-04T00:00:00Z");
    expect(isMinor(2012, now)).toBe(true);
    expect(isMinor(null, now)).toBe(true);
    expect(isMinor(1990, now)).toBe(false);
    expect(consentValid({ consentAt: now, consentGuardian: false, birthYear: new Date().getFullYear() - 14 })).toBe(false);
    expect(consentValid({ consentAt: now, consentGuardian: true, birthYear: new Date().getFullYear() - 14 })).toBe(true);
    expect(consentValid({ consentAt: null, consentGuardian: true, birthYear: 1990 })).toBe(false);
  });

  it("protection can only be lengthened; placements accept only their types", () => {
    expect(clampGuards({ beforeMin: 0, afterGoMin: 99, finishSec: 90 })).toEqual({ beforeMin: 3, afterGoMin: 15, finishSec: 90 });
    expect(placementAccepts("TV_TICKER", "image")).toBe(false);
    expect(placementAccepts("TV_FULLSCREEN", "video")).toBe(true);
  });
});

describe("protected moments", () => {
  it("a quiet race in progress is not protected", () => expect(check(input("live"))).toBeNull());

  it("protects the minutes after a start and the seconds after a finish", () => {
    expect(check(input("live", () => ({ startedAt: Date.now() - MIN })))).toBe("just_started");
    expect(check(input("live", () => ({ status: "finished", finishedAt: Date.now() - 20_000 })))).toBe("just_finished");
  });

  it("protects an upcoming start, until it is clearly late", () => {
    const at = (offsetMin: number) => {
      const t = new Date(Date.now() + offsetMin * MIN);
      const il = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Jerusalem", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(t);
      const day = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jerusalem" }).format(t);
      const i = input("before", () => ({ startTime: il }));
      return check({ ...i, race: { ...i.race, date: day } });
    };
    vi.useFakeTimers({ now: new Date("2026-12-04T10:00:00Z") });
    try {
      expect(at(2)).toBe("start_soon");
      expect(at(10)).toBeNull();
      expect(at(-45)).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it("protects the final laps", () => {
    expect(check(input("live", (c) => ({ laps: 4, name: c.name })))).toBe("final_laps");
  });

  it("protects old data: never cover standings that may be outdated", () => {
    expect(check({ ...input("live"), freshness: "stale" })).toBe("stale");
  });
});

describe("Rider Spotlight riders", () => {
  it("running: the leaders; before the start: only the selected riders, in order", () => {
    const live = buildSnapshot(input("live"), Date.now());
    expect(featuredRiders(live, payload({ leaders: true }), false).map((s) => s.entry.position)).toEqual([1, 1]);
    expect(featuredRiders(live, payload({ selected: true }), false)).toEqual([]);

    const i = input("before");
    const riders = [...i.ridersByCat.values()][0];
    const links = [riders[1], riders[0]].map((r, n) => ({ riderUuid: r.uuid!, profileId: `p${n}`, selected: true, biography: `About ${n}`, achievements: [] }));
    const before = buildSnapshot(i, Date.now());
    const featured = featuredRiders(before, payload({ selected: true }, links), false);
    expect(featured.map((s) => s.entry.uuid)).toEqual([riders[1].uuid, riders[0].uuid]);
    expect(featured[0].upcoming).toBeTruthy();
    expect(profileSource(payload({}, links), () => null)(riders[1])?.biography).toBe("About 0");
    expect(featuredRiders(before, payload({ leaders: true }, links), false)).toEqual([]);
  });
});

describe("on screen", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    window.innerWidth = 1920;
    window.innerHeight = 1080;
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  const view = (i: SnapshotInput, studio: StudioView) => (
    <AdvertisingProvider source={staticSource(studioAdvertising(studio.payload) ?? ADVERTISING_DISABLED)} scope={{}}>
      <StudioContext.Provider value={studio}>
        <ModernBroadcast input={i} config={DEFAULT_BROADCAST_CONFIG} auto tab="live" overall={false} animation="static" spotlight={false} themeVars={{}} idle controls={null} />
      </StudioContext.Provider>
    </AdvertisingProvider>
  );
  const wait = async (ms: number) => {
    for (let t = 0; t < ms; t += 1000) await act(async () => void vi.advanceTimersByTime(1000));
  };

  it("airs a selected rider before the start, every N minutes, and records it", async () => {
    const i = input("before");
    const rider = [...i.ridersByCat.values()][0][0];
    const record = vi.fn();
    const links = [{ riderUuid: rider.uuid!, profileId: "profile-1", selected: true, biography: "Local climber", achievements: [] }];
    render(view(i, { payload: { ...payload({ selected: true }, links), ads: [] }, record }));
    await wait(30_000);
    expect(screen.queryByTestId("tv-spotlight")).toBeNull();
    let seen = false;
    for (let n = 0; n < 120 && !seen; n++) {
      await wait(1000);
      seen = !!screen.queryByTestId("tv-spotlight");
    }
    expect(seen).toBe(true);
    expect(screen.getByTestId("tv-spotlight").textContent).toMatch(/Rider to watch.*Local climber/);
    await wait(20_000);
    expect(screen.queryByTestId("tv-spotlight")).toBeNull();
    expect(record).toHaveBeenCalledWith("profile-1", "spotlight", expect.any(Number));
  });

  it("shows a Studio advertisement on request, but never over a protected moment", async () => {
    render(view(input("before"), { payload: payload(), force: "break" }));
    await wait(1000);
    expect(screen.getByTestId("ad-break").textContent).toMatch(/Visit the bike shop/);
    cleanup();
    render(view(input("live", () => ({ startedAt: Date.now() })), { payload: payload(), force: "break" }));
    await wait(1000);
    expect(screen.queryByTestId("ad-break")).toBeNull();
  });
});

describe("playback totals", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("adds up airings and sends them once", () => {
    const send = vi.fn((_url: string, _init: RequestInit) => Promise.resolve(new Response(null, { status: 204 })));
    vi.stubGlobal("fetch", send);
    const r = createPlayRecorder("token", "key");
    r.record("a", "break", 10);
    r.record("a", "break", 12);
    r.record("b", "spotlight", 8);
    r.flush();
    r.flush();
    r.close();
    expect(send).toHaveBeenCalledTimes(1);
    expect(JSON.parse(String(send.mock.calls[0][1].body)).plays).toEqual([
      { itemId: "a", placement: "break", plays: 2, seconds: 22 },
      { itemId: "b", placement: "spotlight", plays: 1, seconds: 8 },
    ]);
  });
});
