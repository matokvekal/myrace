/**
 * Dynamic sports priority: when a category's top N is settled, what leaves LIVE, what is presented once, the sidebar's
 * TOP 3 FINISHERS, and that a correction brings the category back.
 */
import React from "react";
import { act, cleanup, render, renderHook, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { categoryKey, ridersByCategory, summarizeWaves } from "../../waves/activeWaves";
import type { PublicRider } from "../../usePublicRaceFeed";
import { buildSnapshot, type SnapshotInput } from "../core/snapshot";
import { buildPlaylist } from "../core/scheduler";
import { stepMs } from "../core/engine";
import { DEFAULT_BROADCAST_CONFIG } from "../core/config";
import { useTopAnnouncement } from "../core/useTopAnnouncement";
import { simRace } from "../dev/simData";
import { competitivePanels, decidedCategories, fightOf, topResultsList } from "../model/decided";
import { livePanels } from "../model/livePanels";
import { DEFAULT_SCENES } from "../scenes/Scenes";
import { resolveSettings } from "../settings";
import { plateStyle } from "../../bibPlate";
import { PartnerZone, SLOT_MS } from "../modern/Partners";
import type { FinishersCard } from "../modern/TopFinishers";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const ORIGIN = Date.now();
type Edit = (riders: PublicRider[]) => PublicRider[];
function input(step: number, cats = 3, edit: Edit = (r) => r, extra: Partial<SnapshotInput> = {}): SnapshotInput {
  const d = simRace(cats, "finish", step, ORIGIN);
  const byCat = ridersByCategory(edit(d.riders));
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
    updatedAt: ORIGIN,
    ...extra,
  };
}
const snap = (i: SnapshotInput) => buildSnapshot(i, ORIGIN);
const names = (list: { category: { name: string } }[]) => list.map((f) => f.category.name);
const playlist = (i: SnapshotInput) => buildPlaylist(snap(i), DEFAULT_BROADCAST_CONFIG, DEFAULT_SCENES);
const firstPanel = (i: SnapshotInput) => livePanels(snap(i).activeWaves, i.categoriesByKey)[0];

describe("when a category's top N is settled", () => {
  // Step 2: four riders of the first category are over the line; step 3: six.
  it("needs the top five over the line; the threshold is configurable", () => {
    expect(decidedCategories(snap(input(2)))).toEqual([]);
    expect(names(decidedCategories(snap(input(3))))).toEqual(["Men Elite"]);
    expect(names(decidedCategories(snap(input(2, 3, undefined, { topN: 3 }))))).toEqual(["Men Elite"]);
    expect(decidedCategories(snap(input(3, 3, undefined, { topN: 10 })))).toEqual([]);
  });

  it("a rider still on course with as many laps as the fifth keeps it open", () => {
    const panel = firstPanel(input(3));
    const sixth = panel.ranking[6];
    const sneaky = { ...panel, ranking: panel.ranking.map((e) => (e === sixth ? { ...e, laps: panel.ranking[4].laps, finished: false } : e)) };
    expect(fightOf(panel, 5).decided).toBe(true);
    expect(fightOf(sneaky, 5).decided).toBe(false);
  });

  it("fewer eligible riders than the threshold lower it; DNF/DSQ/DNS are not eligible", () => {
    const panel = firstPanel(input(2)); // four over the line
    const four = { ...panel, ranking: panel.ranking.slice(0, 4) };
    expect(fightOf(four, 5)).toMatchObject({ decided: true });
    const restOut = { ...panel, ranking: panel.ranking.map((e, i) => (i < 4 ? e : { ...e, group: "out" as const })) };
    expect(fightOf(restOut, 5).decided).toBe(true);
  });

  it("a correction opens it again", () => {
    const reopened = input(3, 3, (riders) => riders.map((r) => (r.uuid === decidedCategories(snap(input(3)))[0].top[2].uuid ? { ...r, raceStatus: "running", status: "running" } : r)));
    expect(decidedCategories(snap(reopened))).toEqual([]);
    expect(names(competitivePanels(snap(reopened)))).toContain("Men Elite");
  });
});

describe("automatic rotation", () => {
  it("a settled category leaves LIVE; the one nearest the finish leads", () => {
    expect(names(competitivePanels(snap(input(3))))).toEqual(["Women Elite", "Men U23"]);
    // Step 5: the second category is crossing the line, the third is on its last lap.
    expect(competitivePanels(snap(input(5))).map((f) => [f.category.name, f.finishing])).toEqual([["Women Elite", true], ["Men U23", true]]);
    expect(playlist(input(3))).toContain("liveStandings");
    expect(playlist(input(3))).not.toContain("topResults");
  });

  it("with nothing left to fight for, LIVE gives way to the TOP 5 results", () => {
    const all = input(11);
    expect(competitivePanels(snap(all))).toEqual([]);
    expect(playlist(all)).not.toContain("liveStandings");
    expect(playlist(all)[0]).toBe("topResults");
    expect(topResultsList(snap(all))).toHaveLength(3);
  });

  it("a finishing page stays half as long again", () => {
    expect(stepMs("liveStandings", DEFAULT_BROADCAST_CONFIG, { count: 2, ms: 10_000, boost: 1.5 })).toBe(18_750);
  });

  it("presents a newly settled category once, never what was settled before the screen opened, and again after a correction", () => {
    vi.useFakeTimers();
    const h = renderHook(({ i }) => useTopAnnouncement(snap(i), 10_000, true), { initialProps: { i: input(2) } });
    expect(h.result.current).toBeNull();
    h.rerender({ i: input(3) });
    const uuid = input(3).categories[0].uuid;
    expect(h.result.current).toBe(uuid);
    act(() => void vi.advanceTimersByTime(10_000));
    expect(h.result.current).toBeNull();
    h.rerender({ i: input(2) });
    h.rerender({ i: input(3) });
    expect(h.result.current).toBe(uuid);
    cleanup();
    const late = renderHook(() => useTopAnnouncement(snap(input(3)), 10_000, true));
    expect(late.result.current).toBeNull();
  });

  it("the link and this device set the threshold; nonsense falls back to 5", () => {
    expect(resolveSettings({}, {}).topN).toBe(5);
    expect(resolveSettings({ top: "3" }, { topN: 10 }).topN).toBe(3);
    expect(resolveSettings({ top: "1" }, { topN: 99 }).topN).toBe(5);
  });
});

describe("RESULTS bib plates", () => {
  it("take the category colour, with the ink that reads on it", () => {
    expect(plateStyle("#DC143C")).toEqual({ background: "#DC143C", color: "#FFFFFF" });
    expect(plateStyle("#FFD700")).toEqual({ background: "#FFD700", color: "#000000" });
    expect(plateStyle(null).color).toBe("#FFFFFF");
  });
});

describe("sidebar: TOP 3 FINISHERS", () => {
  const card = (key: string): FinishersCard => ({ key, label: key, color: "#DC143C", kind: "provisional", riders: [1, 2, 3].map((p) => ({ uuid: `${key}-${p}`, position: p, bib: p, first: "A", last: `L${p}` })) });

  it("rotates the settled categories, marked provisional, without calling it a podium", () => {
    vi.useFakeTimers();
    render(<PartnerZone items={[]} facts={[]} finishers={[card("Men"), card("Women")]} />);
    const zone = () => screen.getByTestId("tv-top-finishers");
    expect(zone().textContent).toContain("Top 3 finishers");
    expect(zone().textContent).toContain("Men");
    expect(within(zone()).getByTestId("tv-finishers-kind").textContent).toBe("Provisional");
    expect(within(zone()).getAllByTestId("tv-finisher")).toHaveLength(3);
    expect(zone().textContent).not.toMatch(/podium|winner/i);
    act(() => void vi.advanceTimersByTime(SLOT_MS));
    expect(zone().textContent).toContain("Women");
  });

  it("takes turns with a partner, and leaves the race facts when nothing is settled", () => {
    vi.useFakeTimers();
    const ad = { id: "a", campaignId: "c", kind: "text", text: "Sponsor line" } as never;
    render(<PartnerZone items={[ad]} facts={[]} finishers={[card("Men")]} />);
    expect(screen.queryByTestId("tv-top-finishers")).not.toBeNull();
    act(() => void vi.advanceTimersByTime(SLOT_MS));
    expect(screen.queryByTestId("tv-top-finishers")).toBeNull();
    expect(screen.queryByTestId("ad-TV_SIDE")).not.toBeNull();
    act(() => void vi.advanceTimersByTime(SLOT_MS));
    expect(screen.queryByTestId("tv-top-finishers")).not.toBeNull();
    cleanup();
    render(<PartnerZone items={[]} facts={[{ label: "Riders", value: "4" }]} />);
    expect(screen.queryByTestId("tv-race-facts")).not.toBeNull();
  });
});
