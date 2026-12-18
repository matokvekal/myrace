/**
 * Deterministic race scenarios for the ranking regression tests (UCI 80% / LAPPED, Phase A).
 *
 * One seed → one scenario, always the same. A scenario is described ONCE and rendered in the three
 * shapes the app's ranking paths consume:
 *   - `state`   shared RaceState (server engine `rankRiders`),
 *   - `client`  RiderProps[]     (`calculatePositions`, `buildCategoryResults`),
 *   - `publicRiders` / `categories` (spectator `rankLive`, RESULTS `officialOrder.rankRiders`).
 *
 * Test-support only. Never imported by app code.
 */
import type { CategoryProps, RiderProps } from "@/types/types";
import { makeCategory, makeRaceState, makeRider, resetHarnessIds, T0 } from "../../../shared/race/testing";
import type { RaceState, RiderStatus, SharedCategory, SharedRider } from "../../../shared/race/state";
import { makeRider as makeClientRider } from "../factories";

/** mulberry32: tiny, well-known, deterministic PRNG. */
export function rng(seed: number): () => number {
  let a = seed | 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface Scenario {
  seed: number;
  state: RaceState;
  /** Shared categories, in creation order. */
  categories: SharedCategory[];
  /** Same riders as `state.riders`, in the client's RiderProps shape. */
  client: RiderProps[];
  clientCategories: CategoryProps[];
  /** Same riders as the public feed carries them (Partial<SharedRider>). */
  publicRiders: Partial<SharedRider>[];
}

const MIN = 60_000;
const pick = <T,>(r: () => number, items: readonly T[]): T => items[Math.floor(r() * items.length)];
const int = (r: () => number, lo: number, hi: number) => lo + Math.floor(r() * (hi - lo + 1));

type Plan = { status: RiderStatus; raceStatus: SharedRider["raceStatus"] };
/** Weighted rider situations seen in real races, including the odd ones the ranking has to tolerate. */
const PLANS: [number, Plan][] = [
  [30, { status: "standing", raceStatus: "finished" }], // crossed the line
  [22, { status: "running", raceStatus: "running" }], // still racing
  [10, { status: "finished", raceStatus: "finished" }], // closed out on track (administrative finish)
  [10, { status: "standing", raceStatus: "running" }],
  [8, { status: "DNF", raceStatus: "finished" }],
  [4, { status: "DSQ", raceStatus: "finished" }],
  [6, { status: "DNS", raceStatus: "upcoming" }],
  [6, { status: "standing", raceStatus: "upcoming" }], // never started
  [4, { status: "DNF", raceStatus: "running" }], // inconsistent but possible in stored data
];
const TOTAL_WEIGHT = PLANS.reduce((s, [w]) => s + w, 0);
const planFor = (r: () => number): Plan => {
  let n = r() * TOTAL_WEIGHT;
  for (const [w, p] of PLANS) {
    if ((n -= w) < 0) return p;
  }
  return PLANS[0][1];
};

const CATEGORY_NAMES = ["Elite Men", "Elite Women", "U23", "Masters 40-49", "Juniors", "Masters 50+"];

export function buildScenario(seed: number): Scenario {
  const r = rng(seed);
  resetHarnessIds();
  const catCount = int(r, 1, 3);
  const names = [...CATEGORY_NAMES].sort(() => r() - 0.5).slice(0, catCount);

  const categories: SharedCategory[] = names.map((name, i) =>
    makeCategory({
      name,
      subCategory: r() < 0.08 ? "A" : null,
      laps: int(r, 2, 6),
      heat: int(r, 1, 2),
      status: pick(r, ["running", "finished", "finished"] as const),
      startedAt: T0 + i * 5 * MIN,
      ignored: r() < 0.06,
      importOrder: i,
    }),
  );

  const shared: SharedRider[] = [];
  let bib = 0;
  for (const cat of categories) {
    const n = int(r, 3, 24);
    for (let i = 0; i < n; i++) {
      const plan = planFor(r);
      const started = plan.raceStatus !== "upcoming";
      const laps = started ? int(r, 0, cat.laps ?? 3) : 0;
      // Coarse time buckets on purpose: ties on equal laps must be exercised constantly.
      const arrive = laps > 0 && r() < 0.92 ? T0 + (cat.startedAt! - T0) + (laps * 7 + int(r, 0, 12)) * 30_000 : null;
      const details = Array.from({ length: laps }, (_, k) => {
        const end = (arrive ?? T0) - (laps - 1 - k) * 7 * MIN;
        return { lap: k + 1, startTime: new Date(end - 7 * MIN).toISOString(), endTime: new Date(end).toISOString(), lapTime: "07:00" };
      });
      shared.push(
        makeRider({
          bibNumber: ++bib,
          category: cat.name,
          subCategory: cat.subCategory,
          heat: cat.heat,
          status: plan.status,
          raceStatus: plan.raceStatus,
          lapsCounter: laps,
          totalLaps: cat.laps ?? 0,
          lapsDetails: details,
          timeArrive: arrive === null ? null : new Date(arrive).toISOString(),
          elapsedTimeFromStart: arrive === null ? null : "00:00",
          timeStartRace: started ? "10:00:00" : null,
          position_category: r() < 0.3 ? int(r, 0, 5) : 0, // stale values the ranking must overwrite
          position_race: r() < 0.3 ? int(r, 0, 9) : 0,
        }),
      );
    }
  }

  const state = makeRaceState({ categories, riders: shared });
  const client = shared.map((s, i) =>
    makeClientRider({
      id: i + 1,
      bibNumber: s.bibNumber as number,
      category: s.category,
      subCategory: s.subCategory,
      heat: s.heat as number,
      status: s.status as RiderProps["status"],
      raceStatus: s.raceStatus as RiderProps["raceStatus"],
      lapsCounter: s.lapsCounter,
      totalLaps: s.totalLaps,
      timeArrive: s.timeArrive,
      timeStartRace: s.timeStartRace,
      elapsedTimeFromStart: s.elapsedTimeFromStart,
      position_category: s.position_category,
      position_race: s.position_race,
      lapsDetails: s.lapsDetails.map((l) => ({ ...l, startTime: new Date(l.startTime), endTime: new Date(l.endTime) })),
    }),
  );
  const clientCategories = categories.map(
    (c, i) =>
      ({ id: i + 1, raceUuid: "race-1", name: c.name, subCategory: c.subCategory, laps: c.laps, lapsCounter: 0, riders: null, startTime: c.startTime, isConnected: null, color: null, heat: c.heat, status: c.status }) as CategoryProps,
  );
  const publicRiders = shared.map((s) => ({ ...s }));
  return { seed, state, categories, client, clientCategories, publicRiders };
}

/** The seeds the 1,000-scenario suites run. Fixed on purpose. */
export const SCENARIO_COUNT = 1000;
export const seeds = (): number[] => Array.from({ length: SCENARIO_COUNT }, (_, i) => 1000 + i);
