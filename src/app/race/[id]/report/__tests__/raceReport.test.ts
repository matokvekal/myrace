import { describe, it, expect } from "vitest";
import type { CategoryProps, RiderProps } from "@/types/types";
import { finalReportDoc, raceFigures } from "../raceReport";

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
    expect(f.waves.map((w) => [w.wave, w.scheduled])).toEqual([[1, "11:00"], [2, "12:00"]]);
  });

  it("an empty race gives zeros", () => {
    expect(raceFigures([], []).total).toEqual({ registered: 0, starters: 0, finishers: 0, dns: 0, dnf: 0, dsq: 0 });
  });
});

describe("finalReportDoc", () => {
  const t = (_: string, fallback: string) => fallback;
  const figures = raceFigures([cat("Elite", 1)], [rider("Elite", "finished")]);
  const race = { name: "Cup", location: "Carmel", date: "2027-01-01" };

  it("carries the race facts, the figures, the chosen reports and both texts", () => {
    const entries = [{ id: "e", authorName: "Dana", rider: "12", location: "Bridge", body: "Shortcut", recordedAt: "2027-01-01T10:00:00.000Z", included: true, mine: true, history: [] }];
    const doc = finalReportDoc(race, figures, entries, { comments: "Dry", summary: "Fine" }, t);
    expect(doc.sections[0].rows).toEqual([["Cup", "Carmel", "2027-01-01"]]);
    // One row per wave, then the totals.
    expect(doc.sections[1].rows.map((r) => [r[0], ...r.slice(5)])).toEqual([[1, 1, 1, 1, 0, 0, 0], ["Total", 1, 1, 1, 0, 0, 0]]);
    expect(doc.sections.map((s) => s.title).filter(Boolean)).toEqual([
      "By wave", "By category", "General comments and observations", "Officials' reports", "Final summary",
    ]);
  });

  it("leaves out empty parts", () => {
    const titles = finalReportDoc(race, figures, [], { comments: " ", summary: "" }, t).sections.map((s) => s.title);
    expect(titles).not.toContain("Officials' reports");
    expect(titles).not.toContain("Final summary");
  });
});
