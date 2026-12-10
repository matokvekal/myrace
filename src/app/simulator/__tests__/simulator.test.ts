import { describe, it, expect } from "vitest";
import { isAllowedRequest, scopedStorage } from "../sandbox/isolate";
import { createClock, installClock } from "../sandbox/clock";
import { createArrivalPlanner, lapMs } from "../engine/arrivals";
import type { RiderProps } from "../../types/types";

const BASE = "https://app.example/simulator-app.html";

describe("simulator network isolation", () => {
  it("allows only reading the site's own static files", () => {
    expect(isAllowedRequest("/locales/he/common.json", "GET", BASE)).toBe(true);
    expect(isAllowedRequest("/api/v1/races", "GET", BASE)).toBe(false);
    expect(isAllowedRequest("/socket.io/?x=1", "GET", BASE)).toBe(false);
    expect(isAllowedRequest("/anything", "POST", BASE)).toBe(false);
    expect(isAllowedRequest("https://other.example/x.js", "GET", BASE)).toBe(false);
  });
});

describe("simulator storage namespace", () => {
  it("reads, writes and clears only its own keys", () => {
    const data = new Map<string, string>([["commissaire.live.session", "real"]]);
    const real = {
      get length() { return data.size; },
      key: (i: number) => [...data.keys()][i] ?? null,
      getItem: (k: string) => data.get(k) ?? null,
      setItem: (k: string, v: string) => void data.set(k, v),
      removeItem: (k: string) => void data.delete(k),
      clear: () => data.clear(),
    } as Storage;
    const sim = scopedStorage(real, "sim:");
    expect(sim.getItem("commissaire.live.session")).toBeNull();
    sim.setItem("commissaire.live.session", "training");
    expect(sim.length).toBe(1);
    expect(sim.key(0)).toBe("commissaire.live.session");
    sim.clear();
    expect([...data]).toEqual([["commissaire.live.session", "real"]]);
  });
});

describe("simulator clock", () => {
  it("pauses, speeds up and never jumps when the speed changes", () => {
    let real = 1000;
    const clock = createClock(50_000, () => real);
    real += 100;
    expect(clock.now()).toBe(50_100);
    clock.setRate(10);
    expect(clock.now()).toBe(50_100);
    real += 100;
    expect(clock.now()).toBe(51_100);
    clock.setRate(0);
    real += 10_000;
    expect(clock.now()).toBe(51_100);
  });

  it("keeps native dates (IndexedDB) recognised as dates", () => {
    const target = { Date };
    const native = new Date(0);
    installClock(createClock(5_000, () => 0), target);
    expect(new target.Date().getTime()).toBe(5_000);
    expect(target.Date.now()).toBe(5_000);
    expect(native instanceof target.Date).toBe(true);
    expect(new target.Date(7).getTime()).toBe(7);
  });
});

describe("simulated arrivals", () => {
  const rider = (over: Partial<RiderProps> = {}) =>
    ({ id: 1, bibNumber: 7, heat: 1, status: "standing", raceStatus: "running", lapsCounter: 1, timeStartRace: "09:00:00", timeArrive: new Date(100_000).toISOString(), ...over }) as RiderProps;

  it("is due one lap after the last crossing, until the lap is counted", () => {
    const planner = createArrivalPlanner();
    const at = 100_000 + lapMs(7, 2);
    expect(planner.due([rider()], 1, 101_000)).toEqual([]);
    expect(planner.due([rider()], 1, at)).toEqual([{ riderId: 1, bib: 7, at }]);
    expect(planner.due([rider()], 1, at + 60_000)).toHaveLength(1);
    expect(planner.due([rider({ lapsCounter: 2, timeArrive: new Date(at).toISOString() })], 1, at + 1)).toEqual([]);
  });

  it("ignores other waves and riders who are out or finished", () => {
    const planner = createArrivalPlanner();
    const late = 10_000_000;
    for (const r of [rider({ heat: 2 }), rider({ status: "DNF" }), rider({ raceStatus: "finished" }), rider({ raceStatus: "upcoming" })]) {
      expect(planner.due([r], 1, late)).toEqual([]);
      expect(planner.due([r], 1, late + 1_000_000)).toEqual([]);
    }
  });
});
