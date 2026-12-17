import { describe, expect, it } from "vitest";
import { assess, bibConfidence, calibrate, crossingConfidence, decide, DEFAULT_RULES, positionConfidence, validateRules, type BibObservation, type CrossingObservation } from "../confidence/engine";
import { FILL, harveySvg } from "../confidence/harvey";

const read = (cam: string, t: number, bib: string, model = "a", conf = 0.95, frameId?: string): BibObservation => ({ source: "camera", cameraId: cam, model, tMs: t, bib, confidence: conf, frameId });
const cross = (cam: string, t: number, unc: number, extra: Partial<CrossingObservation> = {}): CrossingObservation => ({ source: "camera", cameraId: cam, tMs: t, uncertaintyMs: unc, continuousTrack: true, ...extra });

describe("BIB confidence", () => {
  it("repeated OCR of one picture is one piece of evidence", () => {
    const same = [read("c1", 1000, "12", "a"), read("c1", 1000, "12", "b"), read("c1", 1000, "12", "a", 0.99), read("c1", 1040, "12", "a")]; // all within one frame gap
    const r = bibConfidence(same).result;
    expect(r.level).toBe("LOW");
    expect(r.reasons[0]!.text).toMatch(/1 distinct picture/);
  });
  it("three distinct pictures are HIGH, two MEDIUM", () => {
    expect(bibConfidence([read("c1", 0, "12"), read("c1", 300, "12"), read("c1", 600, "12")]).result.level).toBe("HIGH");
    expect(bibConfidence([read("c1", 0, "12"), read("c1", 300, "12")]).result.level).toBe("MEDIUM");
  });
  it("two independent cameras agreeing raise it, and a judge on top gives VERY_HIGH", () => {
    const two = bibConfidence([read("c1", 0, "12"), read("c1", 300, "12"), read("c2", 100, "12")]).result;
    expect(two.display).toBe("VERY_HIGH");
    const judged = bibConfidence([read("c1", 0, "12"), { source: "judge", tMs: 50, bib: "12" }]).result;
    expect(judged.display).toBe("VERY_HIGH");
  });
  it("conflicting reads and a number outside the start list are LOW, never corrected", () => {
    const mixed = bibConfidence([read("c1", 0, "12"), read("c1", 300, "13"), read("c1", 600, "13"), read("c1", 900, "12"), read("c1", 1200, "14")]);
    expect(mixed.result.level).toBe("LOW");
    const unlisted = bibConfidence([read("c1", 0, "99"), read("c1", 300, "99"), read("c1", 600, "99")], DEFAULT_RULES, new Set(["12", "13"]));
    expect(unlisted.result.level).toBe("LOW");
    expect(unlisted.bib).toBe("99"); // reported as read, not changed to a listed number
  });
  it("a camera that disagrees with the judge lowers it; low-confidence reads are ignored; nothing read is UNKNOWN", () => {
    expect(bibConfidence([{ source: "judge", tMs: 0, bib: "12" }, read("c1", 0, "13"), read("c1", 300, "13")]).result.level).toBe("LOW");
    expect(bibConfidence([read("c1", 0, "12", "a", 0.3)]).result.level).toBe("UNKNOWN");
  });
});

describe("crossing confidence", () => {
  it("is HIGH for a tight continuous track, LOW when estimated or the track broke", () => {
    expect(crossingConfidence([cross("c1", 5000, 60, { frontWheel: true })]).result.level).toBe("HIGH");
    expect(crossingConfidence([cross("c1", 5000, 200)]).result.level).toBe("MEDIUM");
    expect(crossingConfidence([cross("c1", 5000, 80, { estimated: true })]).result.level).toBe("LOW");
    expect(crossingConfidence([cross("c1", 5000, 80, { continuousTrack: false })]).result.level).toBe("MEDIUM");
    expect(crossingConfidence([]).result.level).toBe("UNKNOWN");
  });
  it("two cameras that agree confirm each other; ones that disagree lower it", () => {
    expect(crossingConfidence([cross("c1", 5000, 200), cross("c2", 5050, 200)]).result.level).toBe("HIGH");
    expect(crossingConfidence([cross("c1", 5000, 60), cross("c2", 6500, 60)]).result.level).toBe("LOW");
  });
  it("a judge's registration is the official time and the camera stays an observation", () => {
    const r = crossingConfidence([cross("c1", 5000, 80), { source: "judge", tMs: 5040, uncertaintyMs: 500 }]);
    expect(r.tMs).toBe(5040);
    expect(r.result.display).toBe("VERY_HIGH");
  });
});

describe("position confidence is independent of the other two", () => {
  it("HIGH bib and HIGH crossing can still have LOW position", () => {
    const c = assess({
      bib: [read("c1", 0, "12"), read("c1", 300, "12"), read("c1", 600, "12")],
      crossing: [cross("c1", 9000, 60)],
      neighbours: { gapBeforeMs: 40, gapAfterMs: null, neighbourUncertaintyMs: 60 },
    });
    expect([c.bib.level, c.crossing.level, c.position.level]).toEqual(["HIGH", "HIGH", "LOW"]);
  });
  it("a clear gap is HIGH, overlap lowers it, it is capped by the crossing", () => {
    expect(positionConfidence("HIGH", { gapBeforeMs: 2000, gapAfterMs: 3000 }, 80).level).toBe("HIGH");
    expect(positionConfidence("HIGH", { gapBeforeMs: 2000, gapAfterMs: 3000, overlapped: true }, 80).level).toBe("MEDIUM");
    expect(positionConfidence("LOW", { gapBeforeMs: 2000, gapAfterMs: 3000 }, 80).level).toBe("LOW");
    expect(positionConfidence("UNKNOWN", null, 80).level).toBe("UNKNOWN");
  });
});

describe("policy", () => {
  const base = (bib: BibObservation[], crossing: CrossingObservation[], gap: number | null) => assess({ bib, crossing, neighbours: { gapBeforeMs: gap, gapAfterMs: null, neighbourUncertaintyMs: 60 } });
  it("intermediate lap: a confirmed crossing counts even when the order is uncertain", () => {
    const c = base([read("c1", 0, "12"), read("c1", 300, "12"), read("c1", 600, "12")], [cross("c1", 9000, 60)], 40);
    expect(decide(c, "intermediate")).toMatchObject({ count: true, review: false });
  });
  it("final finish: the uncertain order is flagged for the judge", () => {
    const c = base([read("c1", 0, "12"), read("c1", 300, "12"), read("c1", 600, "12")], [cross("c1", 9000, 60)], 40);
    const d = decide(c, "final");
    expect(d.count).toBe(true);
    expect(d.review).toBe(true);
    expect(d.reasons.join(" ")).toMatch(/order/);
  });
  it("an unconfirmed crossing is not counted, a missing one is not flagged as a result, and there is no DNF output", () => {
    const weak = base([read("c1", 0, "12")], [cross("c1", 9000, 80, { estimated: true })], 5000);
    const d = decide(weak, "intermediate");
    expect(d.count).toBe(false);
    expect(d.review).toBe(true);
    expect(Object.keys(d).sort()).toEqual(["count", "reasons", "review"]);
    expect(decide(base([], [], null), "final").count).toBe(false);
  });
});

describe("rules, statistics and icons", () => {
  it("rejects contradictory rules", () => {
    expect(validateRules(DEFAULT_RULES)).toEqual([]);
    expect(validateRules({ ...DEFAULT_RULES, bibHighFrames: 1, bibMediumFrames: 2 }).length).toBeGreaterThan(0);
    expect(validateRules({ ...DEFAULT_RULES, majority: 0.4 }).length).toBeGreaterThan(0);
  });
  it("counts riders per level and how often each level was right", () => {
    const hi = assess({ bib: [read("c1", 0, "1"), read("c1", 300, "1"), read("c1", 600, "1")], crossing: [cross("c1", 0, 50)], neighbours: { gapBeforeMs: null, gapAfterMs: null } });
    const lo = assess({ bib: [read("c1", 0, "2")], crossing: [cross("c1", 0, 50)], neighbours: { gapBeforeMs: null, gapAfterMs: null } });
    const t = calibrate([{ confidence: hi, bibRight: true }, { confidence: lo, bibRight: false }, { confidence: lo, bibRight: true }]);
    expect(t.bib.HIGH).toEqual({ n: 1, right: 1, of: 1 });
    expect(t.bib.LOW).toEqual({ n: 2, right: 1, of: 2 });
  });
  it("Harvey balls: five fills, a text label, no reliance on colour", () => {
    expect(Object.values(FILL)).toEqual([0, 0.25, 0.5, 0.75, 1]);
    const svg = harveySvg("MEDIUM", "BIB");
    expect(svg).toContain('aria-label="BIB: medium confidence"');
    expect(svg).toContain("currentColor");
    expect(harveySvg("UNKNOWN", "Position")).not.toContain("<path");
    expect(harveySvg("VERY_HIGH", "BIB")).toContain('fill="currentColor"/>');
  });
});
