/**
 * Race TV (feature 5): playlist per phase, never empty, a failing scene is skipped, last-good data, ticker from facts only,
 * sponsor slots absent unless configured, approved-only wave results. Reads the snapshot; computes no ranking.
 */
import React from "react";
import { describe, it, expect, vi } from "vitest";
import { act, render, screen } from "@testing-library/react";
import { summarizeWaves, ridersByCategory } from "../../waves/activeWaves";
import { buildSnapshot, phaseOf } from "../core/snapshot";
import { buildPlaylist } from "../core/scheduler";
import { DEFAULT_BROADCAST_CONFIG, withConfig } from "../core/config";
import { pickDisplayed } from "../core/engine";
import { buildTicker } from "../core/ticker";
import { AutoBroadcast } from "../core/AutoBroadcast";
import { SponsorSlot } from "../core/Chrome";
import { DEFAULT_SCENES } from "../scenes/Scenes";
import type { SceneDefinition } from "../core/types";

type Cat = { uuid: string; name: string; subCategory: null; heat: string; status: string; startedAt: number | null; finishedAt: number | null; startTime: string };
const cat = (o: Partial<Cat> & { uuid: string; heat: string }): Cat => ({ name: `Cat ${o.uuid}`, subCategory: null, status: "upcoming", startedAt: null, finishedAt: null, startTime: "10:00", ...o });
const rider = (uuid: string, category: string, extra: Record<string, unknown> = {}) => ({ uuid, bibNumber: Number(uuid.replace(/\D/g, "")) || 1, firstName: "F", lastName: uuid, category, subCategory: null, raceStatus: "standing", ...extra });

function input(cats: Cat[], riders: ReturnType<typeof rider>[], race: Record<string, unknown> = { name: "Cup", status: "active" }, extra: Record<string, unknown> = {}) {
  const categories = cats as never[];
  const byCat = ridersByCategory(riders as never[]);
  return {
    race: race as never,
    waves: summarizeWaves(categories, byCat),
    categories,
    ridersByCat: byCat,
    categoriesByKey: new Map(),
    approvals: new Map(),
    resultsApproval: null,
    clockOffsetMs: 0,
    freshness: "fresh" as const,
    updatedAt: 1,
    ...extra,
  };
}
const snap = (i: ReturnType<typeof input>) => buildSnapshot(i, 1000);

const before = input([cat({ uuid: "c1", heat: "1" }), cat({ uuid: "c2", heat: "2", startTime: "11:00" })], [rider("r1", "Cat c1::"), rider("r2", "Cat c2::")]);
const running = input([cat({ uuid: "c1", heat: "1", status: "running", startedAt: 5 }), cat({ uuid: "c2", heat: "2", startTime: "11:00" })], [rider("r1", "Cat c1::", { raceStatus: "running" })]);
const done = input([cat({ uuid: "c1", heat: "1", status: "finished", startedAt: 5, finishedAt: 9 })], [rider("r1", "Cat c1::", { raceStatus: "finished", position_category: 1 })], { name: "Cup", status: "finished" });

describe("phase and playlist", () => {
  it("the phase comes from the public data only", () => {
    expect(snap(before).phase).toBe("before");
    expect(snap(running).phase).toBe("running");
    expect(snap(done).phase).toBe("finished");
    const between = input([cat({ uuid: "c1", heat: "1", status: "finished", startedAt: 5, finishedAt: 9 }), cat({ uuid: "c2", heat: "2" })], []);
    expect(phaseOf(between.race, between.waves)).toBe("between");
  });

  it("each phase airs its own scenes, in order; live standings only while a wave runs", () => {
    const list = (i: ReturnType<typeof input>) => buildPlaylist(snap(i), DEFAULT_BROADCAST_CONFIG, DEFAULT_SCENES);
    expect(list(before)).toEqual(["beforeRace", "comingUpNext", "raceOverview"]);
    expect(list(running)).toContain("liveStandings");
    expect(list(running)).not.toContain("beforeRace");
    expect(list(done)).toEqual(["finalResults", "raceOverview"]);
  });

  it("wave results air only when a category of the finished wave is APPROVED", () => {
    const i = input([cat({ uuid: "c1", heat: "1", status: "finished", startedAt: 5, finishedAt: 9 }), cat({ uuid: "c2", heat: "2" })], []);
    expect(buildPlaylist(snap(i), DEFAULT_BROADCAST_CONFIG, DEFAULT_SCENES)).not.toContain("waveResults");
    const approved = { ...i, approvals: new Map([["c1", { valid: true } as never]]) };
    expect(buildPlaylist(snap(approved), DEFAULT_BROADCAST_CONFIG, DEFAULT_SCENES)).toContain("waveResults");
  });

  it("is never empty: switched-off scenes and failures fall back to the overview, then to the static card", () => {
    const everything = withConfig({ disabled: ["beforeRace", "comingUpNext", "raceOverview"] });
    expect(buildPlaylist(snap(before), everything, DEFAULT_SCENES, new Set())).toEqual(["raceOverview"]);
    expect(buildPlaylist(snap(before), everything, DEFAULT_SCENES, new Set(["raceOverview"]))).toEqual(["fallback"]);
    expect(buildPlaylist(snap(input([], [], {})), DEFAULT_BROADCAST_CONFIG, DEFAULT_SCENES).length).toBeGreaterThan(0);
  });
});

describe("last good data", () => {
  it("an empty refresh keeps the previous picture, flagged stale; real changes replace it", () => {
    const good = snap(before);
    const empty = buildSnapshot(input([], [], {}, { freshness: "fresh" }), 2000);
    const shown = pickDisplayed(good, empty);
    expect(shown.waves).toBe(good.waves);
    expect(shown.freshness).toBe("stale");
    expect(pickDisplayed(good, snap(running)).phase).toBe("running");
    expect(pickDisplayed(null, empty)).toBe(empty);
  });
});

describe("ticker", () => {
  it("is built from public facts and the configured messages; empty or switched off = nothing", () => {
    const t = buildTicker(snap(running), withConfig({ ticker: { messages: ["Thank you volunteers"] } })).map((x) => x.text);
    expect(t.some((x) => /Wave 1 on course/.test(x))).toBe(true);
    expect(t.some((x) => /Next: Wave 2 at 11:00/.test(x))).toBe(true);
    expect(t).toContain("Thank you volunteers");
    expect(buildTicker(snap(running), withConfig({ ticker: { enabled: false } }))).toEqual([]);
    expect(buildTicker(snap(done), DEFAULT_BROADCAST_CONFIG).map((x) => x.text)[0]).toMatch(/provisional/);
  });
});

describe("sponsor slots", () => {
  it("render nothing without items and rotate configured ones", () => {
    const { container, rerender } = render(<SponsorSlot slot={{ id: "s", position: "footer-right", items: [], rotationMs: 1000 }} />);
    expect(container.innerHTML).toBe("");
    vi.useFakeTimers();
    rerender(<SponsorSlot slot={{ id: "s", position: "footer-right", rotationMs: 1000, items: [{ kind: "text", text: "A" }, { kind: "text", text: "B" }] }} />);
    expect(screen.getByTestId("tv-slot-s")).toHaveTextContent("A");
    act(() => { vi.advanceTimersByTime(1100); });
    expect(screen.getByTestId("tv-slot-s")).toHaveTextContent("B");
    vi.useRealTimers();
  });
});

describe("AutoBroadcast", () => {
  it("shows a scene for the current phase, rotates, and is never empty", () => {
    vi.useFakeTimers();
    render(<AutoBroadcast input={before} />);
    expect(screen.getByTestId("tv-auto")).toHaveAttribute("data-scene", "beforeRace");
    expect(screen.getByTestId("tv-before-card")).toHaveTextContent("Cup");
    act(() => { vi.advanceTimersByTime(DEFAULT_BROADCAST_CONFIG.dwellMs.beforeRace + 100); });
    expect(screen.getByTestId("tv-auto")).toHaveAttribute("data-scene", "comingUpNext");
    expect(screen.getByTestId("tv-next-card")).toHaveTextContent("Wave 1");
    vi.useRealTimers();
  });

  it("a scene that throws is skipped and the next one airs (the broadcast does not go down)", () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const broken: SceneDefinition[] = DEFAULT_SCENES.map((s) => (s.id === "beforeRace" ? { ...s, Component: () => { throw new Error("boom"); } } : s));
    render(<AutoBroadcast input={before} scenes={broken} />);
    expect(screen.getByTestId("tv-auto")).not.toHaveAttribute("data-scene", "beforeRace");
    expect(screen.getByTestId("tv-auto").getAttribute("data-scene")).toBeTruthy();
    spy.mockRestore();
  });

  it("renders the ticker and no sponsor space by default", () => {
    render(<AutoBroadcast input={running} />);
    expect(screen.getByTestId("tv-ticker")).toBeInTheDocument();
    expect(screen.queryByTestId(/tv-slot-/)).toBeNull();
  });
});

describe("themes and transitions", () => {
  it("an unknown theme falls back to the default; a theme only carries colour variables", async () => {
    const { resolveTheme, TV_THEMES, themeStyle } = await import("../core/themes");
    expect(resolveTheme("nope").id).toBe("default");
    expect(resolveTheme(null).id).toBe("default");
    expect(resolveTheme("night").id).toBe("night");
    for (const t of TV_THEMES) for (const k of Object.keys(t.vars)) expect(k.startsWith("--tv-")).toBe(true);
    expect((themeStyle("night") as Record<string, string>)["--tv-bg-2"]).toBeTruthy();
  });

  it("a scene change re-keys the transition veil; transitionMs 0 renders none", () => {
    vi.useFakeTimers();
    const { unmount } = render(<AutoBroadcast input={before} />);
    const first = screen.getByTestId("tv-veil");
    expect(first).toHaveStyle({ animationDuration: `${DEFAULT_BROADCAST_CONFIG.transitionMs}ms` });
    act(() => { vi.advanceTimersByTime(DEFAULT_BROADCAST_CONFIG.dwellMs.beforeRace + 100); });
    expect(screen.getByTestId("tv-veil")).not.toBe(first);
    unmount();
    render(<AutoBroadcast input={before} config={withConfig({ transitionMs: 0 })} />);
    expect(screen.queryByTestId("tv-veil")).toBeNull();
    vi.useRealTimers();
  });
});

describe("resilience (QA review)", () => {
  it("even when the last-resort scene throws, something stays on air; a throwing eligible() just skips that scene", () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const allBroken: SceneDefinition[] = DEFAULT_SCENES.map((s) => ({ ...s, Component: () => { throw new Error("boom"); } }));
    render(<AutoBroadcast input={before} scenes={allBroken} />);
    expect(screen.getByTestId("tv-scene-failed")).toHaveTextContent("Race TV");
    spy.mockRestore();
    const bad: SceneDefinition[] = DEFAULT_SCENES.map((s) => (s.id === "beforeRace" ? { ...s, eligible: () => { throw new Error("x"); } } : s));
    expect(buildPlaylist(snap(before), DEFAULT_BROADCAST_CONFIG, bad)).not.toContain("beforeRace");
    expect(buildPlaylist(snap(before), DEFAULT_BROADCAST_CONFIG, bad).length).toBeGreaterThan(0);
  });
});
