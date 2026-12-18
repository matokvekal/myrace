/**
 * Runs every ranking path of the app on one scenario and returns a canonical, comparable result.
 * The five paths (see the UCI investigation): the server engine, the client `calculatePositions`,
 * the Board's `buildCategoryResults`, the spectator `rankLive`, and the RESULTS `officialOrder`.
 *
 * `runPaths(sc)` calls the LIVE implementations. `runLegacyPaths(sc)` calls the frozen references
 * for the two paths that compute positions. When the UCI extension is added, only the live side
 * changes; this file is the contract both sides are compared on.
 */
import calculatePositions from "@/utils/calculatePosition";
import { buildCategoryResults } from "@/utils/boardResults";
import { rankLive } from "../../share/live/liveRanking";
import { rankRiders as officialOrder } from "../../share/results/officialOrder";
import { categoryKey } from "../../share/waves/activeWaves";
import type { PublicRider } from "../../share/usePublicRaceFeed";
import { rankRiders } from "../../../shared/race/engine";
import type { SharedCategory } from "../../../shared/race/state";
import { legacyRankRiders } from "./legacy/legacyRankRiders";
import calculatePositionsLegacy from "./legacy/legacyCalculatePositions";
import type { Scenario } from "./scenarios";

const OUT = ["DNF", "DSQ", "DNS"];

/** Server engine: [uuid, position_category, position_race] for every rider, sorted by uuid. */
export function enginePositions(sc: Scenario, rank: typeof rankRiders): [string, number, number][] {
  const state = structuredClone(sc.state);
  rank(state);
  return Object.values(state.riders)
    .map((r) => [r.uuid, r.position_category, r.position_race] as [string, number, number])
    .sort((a, b) => a[0].localeCompare(b[0]));
}

/** Client: output ORDER and [id, position_category, position_race]. Also checks the input is untouched. */
export function clientPositions(sc: Scenario, calc: typeof calculatePositions): { order: [number, number, number][]; inputUntouched: boolean } {
  const before = JSON.stringify(sc.client);
  const out = calc(sc.client);
  return { order: out.map((r) => [r.id, r.position_category, r.position_race]), inputUntouched: JSON.stringify(sc.client) === before };
}

/** Board: per category, the rows buildCategoryResults gives from the app's own inputs. */
export function boardRows(sc: Scenario): [string, [number, number | null, string | null][]][] {
  const positioned = calculatePositions([...sc.client]);
  return sc.clientCategories.map((c) => {
    const key = `${c.name}::${c.subCategory ?? ""}`;
    const inCat = (r: { category: string; subCategory?: string | null }) => `${r.category}::${r.subCategory ?? ""}` === key;
    const catRiders = positioned.filter(inCat);
    const catOut = sc.client.filter((r) => inCat(r) && OUT.includes(r.status));
    return [key, buildCategoryResults([...catRiders, ...catOut]).map((row) => [row.rider.id, row.position, row.label] as [number, number | null, string | null])];
  });
}

/** Spectator LIVE: overall and by category, for the whole scenario fed as one wave. */
export function liveRows(sc: Scenario, mode: "overall" | "category") {
  const cats = new Map<string, SharedCategory>(sc.categories.map((c) => [categoryKey(c.name, c.subCategory), c]));
  // As on the public feed, position_category is the server's: take it from the frozen engine ranking.
  const withPositions = withServerPositions(sc);
  return rankLive(withPositions, cats, mode).map((e) => [e.uuid, e.group, e.position, e.gap.kind, "ms" in e.gap ? e.gap.ms : "laps" in e.gap ? e.gap.laps : null, e.status] as const);
}

/** RESULTS order per category (public). */
export function resultsOrder(sc: Scenario): [string, string[]][] {
  const withPositions = withServerPositions(sc);
  return sc.categories.map((c) => {
    const key = categoryKey(c.name, c.subCategory);
    const list = withPositions.filter((r) => categoryKey(r.category, r.subCategory) === key);
    return [key, officialOrder(list as PublicRider[]).map((r) => r.uuid as string)];
  });
}

function withServerPositions(sc: Scenario): PublicRider[] {
  const state = structuredClone(sc.state);
  legacyRankRiders(state);
  return sc.publicRiders.map((r) => ({ ...r, position_category: state.riders[r.uuid as string].position_category, position_race: state.riders[r.uuid as string].position_race }));
}

export function runPaths(sc: Scenario) {
  return {
    engine: enginePositions(sc, rankRiders),
    client: clientPositions(sc, calculatePositions),
    board: boardRows(sc),
    liveOverall: liveRows(sc, "overall"),
    liveCategory: liveRows(sc, "category"),
    results: resultsOrder(sc),
  };
}

export function runLegacyPaths(sc: Scenario) {
  return {
    engine: enginePositions(sc, legacyRankRiders),
    client: clientPositions(sc, calculatePositionsLegacy),
  };
}
