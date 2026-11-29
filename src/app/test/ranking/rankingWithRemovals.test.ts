/**
 * UCI 80% / LAPPED (F2): the classification policy across the ranking implementations, on 1,000 seeded
 * scenarios in which a share of the riders are REMOVED. Every ranking that orders riders must agree:
 * the server engine (position_category) and the app's calculatePositions. The scenarios WITHOUT removals
 * stay guarded by rankingDifferential / rankingGolden, which must never change.
 */
import { describe, expect, it } from "vitest";
import calculatePositions from "@/utils/calculatePosition";
import { rankRiders } from "../../../shared/race/engine";
import { CLASSIFICATION_POLICY_V1, policyFor } from "../../../shared/race/classification";
import { legacyRankRiders } from "./legacy/legacyRankRiders";
import { buildScenario, rng, seeds, type Scenario } from "./scenarios";

const OUT = ["DNF", "DSQ", "DNS"];

/** The same removals on the server-shaped state and the app-shaped riders. */
function withRemovals(sc: Scenario, firstCategoryOnly = false) {
  const r = rng(sc.seed * 7 + 3);
  let seq = 100;
  const shared = Object.values(sc.state.riders);
  let removedCount = 0;
  shared.forEach((s, i) => {
    if (OUT.includes(s.status) || r() > 0.3) return;
    if (firstCategoryOnly && s.category !== sc.categories[0].name) return;
    const fields = {
      removedRule: r() < 0.5 ? ("pct80" as const) : ("lapped" as const),
      removedAt: Date.UTC(2026, 5, 1, 10, 0, 0) + Math.floor(r() * 6) * 60_000, // coarse: many equal times
      removedLaps: s.lapsCounter,
      removedSeq: ++seq + Math.floor(r() * 3), // may collide on purpose: the rider id then decides
      removedPolicy: CLASSIFICATION_POLICY_V1,
    };
    Object.assign(s, fields);
    // A rider of a shared race carries the same uuid on the server and in the app (the last-resort tie-break).
    Object.assign(sc.client[i], fields, { uuid: s.uuid });
    removedCount++;
  });
  return removedCount;
}

describe("classification with removals: engine and app agree (1,000 scenarios)", () => {
  it("same order in every category; normal riders first; removed riders in policy order; DNF/DSQ/DNS unclassified", () => {
    let scenariosWithRemovals = 0;
    for (const seed of seeds()) {
      const sc = buildScenario(seed);
      if (withRemovals(sc) === 0) continue;
      scenariosWithRemovals++;
      const state = structuredClone(sc.state);
      rankRiders(state);
      const clientRanked = calculatePositions(sc.client);

      for (const cat of sc.categories.filter((c) => !c.ignored)) {
        const key = (x: { category: string; subCategory?: string | null }) => `${x.category}::${x.subCategory ?? ""}`;
        const catKey = `${cat.name}::${cat.subCategory ?? ""}`;
        const server = Object.values(state.riders)
          .filter((x) => key(x) === catKey && x.position_category > 0)
          .sort((a, b) => a.position_category - b.position_category);
        const app = clientRanked.filter((x) => key(x) === catKey).sort((a, b) => a.position_category - b.position_category);

        // the two implementations agree rider by rider (bibs are unique in a scenario)
        expect(app.map((x) => x.bibNumber), `category order, seed ${seed}`).toEqual(server.map((x) => x.bibNumber));
        expect(app.map((x) => x.position_category)).toEqual(server.map((x) => x.position_category));

        // positions are 1..n, nobody out is ranked
        expect(server.map((x) => x.position_category)).toEqual(server.map((_, i) => i + 1));
        for (const x of Object.values(state.riders).filter((y) => key(y) === catKey && OUT.includes(y.status))) expect(x.position_category).toBe(0);

        // policy: normal riders first, then the removed in policy order
        const firstRemoved = server.findIndex((x) => x.removedRule);
        if (firstRemoved >= 0) {
          expect(server.slice(firstRemoved).every((x) => x.removedRule), `removed after normal, seed ${seed}`).toBe(true);
          const removed = server.slice(firstRemoved);
          const v1 = policyFor(CLASSIFICATION_POLICY_V1);
          for (let i = 1; i < removed.length; i++) expect(v1.compareRemoved(removed[i - 1], removed[i]), `policy order, seed ${seed}`).toBeLessThanOrEqual(0);
        }
      }
    }
    expect(scenariosWithRemovals).toBeGreaterThan(700); // the generator really exercises removals
  }, 120_000);

  it("a category with no removed rider is ranked EXACTLY as the frozen legacy ranking, even when other categories have removals", () => {
    let compared = 0;
    for (const seed of seeds()) {
      const sc = buildScenario(seed);
      withRemovals(sc, true); // only the first category has removals: the others must be untouched
      const live = structuredClone(sc.state);
      const legacy = structuredClone(sc.state);
      rankRiders(live);
      legacyRankRiders(legacy);
      const withRemoved = new Set(Object.values(sc.state.riders).filter((x) => x.removedRule).map((x) => `${x.category}::${x.subCategory ?? ""}`));
      for (const x of Object.values(live.riders)) {
        const k = `${x.category}::${x.subCategory ?? ""}`;
        // the overall (position_race) order is never touched by the policy
        expect(x.position_race, `position_race, seed ${seed}`).toBe(legacy.riders[x.uuid].position_race);
        if (withRemoved.has(k)) continue;
        expect(x.position_category, `untouched category, seed ${seed}`).toBe(legacy.riders[x.uuid].position_category);
        compared++;
      }
    }
    expect(compared).toBeGreaterThan(1000);
  }, 120_000);

  it("normal riders of a category WITH removals keep exactly the relative order the legacy ranking gives them", () => {
    let checked = 0;
    for (const seed of seeds()) {
      const sc = buildScenario(seed);
      if (withRemovals(sc) === 0) continue;
      const live = structuredClone(sc.state);
      const legacy = structuredClone(sc.state);
      rankRiders(live);
      legacyRankRiders(legacy);
      for (const cat of sc.categories.filter((c) => !c.ignored)) {
        const inCat = (x: { category: string; subCategory: string | null }) => `${x.category}::${x.subCategory ?? ""}` === `${cat.name}::${cat.subCategory ?? ""}`;
        const normal = Object.values(live.riders).filter((x) => inCat(x) && !x.removedRule && x.position_category > 0);
        const byLive = normal.slice().sort((a, b) => a.position_category - b.position_category).map((x) => x.uuid);
        const byLegacy = normal.slice().sort((a, b) => legacy.riders[a.uuid].position_category - legacy.riders[b.uuid].position_category).map((x) => x.uuid);
        expect(byLive, `normal riders' relative order, seed ${seed}`).toEqual(byLegacy);
        checked += normal.length;
      }
    }
    expect(checked).toBeGreaterThan(5000);
  }, 120_000);
});

