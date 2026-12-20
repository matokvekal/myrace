import { describe, it, expect } from "vitest";
import { formatMinLap, LEGACY_MIN_LAP_SECONDS, MIN_LAP_CHOICES, MIN_LAP_QUICK_SECONDS, minLapMsFor } from "../minLap";
import { jokerResolveBlock } from "../../race/[id]/heat/[heatId]/jokerResolve";
import { deriveRider, raceMinLapMs, type RiderMark } from "../../../shared/race/engine";
import { makeCategory, makeRaceState, makeRider, T0 } from "../../../shared/race/testing";
import { makeRider as clientRider } from "@/test/factories";

/**
 * Feature 4 — the minimum lap time is the existing RACE-LEVEL setting. Off (0) disables the restriction EVERYWHERE the
 * same way (shared engine, Live recording, Joker resolution), and every stored value keeps its meaning.
 */
const MIN = 60_000;
let n = 0;
const lap = (at: number): RiderMark => ({ actionId: `a${++n}`, seq: n, type: "AddLap", at });

const lapsWith = (minLapSeconds: number | null | undefined, crossings: number[]) => {
  const cat = makeCategory({ name: "Elite", heat: 1, laps: 9, status: "running", startedAt: T0 });
  const r = makeRider({ category: "Elite", heat: 1, bibNumber: 1 });
  const state = makeRaceState({ race: minLapSeconds === undefined ? {} : { minLapSeconds }, categories: [cat], riders: [r] });
  deriveRider(state, r.uuid, crossings.map(lap));
  return state.riders[r.uuid].lapsCounter;
};

describe("the shared engine honours the race's value", () => {
  const closeTaps = [T0 + 8 * MIN, T0 + 8 * MIN + 5_000, T0 + 8 * MIN + 10_000]; // three crossings 5 s apart
  it("Off (0): every crossing counts", () => expect(lapsWith(0, closeTaps)).toBe(3));
  it("unset keeps the legacy 60 s: the taps 5 s apart count once", () => expect(lapsWith(undefined, closeTaps)).toBe(1));
  it("1, 3, 5 and 10 min each filter a crossing closer than that, and accept one exactly that far", () => {
    for (const sec of [60, 180, 300, 600]) {
      expect(lapsWith(sec, [T0 + 8 * MIN, T0 + 8 * MIN + (sec - 1) * 1000])).toBe(1);
      expect(lapsWith(sec, [T0 + 8 * MIN, T0 + 8 * MIN + sec * 1000])).toBe(2);
    }
  });
  it("a stored value outside the quick choices (30 s, 90 s) is honoured as stored", () => {
    expect(lapsWith(30, [T0 + 8 * MIN, T0 + 8 * MIN + 29_000])).toBe(1);
    expect(lapsWith(30, [T0 + 8 * MIN, T0 + 8 * MIN + 30_000])).toBe(2);
    expect(lapsWith(90, [T0 + 8 * MIN, T0 + 8 * MIN + 89_000])).toBe(1);
  });
  it("the engine's own helper and the app's helper give the same milliseconds for every value", () => {
    for (const sec of [0, 30, 60, 90, 180, 300, 600, 3600]) {
      const state = makeRaceState({ race: { minLapSeconds: sec } });
      expect(raceMinLapMs(state)).toBe(sec * 1000);
      expect(minLapMsFor({ minLapSeconds: sec })).toBe(sec * 1000);
    }
    expect(minLapMsFor(undefined)).toBe(LEGACY_MIN_LAP_SECONDS * 1000);
    expect(raceMinLapMs(makeRaceState())).toBe(minLapMsFor(null));
  });
});

describe("Live and Joker use the same value", () => {
  it("a Joker resolved to a bib is refused only when closer than the race's minimum; with Off it never is", () => {
    const rider = clientRider({ bibNumber: 7, timeArrive: new Date(T0).toISOString(), lapsCounter: 1, raceStatus: "running", totalLaps: 5 });
    const captured = new Date(T0 + 20_000).toISOString();
    expect(jokerResolveBlock(rider, captured, minLapMsFor({ minLapSeconds: 180 }))).not.toBeNull();
    expect(jokerResolveBlock(rider, captured, minLapMsFor({ minLapSeconds: 0 }))).toBeNull();
  });
});

describe("the choices", () => {
  it("quick choices are Off, 1, 3, 5 and 10 minutes; the old list is unchanged and inside the supported range", () => {
    expect([...MIN_LAP_QUICK_SECONDS]).toEqual([0, 60, 180, 300, 600]);
    expect(MIN_LAP_CHOICES).toEqual([30, 60, 90, 120, 180, 240, 300, 360, 480, 600]);
    expect(Math.max(...MIN_LAP_CHOICES)).toBeLessThanOrEqual(3600);
  });
  it("labels: 0 reads Off; the others as before", () => {
    expect([formatMinLap(0), formatMinLap(60), formatMinLap(180), formatMinLap(30), formatMinLap(90)]).toEqual(["Off", "1 min", "3 min", "30 s", "1 min 30 s"]);
  });
});
