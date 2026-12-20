import { describe, expect, it } from "vitest";
import { beyond, findCrossing, findLateCrossing, travelAxis } from "../crossing/crossing";
import { LiveScene, type Det } from "../crossing/live";
import { BoxTracker } from "../crossing/tracks";
import { DEFAULT_LINE, flipFor, toLine } from "../harness/overlay";
import { clampZone, DEFAULT_ZONE, MIN_ZONE, zoneConfig, zoneRect } from "../camera/zone";
import { CORNER_PX, hitTest, lineFromScreen, lineToScreen, moveZone, quadrantAt, resizeZone } from "../harness/calibrate";
import { cacheKey, cacheName, filesFor } from "../recognition/assetCache";
import { isToCamera } from "../embed/protocol";

const FRAME = 100;
/** A bicycle whose wheels (box bottom, less the 4% inset) are at `front`; riders move up or down the picture. */
const bike = (front: number, x = 0.4): Det => ({ box: { x, y: front - 0.2 * 0.96, w: 0.2, h: 0.2 }, score: 0.9 });

function ride(from: number, speed: number, frames = 20, x = 0.4) {
  const tracker = new BoxTracker();
  for (let i = 0; i < frames; i++) tracker.update(i * FRAME, [bike(from + (speed * i * FRAME) / 1000, x)]);
  return tracker;
}

describe("the finish line is horizontal by default", () => {
  it("runs across 80% of the picture, in the middle", () => {
    expect(DEFAULT_LINE.a.y).toBe(DEFAULT_LINE.b.y);
    expect(DEFAULT_LINE.a.y).toBe(0.5);
    expect(DEFAULT_LINE.b.x - DEFAULT_LINE.a.x).toBeCloseTo(0.8, 5);
    expect(travelAxis(toLine(DEFAULT_LINE))).toBe("y");
  });
  it("a FRONT camera sees riders come down the picture, a REAR camera sees them leave upwards", () => {
    const front = toLine({ ...DEFAULT_LINE, flip: flipFor("front") });
    const rear = toLine({ ...DEFAULT_LINE, flip: flipFor("rear") });
    expect(front.behind.y).toBeLessThan(0.5); // approaching riders start above the line
    expect(rear.behind.y).toBeGreaterThan(0.5); // leaving riders start below it
    expect(beyond(front, { x: 0.5, y: 0.7 })).toBeGreaterThan(0); // below the line = crossed
    expect(beyond(rear, { x: 0.5, y: 0.3 })).toBeGreaterThan(0); // above the line = crossed
  });
});

describe("crossing detection with a horizontal line (the logic, not just the overlay)", () => {
  const front = toLine({ ...DEFAULT_LINE, flip: flipFor("front") });
  const rear = toLine({ ...DEFAULT_LINE, flip: flipFor("rear") });

  it("finds a rider coming down the picture (front camera) and interpolates the time", () => {
    const t = ride(0.2, 0.3);
    const c = findCrossing(t.all[0]!, front)!;
    expect(c).toBeTruthy();
    expect(c.tMs).toBeCloseTo(1000, 0); // (0.5 - 0.2) / 0.3 per second
    expect(c.afterMs - c.beforeMs).toBe(FRAME);
  });
  it("finds a rider moving up the picture (rear camera)", () => {
    const t = ride(0.8, -0.3);
    const c = findCrossing(t.all[0]!, rear)!;
    expect(c.tMs).toBeCloseTo(1000, 0);
  });
  it("does not count a rider going the wrong way for this camera", () => {
    expect(findCrossing(ride(0.8, -0.3).all[0]!, front)).toBeNull();
    expect(findCrossing(ride(0.2, 0.3).all[0]!, rear)).toBeNull();
  });
  it("ignores a bicycle that stands near the line and one that never reaches it", () => {
    expect(findCrossing(ride(0.5, 0).all[0]!, front)).toBeNull();
    expect(findCrossing(ride(0.1, 0.1, 10).all[0]!, front)).toBeNull();
  });
  it("moving the line changes when (and whether) the same ride crosses it", () => {
    const t = ride(0.2, 0.3);
    const lower = toLine({ ...DEFAULT_LINE, a: { x: 0.1, y: 0.7 }, b: { x: 0.9, y: 0.7 }, flip: true });
    expect(findCrossing(t.all[0]!, lower)!.tMs).toBeCloseTo(1667, -1);
  });
  it("keeps a vertical line working (sideways riders)", () => {
    const vertical = { a: { x: 0.5, y: 0 }, b: { x: 0.5, y: 1 }, behind: { x: 0, y: 0.5 } };
    const tracker = new BoxTracker();
    for (let i = 0; i < 20; i++) tracker.update(i * FRAME, [{ box: { x: 0.27 + (0.4 * i * FRAME) / 1000 - 0.192, y: 0.4, w: 0.2, h: 0.2 }, score: 0.9 }]);
    expect(travelAxis(vertical)).toBe("x");
    expect(findCrossing(tracker.all[0]!, vertical)!.tMs).toBeCloseTo(575, 0);
  });
  it("a rider first seen just past the line (rear camera) is an estimated crossing", () => {
    // Rising riders: the line is at 0.5, so "past" is above it. This one is first seen at 0.47, a little beyond.
    const late = findLateCrossing(ride(0.47, -0.3, 8).all[0]!, rear);
    expect(late?.estimated).toBe(true);
    expect(late!.tMs).toBeLessThan(0); // extrapolated back to before the first sighting
  });
});

describe("live scene with the horizontal line", () => {
  it("registers a front-camera rider once crossed AND numbered, and not a rider crossing the other way", () => {
    const scene = new LiveScene(toLine({ ...DEFAULT_LINE, flip: flipFor("front") }));
    const got: string[] = [];
    scene.onRegistered = (r) => got.push(r.bib!);
    for (let i = 0; i < 20; i++) {
      const t = i * FRAME;
      scene.detections(t, [], [bike(0.2 + 0.3 * (t / 1000)), bike(0.8 - 0.3 * (t / 1000), 0.7)]);
    }
    const rows = scene.rows();
    expect(rows.filter((r) => r.crossedMs !== null)).toHaveLength(1); // only the one coming towards the camera
    const crossed = rows.find((r) => r.crossedMs !== null)!;
    scene.validate("42", 1500); // the validated number arrives late: fills the row, never moves it
    expect(got).toEqual([]); // no rider box holds a plate yet: recognised only
    expect(crossed.crossedMs).toBeCloseTo(1000, 0);
  });
});

describe("detection zone", () => {
  it("keeps the old default exactly: 80% x 30%, centred", () => {
    expect(zoneRect(1920, 1080)).toEqual({ x: 192, y: 378, w: 1536, h: 324 });
    expect(zoneRect(1080, 1920)).toEqual({ x: 108, y: 672, w: 864, h: 576 });
    expect(zoneRect(1920, 1080, 2)).toEqual({ x: 576, y: 459, w: 768, h: 162 });
  });
  it("a moved or resized zone reaches the very next frame, in both orientations", () => {
    zoneConfig.set({ x: 0.2, y: 0.1, w: 0.5, h: 0.4 });
    expect(zoneRect(1000, 500)).toEqual({ x: 200, y: 50, w: 500, h: 200 });
    expect(zoneRect(500, 1000)).toEqual({ x: 100, y: 100, w: 250, h: 400 });
    zoneConfig.load(null);
    expect(zoneConfig.get()).toEqual(DEFAULT_ZONE);
  });
  it("is clamped into the picture and never smaller than a bib needs", () => {
    expect(clampZone({ x: 0.9, y: 0.9, w: 0.5, h: 0.5 })).toEqual({ x: 0.5, y: 0.5, w: 0.5, h: 0.5 });
    const tiny = clampZone({ x: 0.5, y: 0.5, w: 0.01, h: 0.01 });
    expect(tiny.w).toBe(MIN_ZONE.w);
    expect(tiny.h).toBe(MIN_ZONE.h);
  });
  it("tells the listeners at once", () => {
    const seen: number[] = [];
    const off = zoneConfig.onChange((z) => seen.push(z.w));
    zoneConfig.set({ x: 0, y: 0, w: 0.6, h: 0.3 });
    off();
    zoneConfig.load(null);
    expect(seen).toEqual([0.6]);
  });
});

describe("calibration on the picture", () => {
  const view = { w: 400, h: 300 };
  const zone = { x: 0.1, y: 0.35, w: 0.8, h: 0.3 };
  const line = { y: 0.5, span: [0.1, 0.9] as [number, number] };
  it("maps the four quadrants", () => {
    expect(quadrantAt({ x: 0.2, y: 0.2 })).toBe("front-left");
    expect(quadrantAt({ x: 0.8, y: 0.2 })).toBe("front-right");
    expect(quadrantAt({ x: 0.2, y: 0.8 })).toBe("rear-left");
    expect(quadrantAt({ x: 0.8, y: 0.8 })).toBe("rear-right");
  });
  it("tells a corner, the line, the zone and a quadrant tap apart", () => {
    expect(hitTest({ x: 0.1, y: 0.35 }, view, zone, line)).toEqual({ kind: "corner", corner: "nw" });
    expect(hitTest({ x: 0.9, y: 0.65 }, view, zone, line)).toEqual({ kind: "corner", corner: "se" });
    expect(hitTest({ x: 0.5, y: 0.5 }, view, zone, line)).toEqual({ kind: "line" });
    expect(hitTest({ x: 0.5, y: 0.5 + 10 / view.h }, view, zone, line)).toEqual({ kind: "line" });
    expect(hitTest({ x: 0.5, y: 0.4 }, view, zone, line)).toEqual({ kind: "zone" });
    expect(hitTest({ x: 0.2, y: 0.1 }, view, zone, line)).toEqual({ kind: "quadrant", id: "front-left" });
    expect(hitTest({ x: 0.9, y: 0.95 }, view, zone, line)).toEqual({ kind: "quadrant", id: "rear-right" });
    expect(CORNER_PX).toBeGreaterThanOrEqual(24); // touch-sized
  });
  it("moves the zone inside the picture and resizes it from a corner, opposite corner fixed", () => {
    const m = moveZone(zone, 0.5, 0.5);
    expect([m.x, m.y, m.w, m.h].map((v) => Math.round(v * 1e6) / 1e6)).toEqual([0.2, 0.7, 0.8, 0.3]);
    const r = resizeZone(zone, "se", -0.3, 0.1);
    expect(r).toMatchObject({ x: 0.1, y: 0.35 });
    expect(r.w).toBeCloseTo(0.5, 5);
    expect(r.h).toBeCloseTo(0.4, 5);
    const tiny = resizeZone(zone, "nw", 5, 5);
    expect(tiny.w).toBeCloseTo(MIN_ZONE.w, 5);
    expect(tiny.h).toBeCloseTo(MIN_ZONE.h, 5);
    expect(tiny.x + tiny.w).toBeCloseTo(0.9, 5); // the far corner did not move
  });
  it("digital zoom scales the line about the centre and back again", () => {
    expect(lineToScreen(0.5, 2)).toBe(0.5);
    expect(lineToScreen(0.6, 2)).toBeCloseTo(0.7, 5);
    expect(lineFromScreen(lineToScreen(0.62, 2.5), 2.5)).toBeCloseTo(0.62, 5);
  });
});

describe("model files are cached by release, never by ticket", () => {
  it("the key and cache name ignore the ticket in the URL", () => {
    expect(cacheKey("f4f47e0bd428", "models/yolox-nano/inference.onnx")).toBe(cacheKey("f4f47e0bd428", "/models/yolox-nano/inference.onnx"));
    expect(cacheKey("f4f47e0bd428", "a")).not.toContain("api/v1");
    expect(cacheKey("v1", "a")).not.toBe(cacheKey("v2", "a"));
    expect(cacheName("f4f47e0bd428")).toBe("vision-assets-f4f47e0bd428");
    expect(cacheName("../evil")).toBe("vision-assets-unversioned");
  });
  it("fetches only the selected models: nothing for an unused model", () => {
    const files = filesFor({ modelSetDet: "PP-OCRv5_mobile_det", modelSetRec: "en_PP-OCRv5_mobile_rec", objects: "yolox-nano", wasmRuntime: true });
    expect(files).toContain("models/yolox-nano/inference.onnx");
    expect(files.some((f) => f.includes("yolox-tiny") || f.includes("v6") || f.includes("digits"))).toBe(false);
    expect(filesFor({ modelSetDet: "a", modelSetRec: "b", objects: "off", wasmRuntime: false })).toEqual(["models/a/inference.onnx", "models/b/inference.onnx", "models/b/dict.json"]);
  });
});

describe("protocol", () => {
  it("accepts the race state message", () => {
    expect(isToCamera({ type: "vision:raceState", state: "active" })).toBe(true);
  });
});
