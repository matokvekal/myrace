import { describe, expect, it } from "vitest";
import { zoneRect } from "../camera/zone";
import { compareToManifest } from "../harness/compare";
import { ctcDecode } from "../recognition/ctc";
import { dbBoxes } from "../recognition/dbPostprocess";
import { isBibText, type OcrRead } from "../recognition/engine";
import { detectorSize, toTensorData } from "../recognition/tensors";
import { DEFAULT_TRACKER, PassageTracker, type TrackerEvent } from "../tracking/passageTracker";

describe("scanning zone", () => {
  it("is 80% x 30% centred, in landscape and portrait", () => {
    expect(zoneRect(1920, 1080)).toEqual({ x: 192, y: 378, w: 1536, h: 324 });
    expect(zoneRect(1080, 1920)).toEqual({ x: 108, y: 672, w: 864, h: 576 });
  });
  it("shrinks with digital zoom and stays centred", () => {
    expect(zoneRect(1920, 1080, 2)).toEqual({ x: 576, y: 459, w: 768, h: 162 });
  });
});

describe("recognition maths", () => {
  it("accepts only 1-4 digit bibs without leading zeros", () => {
    expect(["7", "12", "122", "1021"].every(isBibText)).toBe(true);
    expect(["", "0", "012", "12345", "A12", "1 2"].some(isBibText)).toBe(false);
  });
  it("decodes CTC: repeats collapse, blank separates", () => {
    const dict = ["0", "1", "2"]; // classes: blank, 0, 1, 2, space
    const steps = [2, 2, 0, 2, 3];
    const probs = new Float32Array(steps.length * 5);
    steps.forEach((c, t) => (probs[t * 5 + c] = 0.9));
    expect(ctcDecode(probs, steps.length, 5, dict).text).toBe("112");
  });
  it("finds two separate boxes and grows them", () => {
    const map = new Float32Array(64 * 32);
    for (const x0 of [4, 40]) for (let y = 10; y < 18; y++) for (let x = x0; x < x0 + 16; x++) map[y * 64 + x] = 0.9;
    const boxes = dbBoxes(map, 64, 32, { thresh: 0.3, boxThresh: 0.5, unclipRatio: 1.5, minSize: 3 });
    expect(boxes).toHaveLength(2);
    expect(boxes[0]!.w).toBeGreaterThan(16);
    expect(boxes[0]!.y).toBeLessThan(10);
  });
  it("builds a BGR planar tensor and pads to the requested width", () => {
    const t = toTensorData(new Uint8ClampedArray([255, 0, 0, 255]), 1, 1, [0, 0, 0], [1, 1, 1], 2);
    expect([...t]).toEqual([0, 0, 0, 0, 1, 0]); // B, G, R planes, each 2 wide
  });
  it("sizes the detector input to multiples of 32", () => {
    expect(detectorSize(1536, 324, 960)).toEqual({ width: 960, height: 192 });
    expect(detectorSize(1024, 216, 1536)).toEqual({ width: 1536, height: 320 });
    expect(detectorSize(200, 100, 1536)).toEqual({ width: 416, height: 192 }); // never more than 2x
  });
});

const read = (text: string, x = 0.4, confidence = 0.95, y = 0.4): OcrRead => ({ text, confidence, box: { x, y, w: 0.06, h: 0.2 } });
const run = (tracker: PassageTracker, frames: OcrRead[][], start = 0, step = 150): TrackerEvent[] =>
  frames.flatMap((f, i) => tracker.update(f, start + i * step));
const passages = (e: TrackerEvent[]) => e.flatMap((x) => (x.kind === "passage" ? [x.bib] : []));

describe("passage tracker", () => {
  it("makes one passage from many frames, including a stationary rider", () => {
    const t = new PassageTracker();
    expect(passages(run(t, Array.from({ length: 40 }, () => [read("42")])))).toEqual(["42"]);
    expect(t.flush(6000)).toEqual([]);
  });
  it("never registers from too few or weak reads", () => {
    const t = new PassageTracker();
    run(t, [[read("42")], [read("42")], [read("42", 0.4, 0.5)]]);
    expect(t.flush(1000)).toMatchObject([{ kind: "unconfirmed", reason: "too-few-reads" }]);
  });
  it("holds back a number that was also read longer on the same plate", () => {
    const t = new PassageTracker();
    const events = [...run(t, [[read("122")], [read("12")], [read("12")], [read("12")], [read("12")]]), ...t.flush(2000)];
    expect(passages(events)).toEqual([]);
    expect(events).toMatchObject([{ reason: "partial-number" }]);
  });
  it("with a start list, confirms a part-of-longer bib only after the plate left", () => {
    const t = new PassageTracker({ ...DEFAULT_TRACKER, startList: new Set(["12", "122"]) });
    expect(passages(run(t, Array.from({ length: 6 }, () => [read("12")])))).toEqual([]);
    expect(passages(t.flush(2000))).toEqual(["12"]);
  });
  it("follows several riders at once", () => {
    const t = new PassageTracker();
    const frame = [read("7", 0.1), read("8", 0.45), read("9", 0.8)];
    expect(passages(run(t, [frame, frame, frame])).sort()).toEqual(["7", "8", "9"]);
  });
  it("does not lose the next rider at the same spot, even the next bib in sequence", () => {
    const t = new PassageTracker();
    const three = (bib: string) => [[read(bib)], [read(bib)], [read(bib)]];
    const events = [...run(t, three("148")), ...run(t, three("149"), 600), ...run(t, three("1305"), 1200)];
    expect(passages(events)).toEqual(["148", "149", "1305"]);
  });
  it("keeps one plate that jumps between slow frames", () => {
    const t = new PassageTracker();
    const events = run(t, [[read("77", 0.05)], [read("77", 0.45)], [read("77", 0.85)]], 0, 600);
    expect(passages([...events, ...t.flush(3000)])).toEqual(["77"]);
  });
  it("absorbs a cut-off read of a confirmed plate unless that number is a rider", () => {
    const frames = [...Array.from({ length: 3 }, () => [read("122")]), ...Array.from({ length: 3 }, () => [read("12")])];
    const without = new PassageTracker();
    expect(passages([...run(without, frames), ...without.flush(3000)])).toEqual(["122"]);
    const listed = new PassageTracker({ ...DEFAULT_TRACKER, startList: new Set(["12", "122"]) });
    expect(passages([...run(listed, frames), ...listed.flush(3000)])).toEqual(["122", "12"]);
  });
  it("counts a later lap as a new passage and a quick reappearance as a repeat", () => {
    const t = new PassageTracker();
    const three = [[read("5")], [read("5")], [read("5")]];
    const first = run(t, three);
    const soon = run(t, three, 4000);
    const lap = run(t, three, 200_000);
    expect(first).toMatchObject([{ repeat: false }]);
    expect(soon).toMatchObject([{ repeat: true }]);
    expect(lap).toMatchObject([{ repeat: false, bib: "5" }]);
    expect(new Set([...first, ...soon, ...lap].map((e) => e.eventId)).size).toBe(3);
  });
  it("takes the time of the read nearest the reference line", () => {
    const t = new PassageTracker();
    const [p] = run(t, [[read("3", 0.4, 0.9, 0.1)], [read("3", 0.4, 0.9, 0.4)], [read("3", 0.4, 0.9, 0.6)]]);
    expect(p).toMatchObject({ lineMs: 150, firstSeenMs: 0 });
  });
});

describe("expected manifest", () => {
  it("matches by number and time, not by totals", () => {
    const manifest = { passages: [{ bib: "3", fromSec: 1, toSec: 2 }, { bib: "12", fromSec: 5, toSec: 6 }] };
    const c = compareToManifest(manifest, [{ bib: "3", atSec: 1.5 }, { bib: "12", atSec: 20 }]);
    expect(c.matched).toHaveLength(1);
    expect(c.missed.map((m) => m.bib)).toEqual(["12"]);
    expect(c.unexpected).toEqual([{ bib: "12", atSec: 20 }]);
    expect([c.precision, c.recall]).toEqual([0.5, 0.5]);
  });
  it("matches a camera run by number only, each expected passage once", () => {
    const manifest = { passages: [{ bib: "3", fromSec: 1, toSec: 2 }] };
    const c = compareToManifest(manifest, [{ bib: "3", atSec: 90 }, { bib: "3", atSec: 95 }], Infinity);
    expect([c.matched.length, c.unexpected.length, c.precision, c.recall]).toEqual([1, 1, 0.5, 1]);
    expect(compareToManifest(manifest, []).precision).toBeNull();
  });
});

describe("tracker: riders close together", () => {
  const three = (bib: string, x = 0.4) => Array.from({ length: 3 }, () => [read(bib, x)]);
  it("does not swallow a rider whose bib was once misread on the plate before", () => {
    const t = new PassageTracker();
    const events = [...run(t, [[read("149")], ...three("148")]), ...run(t, three("149"), 700)];
    expect(passages([...events, ...t.flush(3000)])).toEqual(["148", "149"]);
  });
  it("a partial number cannot keep a confirmed plate alive for ever", () => {
    const t = new PassageTracker();
    const events = [...run(t, three("122")), ...run(t, Array.from({ length: 30 }, () => [read("12")]), 450)];
    expect(passages([...events, ...t.flush(9000)])).toEqual(["122", "12"]);
  });
  it("a rider who stays, is hidden briefly and returns is a repeat, not a new passage", () => {
    const t = new PassageTracker();
    run(t, Array.from({ length: 200 }, () => [read("5")]));
    run(t, Array.from({ length: 14 }, () => []), 30_000);
    const back = run(t, three("5"), 32_200);
    expect(back).toMatchObject([{ bib: "5", repeat: true }]);
  });
  it("without a start list, a number cut by the zone edge is not registered", () => {
    const t = new PassageTracker();
    const events = run(t, Array.from({ length: 5 }, () => [{ ...read("12"), box: { x: 0.94, y: 0.4, w: 0.06, h: 0.2 } }]));
    expect([...events, ...t.flush(3000)]).toEqual([]);
  });
  it("still confirms on a device that needs two seconds per frame", () => {
    const t = new PassageTracker();
    expect(passages(run(t, [[], [], ...three("8")], 0, 2000))).toEqual(["8"]);
  });
  it("can confirm a listed bib from two sure reads, only when asked to", () => {
    const two = [[read("34", 0.4, 0.99)], [read("34", 0.4, 0.99)]];
    const strict = new PassageTracker({ ...DEFAULT_TRACKER, startList: new Set(["34"]) });
    expect(passages([...run(strict, two), ...strict.flush(1000)])).toEqual([]);
    const quick = new PassageTracker({ ...DEFAULT_TRACKER, startList: new Set(["34"]), quickConfidence: 0.97 });
    expect(passages(run(quick, two))).toEqual(["34"]);
  });
});

describe("duplicates in the score", () => {
  it("counts a second report of the same passage against precision", () => {
    const manifest = { passages: [{ bib: "3", fromSec: 1, toSec: 2 }] };
    const c = compareToManifest(manifest, [{ bib: "3", atSec: 1.2 }, { bib: "3", atSec: 1.8 }]);
    expect([c.precision, c.recall, c.duplicates]).toEqual([0.5, 1, 1]);
  });
});
