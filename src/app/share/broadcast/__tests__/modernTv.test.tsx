/**
 * Modern Race TV: density limits, pagination, page-complete rotation, settings, race story (laps, changes, battles),
 * verified-only ticker facts, partner zones. Rankings come from the shared LIVE rule; nothing here ranks riders.
 */
import React from "react";
import { act, cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { categoryKey, ridersByCategory, summarizeWaves } from "../../waves/activeWaves";
import { AdvertisingProvider } from "../../advertising/AdvertisingProvider";
import { staticSource, ADVERTISING_DISABLED } from "../../advertising/source";
import { buildSnapshot, type SnapshotInput } from "../core/snapshot";
import { stepMs } from "../core/engine";
import { configFor, resolveSettings } from "../settings";
import { DEFAULT_BROADCAST_CONFIG } from "../core/config";
import { simRace, type SimPhase } from "../dev/simData";
import { livePanels } from "../model/livePanels";
import ModernBroadcast from "../modern/ModernBroadcast";
import { MAX_ROWS, panelsPerPage, planShell, rowPlan } from "../modern/shell";
import { scenePages } from "../modern/pages";
import { findBattle, finalLapRiders, lapContext, rankChanges } from "../modern/story";
import { modernTicker } from "../modern/tickerItems";
import { fitLine, fitStack } from "../modern/nameFit";
import { rundownWindow } from "../modern/Sidebar";
import type { LiveEntry } from "../../live/liveRanking";

const input = (cats: number, phase: SimPhase = "live", step = 3): SnapshotInput => {
  const d = simRace(cats, phase, step, Date.now());
  const byCat = ridersByCategory(d.riders);
  return {
    race: d.race,
    waves: summarizeWaves(d.categories, byCat),
    categories: d.categories,
    ridersByCat: byCat,
    categoriesByKey: new Map(d.categories.map((c) => [categoryKey(c.name, c.subCategory), c])),
    approvals: d.approvals,
    resultsApproval: null,
    clockOffsetMs: 0,
    freshness: "fresh",
    updatedAt: Date.now(),
  };
};
const snap = (i: SnapshotInput) => buildSnapshot(i, Date.now());
const SCREENS: [number, number][] = [[1920, 1080], [3840, 2160], [1280, 800], [1024, 768], [800, 1280]];

describe("density limits", () => {
  it("never more than 3 categories per page or 6 riders per category, on any screen", () => {
    for (const [w, h] of SCREENS) {
      for (const strip of [false, true]) {
        const s = planShell(w, h, strip);
        for (const count of [1, 3, 6, 9]) expect(panelsPerPage(count, s)).toBeLessThanOrEqual(3);
        expect(rowPlan(5000, s, 40).rows).toBe(MAX_ROWS);
      }
    }
  });

  it("9 categories paginate as 3 + 3 + 3 and the whole field is never paged", () => {
    const pages = scenePages("liveStandings", snap(input(9)), planShell(1920, 1080, true));
    expect(pages.map((p) => (p.kind === "live" ? p.panels.length : 0))).toEqual([3, 3, 3]);
    const results = scenePages("finalResults", snap(input(9, "finished")), planShell(1920, 1080));
    expect(results.map((p) => (p.kind === "results" ? p.categories.length : 0))).toEqual([3, 3, 3]);
  });

  it("the partner strip takes its room before the leaderboard is measured", () => {
    expect(planShell(1920, 1080, true).stageH).toBeLessThan(planShell(1920, 1080, false).stageH);
  });

  it("long names shrink or use initials; the surname is never cut", () => {
    expect(fitLine("Tamar Alexander", "Rosenberg-Feldman", 200, 24).text).toBe("T. A. Rosenberg-Feldman");
    expect(fitStack("Noam", "Vaknin", 200, 23)).toMatchObject({ surname: "Vaknin", size: 23, wrap: false, given: "Noam" });
    expect(fitStack("A", "Rosenberg-Feldman", 90, 23).wrap).toBe(true);
  });
});

describe("rotation", () => {
  it("a paged scene airs every page for at least its page time, never less than its own dwell in total", () => {
    expect(stepMs("finalResults", DEFAULT_BROADCAST_CONFIG, { count: 13, ms: 6000 })).toBe(6000);
    expect(stepMs("liveStandings", DEFAULT_BROADCAST_CONFIG, { count: 2, ms: 10_000 })).toBe(12_500);
    expect(stepMs("raceOverview", DEFAULT_BROADCAST_CONFIG, undefined)).toBe(DEFAULT_BROADCAST_CONFIG.dwellMs.raceOverview);
  });

  it("the rundown window keeps the active step in view and follows the real order", () => {
    expect(rundownWindow(3, 2, 4)).toEqual([0, 1, 2]);
    expect(rundownWindow(9, 0, 4)).toEqual([8, 0, 1, 2]);
  });
});

describe("settings: layout, theme and animation are independent", () => {
  it("defaults to Classic; the link wins over this device; unknown values fall back", () => {
    expect(resolveSettings({}, {})).toMatchObject({ layout: "classic", theme: "default", animation: "smooth", spotlight: false });
    expect(resolveSettings({}, { layout: "modern", theme: "outdoor", animation: "dynamic" })).toMatchObject({ layout: "modern", theme: "outdoor", animation: "dynamic" });
    expect(resolveSettings({ layout: "classic", animation: "static" }, { layout: "modern", animation: "dynamic" })).toMatchObject({ layout: "classic", animation: "static" });
    expect(resolveSettings({ animation: "wild", theme: "nope" }, {})).toMatchObject({ animation: "smooth", theme: "default" });
  });

  it("transitions off sets the Modern durations to zero without touching the page times", () => {
    const c = configFor({ theme: "premium", pace: "normal", transitions: false });
    expect(c.transitionMs).toBe(0);
    expect(c.motion.pageTransitionMs).toBe(0);
    expect(c.motion.pageMs).toBe(DEFAULT_BROADCAST_CONFIG.motion.pageMs);
  });
});

const entry = (uuid: string, position: number, over: Partial<LiveEntry> = {}): LiveEntry =>
  ({ uuid, position, laps: 3, totalLaps: 6, elapsedMs: position * 10_000, group: "racing", finished: false, rider: { uuid, timeArrive: String(position), lapsCounter: 3 }, ...over }) as unknown as LiveEntry;
const none = new Set<string>();

describe("race story", () => {
  it("marks a new leader and a podium change; nothing when the order is unchanged", () => {
    const before = [entry("a", 1), entry("b", 2), entry("c", 3), entry("d", 4)];
    expect(rankChanges(before, before, 6, none, none).size).toBe(0);
    const after = [entry("b", 1, { rider: { uuid: "b", timeArrive: "x" } }), entry("a", 2), entry("d", 3, { rider: { uuid: "d", timeArrive: "y" } }), entry("c", 4)];
    const marks = rankChanges(before, after, 6, none, none);
    expect(marks.get("b")).toMatchObject({ delta: 1, badge: "NEW LEADER", important: true });
    expect(marks.get("d")).toMatchObject({ delta: 1, badge: "PODIUM CHANGE" });
    // reveal order: lower places first, the leader last
    expect(marks.get("b")!.order).toBeGreaterThan(marks.get("d")!.order);
  });

  it("battles come only from small gaps on the same lap", () => {
    expect(findBattle([entry("a", 1, { elapsedMs: 1000 }), entry("b", 2, { elapsedMs: 3000 })])).toMatchObject({ kind: "first", ms: 2000 });
    expect(findBattle([entry("a", 1, { elapsedMs: 1000 }), entry("b", 2, { elapsedMs: 3000, laps: 2 })])).toBeNull();
    const field = [entry("a", 1, { elapsedMs: 0 }), entry("b", 2, { elapsedMs: 12_000 })];
    expect(findBattle(field, new Map([["a>b", 18_000]]))).toMatchObject({ kind: "closing" });
    expect(findBattle(field, new Map([["a>b", 13_000]]))).toBeNull();
  });

  it("lap context from the leader; final lap uses the official flag rule", () => {
    expect(lapContext({ laps: 6 }, [entry("a", 1, { laps: 2 })], none)).toMatchObject({ state: "racing", label: "Lap 3 / 6" });
    expect(lapContext({ laps: 6 }, [entry("a", 1, { laps: 5 })], none)).toMatchObject({ state: "final", label: "Final lap 6 / 6" });
    const live = input(1, "live", 6); // 7 of 8 laps done
    const panel = livePanels(live.waves, live.categoriesByKey)[0];
    const final = finalLapRiders(live.categories, live.ridersByCat, true);
    expect(final.has(panel.ranking[0].uuid)).toBe(true);
  });
});

describe("ticker facts", () => {
  it("adds lap updates, and winners only for APPROVED categories", () => {
    const running = modernTicker(snap(input(3)), DEFAULT_BROADCAST_CONFIG);
    expect(running.some((i) => i.id.startsWith("lap-") && /Lap 5 \/ 8/.test(i.text))).toBe(true);
    expect(running.some((i) => i.id.startsWith("win-"))).toBe(false);
    const done = modernTicker(snap(input(3, "finished")), DEFAULT_BROADCAST_CONFIG);
    expect(done.filter((i) => i.id.startsWith("win-"))).toHaveLength(2); // the third category is not approved
  });
});

describe("Modern TV on screen", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    window.innerWidth = 1920;
    window.innerHeight = 1080;
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });
  const view = (i: SnapshotInput, animation: "static" | "smooth" | "dynamic", source = staticSource(ADVERTISING_DISABLED)) => (
    <AdvertisingProvider source={source} scope={{}}>
      <ModernBroadcast input={i} config={DEFAULT_BROADCAST_CONFIG} auto={false} tab="live" overall={false} animation={animation} spotlight={false} themeVars={{}} idle controls={null} />
    </AdvertisingProvider>
  );

  it("3 panels × 6 riders; the three zones: side (race facts without partners), no strip, ticker", () => {
    render(view(input(9), "smooth"));
    const panels = screen.getAllByTestId("tv-cat-panel");
    expect(panels).toHaveLength(3);
    for (const p of panels) expect(within(p).getAllByTestId("tv-cat-row")).toHaveLength(6);
    expect(screen.getByTestId("tv-race-facts")).toBeTruthy();
    expect(screen.queryByTestId("ad-TV_PARTNER_STRIP")).toBeNull();
    expect(screen.getByTestId("tv-marquee").textContent).toMatch(/Lap update/);
    expect(screen.getByTestId("tv-view").getAttribute("data-animation")).toBe("smooth");
  });

  it("configured partners fill the side zone and the strip", async () => {
    const source = staticSource({
      ...ADVERTISING_DISABLED,
      enabled: true,
      campaigns: [{ id: "f", advertiser: "F", partnerType: "federation", scope: { kind: "global" }, placements: ["TV_SIDE", "TV_PARTNER_STRIP"], creatives: [{ id: "t", kind: "text", text: "Test Federation" }] }],
    });
    render(view(input(3), "smooth", source));
    await act(async () => {});
    expect(screen.getByTestId("ad-TV_SIDE").textContent).toMatch(/Federation partner.*Test Federation/);
    expect(screen.getByTestId("ad-TV_PARTNER_STRIP").textContent).toMatch(/Test Federation/);
    expect(screen.queryByTestId("tv-race-facts")).toBeNull();
  });

  it("dynamic announces on the old order first, then reveals; static shows the new order at once", () => {
    const first = input(1, "live", 4);
    const second = input(1, "live", 6);
    second.categories = first.categories;
    const leader = () => screen.getAllByTestId("tv-cat-row")[0].getAttribute("data-uuid");
    const expectedBefore = livePanels(first.waves, first.categoriesByKey)[0].ranking[0].uuid;
    const expectedAfter = livePanels(second.waves, second.categoriesByKey)[0].ranking[0].uuid;
    expect(expectedAfter).not.toBe(expectedBefore);

    const dyn = render(view(first, "dynamic"));
    dyn.rerender(view(second, "dynamic"));
    expect(screen.getByTestId("tv-cat-panel").getAttribute("data-story")).toBe("announce");
    expect(leader()).toBe(expectedBefore);
    act(() => { vi.advanceTimersByTime(1000); });
    expect(leader()).toBe(expectedAfter);
    expect(screen.getAllByTestId("tv-badge").map((b) => b.textContent)).toContain("NEW LEADER");
    act(() => { vi.advanceTimersByTime(10_000); });
    expect(screen.queryByTestId("tv-badge")).toBeNull(); // the emphasis ends by itself
    cleanup();

    const still = render(view(first, "static"));
    still.rerender(view(second, "static"));
    expect(leader()).toBe(expectedAfter);
    expect(screen.getByTestId("tv-cat-panel").getAttribute("data-story")).toBe("settle");
  });
});
