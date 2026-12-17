import { describe, expect, it } from "vitest";
import { findCrossing, finishOrder, type Line } from "../crossing/crossing";
import { BoxTracker } from "../crossing/tracks";
import { DEFAULT_TRACKER, PassageTracker } from "../tracking/passageTracker";
import type { OcrRead } from "../recognition/engine";

/**
 * Contract: crossing order and times come from CAPTURE timestamps only. When recognition finishes (slow phone, late
 * retrospective read, one plate easier than another) changes neither the order nor the recorded time.
 */
const line: Line = { a: { x: 0.5, y: 0 }, b: { x: 0.5, y: 1 }, behind: { x: 0, y: 0.5 } };
const bike = (front: number, y: number) => ({ box: { x: front - 0.2 * 0.96, y, w: 0.2, h: 0.2 }, score: 0.9 });

describe("order does not depend on recognition", () => {
  it("crossing order is the same however the crossings are handed over", () => {
    const tracker = new BoxTracker();
    // three riders at different speeds and start points, crossing at different times
    const riders = [{ s: 0.2, v: 0.5, y: 0.2 }, { s: 0.3, v: 0.45, y: 0.5 }, { s: 0.1, v: 0.7, y: 0.8 }];
    for (let i = 0; i < 30; i++) tracker.update(i * 100, riders.map((r) => bike(r.s + (r.v * i * 100) / 1000, r.y)));
    const all = tracker.all.flatMap((t) => findCrossing(t, line) ?? []);
    const expected = finishOrder(all).map((c) => c.trackId);
    for (const shuffled of [[...all].reverse(), [all[1]!, all[2]!, all[0]!], [all[2]!, all[0]!, all[1]!]]) {
      expect(finishOrder(shuffled).map((c) => c.trackId)).toEqual(expected);
    }
    expect(finishOrder(all).every((c, i, a) => i === 0 || c.tMs >= a[i - 1]!.tMs)).toBe(true);
  });

  it("a plate read later keeps its earlier capture time and sorts before the one read first", () => {
    const read = (text: string, x: number): OcrRead => ({ text, confidence: 0.95, box: { x, y: 0.4, w: 0.1, h: 0.1 } });
    const tracker = new PassageTracker({ ...DEFAULT_TRACKER, goneMs: Infinity }, "t");
    const events: { bib: string; lineMs: number; arrived: number }[] = [];
    let arrival = 0;
    // Rider B (captured 3.0 s) is recognised first; rider A (captured 1.0 s) arrives from the queue afterwards.
    for (const t of [3000, 3100, 3200]) for (const e of tracker.update([read("22", 0.7)], t)) if (e.kind === "passage") events.push({ bib: e.bib, lineMs: e.lineMs, arrived: ++arrival });
    for (const t of [1000, 1100, 1200]) for (const e of tracker.update([read("11", 0.1)], t)) if (e.kind === "passage") events.push({ bib: e.bib, lineMs: e.lineMs, arrived: ++arrival });
    for (const e of tracker.flush(3200)) if (e.kind === "passage") events.push({ bib: e.bib, lineMs: e.lineMs, arrived: ++arrival });
    expect(events.map((e) => e.bib).sort()).toEqual(["11", "22"]);
    const byArrival = [...events].sort((a, b) => a.arrived - b.arrived).map((e) => e.bib);
    const byCapture = [...events].sort((a, b) => a.lineMs - b.lineMs).map((e) => e.bib);
    expect(byCapture).toEqual(["11", "22"]); // capture order
    expect(Math.min(...events.filter((e) => e.bib === "11").map((e) => e.lineMs))).toBeGreaterThanOrEqual(1000);
    expect(Math.max(...events.filter((e) => e.bib === "11").map((e) => e.lineMs))).toBeLessThanOrEqual(1200); // never the arrival time
    // arrival order may be anything; it must not be what decides the ranking
    expect(byArrival.length).toBe(2);
  });
});
