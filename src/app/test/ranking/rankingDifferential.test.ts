/**
 * UCI 80% / LAPPED — Phase B: differential regression test.
 *
 * The live ranking and the FROZEN reference (legacy/) get identical input; the answers must be
 * identical. Today both are the same code, so this passes trivially — its job is to stay in the
 * suite and BLOCK THE RELEASE the moment the live ranking drifts for any race that does not use
 * the new rules: rules off, rules on but nobody removed, or old races without removal fields.
 *
 * 1,000 deterministic scenarios (seeds 1000…1999). Any difference is a release blocker; it must be
 * explained and the reference is NEVER edited to make this pass.
 */
import { describe, expect, it } from "vitest";
import { buildScenario, seeds } from "./scenarios";
import { runLegacyPaths, runPaths } from "./rankingPaths";

/** 1,000 scenarios × several paths is a real workload: well past vitest's 5 s default. */
const LONG = 120_000;

describe("ranking: live vs frozen reference (1,000 seeded scenarios)", () => {
  it("server engine positions are identical", () => {
    for (const seed of seeds()) {
      const sc = buildScenario(seed);
      expect(runPaths(sc).engine, `engine, seed ${seed}`).toEqual(runLegacyPaths(sc).engine);
    }
  }, LONG);

  it("client calculatePositions: same order, same positions, input never mutated", () => {
    for (const seed of seeds()) {
      const sc = buildScenario(seed);
      const live = runPaths(sc).client;
      const legacy = runLegacyPaths(sc).client;
      expect(live.order, `client, seed ${seed}`).toEqual(legacy.order);
      expect(live.inputUntouched, `live mutated its input, seed ${seed}`).toBe(true);
      expect(legacy.inputUntouched).toBe(true);
    }
  }, LONG);

  it("is deterministic: the same seed gives the same scenario and the same answer", () => {
    for (const seed of [1000, 1234, 1999]) {
      expect(runPaths(buildScenario(seed))).toEqual(runPaths(buildScenario(seed)));
    }
  });

  it("the generator really exercises the cases that matter (so 'identical' means something)", () => {
    const seen = { dnf: 0, dsq: 0, dns: 0, closedOut: 0, ignored: 0, tie: 0, noTimeWithLaps: 0, multiCat: 0, subCat: 0 };
    for (const seed of seeds()) {
      const { state, categories } = buildScenario(seed);
      const riders = Object.values(state.riders);
      if (riders.some((r) => r.status === "DNF")) seen.dnf++;
      if (riders.some((r) => r.status === "DSQ")) seen.dsq++;
      if (riders.some((r) => r.status === "DNS")) seen.dns++;
      if (riders.some((r) => r.status === "finished")) seen.closedOut++;
      if (categories.some((c) => c.ignored)) seen.ignored++;
      if (categories.length > 1) seen.multiCat++;
      if (categories.some((c) => c.subCategory)) seen.subCat++;
      if (riders.some((r) => r.lapsCounter > 0 && r.timeArrive === null)) seen.noTimeWithLaps++;
      const keys = riders.filter((r) => r.timeArrive).map((r) => `${r.category}|${r.lapsCounter}|${r.timeArrive}`);
      if (new Set(keys).size < keys.length) seen.tie++;
    }
    for (const [name, n] of Object.entries(seen)) expect(n, `scenarios with ${name}`).toBeGreaterThanOrEqual(40);
  }, LONG);
});
