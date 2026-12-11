import { describe, it, expect } from "vitest";
import type { CategoryProps, RiderProps } from "@/types/types";
import { raceFigures } from "../raceReport";

const cat = (name: string, heat: number, extra: Partial<CategoryProps> = {}) =>
  ({ id: heat, name, subCategory: null, heat, startTime: `1${heat}:00`, status: "finished", ...extra }) as unknown as CategoryProps;
const rider = (category: string, status: string, raceStatus = "finished", extra: Partial<RiderProps> = {}) =>
  ({ category, subCategory: null, status, raceStatus, bibNumber: 1, firstName: "A", lastName: "B", ...extra }) as unknown as RiderProps;

describe("raceFigures", () => {
  it("counts registered, starters, finishers and DNS/DNF/DSQ in total, per wave and per category", () => {
    const f = raceFigures(
      [cat("Elite", 1), cat("Masters", 2), cat("Ghost", 3, { ignored: true })],
      [
        rider("Elite", "finished"), rider("Elite", "DNF"), rider("Elite", "DNS"),
        rider("Masters", "DSQ"), rider("Masters", "standing", "upcoming"), rider("Masters", "running", "running"),
        rider("Ghost", "finished"),
      ],
    );
    expect(f.total).toEqual({ registered: 6, starters: 4, finishers: 1, dns: 1, dnf: 1, dsq: 1 });
    expect(f.waves.map((w) => [w.wave, w.registered, w.starters])).toEqual([[1, 3, 2], [2, 3, 2]]);
    expect(f.categories.map((c) => [c.category, c.finishers])).toEqual([["Elite", 1], ["Masters", 0]]);
    expect(f.starts.map((s) => [s.category, s.scheduled])).toEqual([["Elite", "11:00"], ["Masters", "12:00"]]);
  });

  it("an empty race gives zeros", () => {
    expect(raceFigures([], []).total).toEqual({ registered: 0, starters: 0, finishers: 0, dns: 0, dnf: 0, dsq: 0 });
  });
});
