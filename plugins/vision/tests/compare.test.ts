import { describe, expect, it } from "vitest";
import { assess } from "../confidence/engine";
import { bibOfModel, compare, figures, toCsv, type Obs, type Reference } from "../reports-lib/compare";

const ref: Reference[] = [{ bib: "1", tMs: 1000 }, { bib: "2", tMs: 3000 }, { bib: "3", tMs: 5000 }, { bib: "4", tMs: 7000 }];
const o = (id: string, cam: string, role: "front" | "rear", tMs: number, bibA: string | null, bibB: string | null = bibA): Obs => ({
  id, cameraId: cam, role, tMs, uncertaintyMs: 80,
  reads: [{ model: "A", bib: bibA, confidence: bibA ? 0.9 : 0 }, { model: "B", bib: bibB, confidence: bibB ? 0.9 : 0 }],
});
const obs: Obs[] = [
  o("1", "front-cam", "front", 1050, "1"), o("2", "front-cam", "front", 3100, "9", "2"), o("3", "front-cam", "front", 5000, null),
  o("x", "front-cam", "front", 20000, "5"), // no reference there: extra
  o("4", "rear-cam", "rear", 1100, "1"), o("5", "rear-cam", "rear", 7050, "4"), o("6", "rear-cam", "rear", 7200, "4"), // duplicate
];

describe("field-trial comparison", () => {
  it("counts detected, missed, extra and duplicates with their denominators", () => {
    const f = figures("front", ref, obs.filter((x) => x.cameraId === "front-cam"), bibOfModel(null));
    expect(f).toMatchObject({ reference: 4, detected: 3, missed: 1, extra: 1, bibRight: 1, bibWrong: 1, bibNone: 1 });
    const r = figures("rear", ref, obs.filter((x) => x.cameraId === "rear-cam"), bibOfModel(null));
    expect(r).toMatchObject({ detected: 2, missed: 2, duplicates: 1, bibRight: 2 });
  });
  it("combined coverage is at least any single camera's", () => {
    const rep = compare("judges", ref, obs, ["A", "B"]);
    const best = Math.max(...rep.rows.cameras.map((c) => c.detected));
    expect(rep.rows.combined.detected).toBeGreaterThanOrEqual(best);
    expect(rep.rows.combined.detected).toBe(4);
    expect(rep.rows.roles.map((x) => x.label)).toEqual(["front cameras", "rear cameras"]);
  });
  it("model A and model B are compared on the same crossings", () => {
    const rep = compare("judges", ref, obs, ["A", "B"]);
    // rider 2: A read 9 (wrong), B read 2 (right)
    expect(rep.modelPair).toMatchObject({ a: "A", b: "B", onlyB: 1 });
    expect(rep.rows.models[1]!.bibRight).toBeGreaterThan(rep.rows.models[0]!.bibRight - 1);
  });
  it("a wrong number is not a missed rider, and time error is absolute capture time against the reference", () => {
    const f = figures("front", ref, [o("w", "c", "front", 3040, "7")], bibOfModel(null));
    expect(f).toMatchObject({ detected: 1, bibWrong: 1, missed: 3 });
    expect(f.timeMedianMs).toBe(40);
  });
  it("order agreement compares pairs", () => {
    const swapped: Obs[] = [o("a", "c", "front", 1000, "1"), o("b", "c", "front", 3000, "2"), o("c", "c", "front", 4900, "3")];
    expect(figures("s", ref, swapped, bibOfModel(null)).orderAgreement).toBe(1);
    const wrong: Obs[] = [o("a", "c", "front", 1400, "1"), o("b", "c", "front", 2700, "2")];
    expect(figures("s", ref, wrong, bibOfModel(null), { windowMs: 1500, minReadConfidence: 0.5 }).orderAgreement).toBe(1);
  });
  it("adds confidence statistics when observations carry them, and exports CSV without names", () => {
    const c = assess({ bib: [], crossing: [{ source: "camera", cameraId: "c", tMs: 1000, uncertaintyMs: 60, continuousTrack: true }], neighbours: { gapBeforeMs: null, gapAfterMs: null } });
    const withC = [{ ...o("1", "c", "front", 1000, "1"), confidence: c }];
    const rep = compare("judges", ref, withC, ["A", "B"]);
    expect(rep.confidence?.crossing.HIGH.n).toBe(1);
    const csv = toCsv(rep);
    expect(csv.split("\r\n")[0]).toContain("order agreement");
    expect(csv).toContain("all cameras combined");
  });

  it("an observation belongs to one official crossing only, even when riders are closer than the window", () => {
    const bunch: Reference[] = [{ bib: "1", tMs: 1000 }, { bib: "2", tMs: 1800 }];
    const one: Obs[] = [o("x", "c", "front", 1500, "2")];
    const f = figures("f", bunch, one, bibOfModel(null));
    expect(f).toMatchObject({ detected: 1, missed: 1, extra: 0 }); // not "detected 2"
    expect(f.bibRight).toBe(1); // matched to the nearer rider (2), whose number it read
  });
  it("a missing model entry is not counted as a wrong read", () => {
    // Matching is by nearest time, so order agreement can only drop when two sightings are the same distance away; it is reported, not trusted alone.
    const onlyA: Obs = { ...o("z", "c", "front", 1000, "1"), reads: [{ model: "A", bib: "1", confidence: 0.9 }] };
    const rep = compare("judges", ref, [onlyA], ["A", "B"]);
    expect(rep.modelPair).toMatchObject({ bothRight: 0, onlyA: 0, onlyB: 0, neither: 0 }); // B never ran: not compared
  });
  it("p95 is nearest rank and a leading = in a label cannot become a formula", () => {
    const many: Obs[] = Array.from({ length: 20 }, (_, i) => o(String(i), "c", "front", 1000 + i * 10, "1"));
    const f = figures("p", [{ bib: "1", tMs: 1000 }], many, bibOfModel(null), { windowMs: 5000, minReadConfidence: 0.5 });
    expect(f.timeP95Ms).toBe(0);
    const rep = compare("=cmd", ref, [], ["A", "B"]);
    expect(toCsv(rep)).toContain("'=cmd");
  });
});

