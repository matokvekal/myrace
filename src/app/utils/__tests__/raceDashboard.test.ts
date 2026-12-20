import { describe, it, expect } from "vitest";
import { isNotFinished, dashStatus, isFiltering, matchesFilter, NO_FILTER, organizeRaces, yearsOf, type DashRace } from "../raceDashboard";

let n = 0;
const race = (name: string, date: string, status: string | null, extra: Partial<DashRace> = {}): DashRace => ({ id: ++n, uuid: `u${n}`, name, date, status, ...extra });

const list = [
  race("Old", "05/03/2025", "finished"),
  race("Recent", "01/10/2026", "finished"),
  race("Mid", "15/06/2026", "finished"),
  race("Soon", "20/12/2026", "upcoming"),
  race("Later", "10/01/2027", "upcoming"),
  race("Now", "29/11/2026", "running"),
  race("Locked", "01/01/2026", "upcoming", { finalized: { token: "t" } }),
];

describe("dashboard sections", () => {
  it("LIVE then UPCOMING (soonest first) on top; FINISHED newest first below; a finalized race is finished", () => {
    const d = organizeRaces(list);
    expect(d.active.map((r) => r.name)).toEqual(["Now", "Soon", "Later"]);
    expect(d.finished.map((r) => r.name)).toEqual(["Recent", "Mid", "Locked", "Old"]);
    expect(dashStatus({ status: "upcoming", finalized: {} })).toBe("finished");
  });

  it("every race is in exactly one section; the input is not changed", () => {
    const copy = [...list];
    const d = organizeRaces(list);
    expect(d.active.length + d.finished.length).toBe(list.length);
    expect(list).toEqual(copy);
  });

  it("hundreds of races: still partitioned and ordered (newest finished first)", () => {
    const many = Array.from({ length: 600 }, (_, i) => race(`R${i}`, `01/${(i % 12) + 1}/${2020 + (i % 6)}`, i % 10 === 0 ? "upcoming" : "finished"));
    const d = organizeRaces(many);
    expect(d.active.length + d.finished.length).toBe(600);
    const times = d.finished.map((r) => new Date(r.date!.split("/").reverse().join("-")).getTime());
    expect([...times].sort((a, b) => b - a).slice(0, 5)).toEqual(times.slice(0, 5));
  });
});

describe("filter", () => {
  it("no filter shows everything; the status choice is multi-select", () => {
    expect(isFiltering(NO_FILTER)).toBe(false);
    const f = { ...NO_FILTER, statuses: ["live", "upcoming"] as ("live" | "upcoming")[] };
    expect(organizeRaces(list, f).finished).toEqual([]);
    expect(organizeRaces(list, f).active).toHaveLength(3);
    expect(organizeRaces(list, { ...NO_FILTER, statuses: ["finished"] }).active).toEqual([]);
  });

  it("year, month and name combine; name matches the location too", () => {
    expect(organizeRaces(list, { ...NO_FILTER, year: 2025 }).finished.map((r) => r.name)).toEqual(["Old"]);
    expect(organizeRaces(list, { ...NO_FILTER, year: 2026, month: 6 }).finished.map((r) => r.name)).toEqual(["Mid"]);
    expect(organizeRaces(list, { ...NO_FILTER, name: "so" }).active.map((r) => r.name)).toEqual(["Soon"]);
    expect(matchesFilter(race("X", "01/01/2026", null, { location: "Haifa" }), { ...NO_FILTER, name: "haif" })).toBe(true);
    expect(matchesFilter(race("Undated", "", null), { ...NO_FILTER, year: 2026 })).toBe(false);
  });

  it("years offered are the ones present, newest first", () => {
    expect(yearsOf(list)).toEqual([2027, 2026, 2025]);
  });
});

describe("same-day races and NOT FINISHED", () => {
  it("several races on one day keep their own entries, ordered by start time", () => {
    const a = race("Evening", "05/12/2026", "upcoming", { time: "18:00" });
    const b = race("Morning", "05/12/2026", "upcoming", { time: "08:30" });
    const c = race("Noon", "05/12/2026", "upcoming", { time: "12:00" });
    expect(organizeRaces([a, b, c]).active.map((r) => r.name)).toEqual(["Morning", "Noon", "Evening"]);
    const f1 = race("F-early", "05/12/2025", "finished", { time: "08:00" });
    const f2 = race("F-late", "05/12/2025", "finished", { time: "17:00" });
    expect(organizeRaces([f1, f2]).finished.map((r) => r.name)).toEqual(["F-late", "F-early"]);
  });

  it("an unfinished race whose 24 h window is over is NOT FINISHED; finished/finalized/in-window never are", () => {
    const now = Date.parse("2026-12-10T12:00:00Z");
    expect(isNotFinished({ status: "running", date: "05/12/2026", time: "09:00" }, now)).toBe(true);
    expect(isNotFinished({ status: "upcoming", date: "05/12/2026", time: "09:00" }, now)).toBe(true);
    expect(isNotFinished({ status: "running", date: "10/12/2026", time: "09:00" }, now)).toBe(false);
    expect(isNotFinished({ status: "finished", date: "05/12/2026", time: "09:00" }, now)).toBe(false);
    expect(isNotFinished({ status: "running", finalized: { t: 1 }, date: "05/12/2026", time: "09:00" }, now)).toBe(false);
    expect(isNotFinished({ status: "upcoming", date: null, time: null }, now)).toBe(false);
  });
});
