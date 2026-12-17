import { describe, expect, it } from "vitest";
import { associate } from "../crossing/associate";
import { findCrossing, finishOrder, type Line } from "../crossing/crossing";
import { BoxTracker } from "../crossing/tracks";
import { tyreEdge } from "../crossing/wheel";

// A vertical line in the middle; riders ride from left to right.
const line: Line = { a: { x: 0.5, y: 0 }, b: { x: 0.5, y: 1 }, behind: { x: 0, y: 0.5 } };
const bike = (front: number, y: number) => ({ box: { x: front - 0.2 * 0.96, y, w: 0.2, h: 0.2 }, score: 0.9 });
const FRAME = 100;

/** Riders given as their front position at a time in ms (speed in picture widths per second). */
function ride(riders: { start: number; speed: number; y: number }[], frames = 20) {
  const tracker = new BoxTracker();
  const ids: number[][] = [];
  for (let i = 0; i < frames; i++) ids.push(tracker.update(i * FRAME, riders.map((r) => bike(r.start + (r.speed * i * FRAME) / 1000, r.y))));
  return { tracker, ids };
}

describe("crossing", () => {
  it("interpolates between frames", () => {
    const { tracker } = ride([{ start: 0.27, speed: 0.4, y: 0.4 }]);
    const c = findCrossing(tracker.all[0]!, line)!;
    expect(c.tMs).toBeCloseTo(575, 0); // (0.5 - 0.27) / 0.4 s
    expect(c.afterMs - c.beforeMs).toBe(FRAME);
  });
  it("orders by crossing time, so an overtake before the line changes the order", () => {
    const { tracker } = ride([{ start: 0.35, speed: 0.2, y: 0.2 }, { start: 0.2, speed: 0.6, y: 0.6 }]);
    const order = finishOrder(tracker.all.flatMap((t) => findCrossing(t, line) ?? []));
    expect(order.map((c) => c.trackId)).toEqual([2, 1]);
    expect(order[0]!.tiedWith).toEqual([]);
  });
  it("says so when two are too close to order", () => {
    const { tracker } = ride([{ start: 0.27, speed: 0.4, y: 0.2 }, { start: 0.268, speed: 0.4, y: 0.6 }]);
    const order = finishOrder(tracker.all.flatMap((t) => findCrossing(t, line) ?? []));
    expect(order.map((c) => c.tiedWith.length)).toEqual([1, 1]);
  });
  it("ignores a bicycle that stands on the line", () => {
    const { tracker } = ride([{ start: 0.5, speed: 0, y: 0.4 }]);
    expect(findCrossing(tracker.all[0]!, line)).toBeNull();
  });
  it("gives the number to the track that carried the plate, whenever it was read", () => {
    const { tracker } = ride([{ start: 0.3, speed: 0.4, y: 0.2 }, { start: 0.2, speed: 0.4, y: 0.6 }]);
    const order = finishOrder(tracker.all.flatMap((t) => findCrossing(t, line) ?? []));
    const plate = (i: number, start: number, y: number, text: string) => ({
      tMs: i * FRAME,
      read: { text, confidence: 0.95, box: { x: start + (0.4 * i) / 10 - 0.05, y, w: 0.02, h: 0.03 } },
    });
    // The second rider's plate is read first; the order of the reads must not matter.
    const named = associate(order, tracker.all, [plate(1, 0.2, 0.62, "22"), plate(2, 0.2, 0.62, "22"), plate(8, 0.3, 0.22, "11"), plate(9, 0.3, 0.22, "11")]);
    expect(named.map((n) => [n.position, n.bib])).toEqual([[1, "11"], [2, "22"]]);
  });
});

describe("front tyre", () => {
  // A light scene with one dark ring: a wheel. Its right edge is at x = 150 + 30, its bottom at 70 + 30.
  const width = 200, height = 120;
  const gray = new Uint8Array(width * height).fill(180);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) if (Math.abs(Math.hypot(x - 150, y - 70) - 27) <= 3) gray[y * width + x] = 20;
  const box = { x: 40 / width, y: 30 / height, w: 140 / width, h: 70 / height };

  it("finds the leading edge and the ground contact, not the box", () => {
    const tyre = tyreEdge(gray, width, height, box, 1)!;
    expect(tyre.x * width).toBeGreaterThan(176);
    expect(tyre.x * width).toBeLessThan(182);
    expect(tyre.y * height).toBeGreaterThan(97);
    expect(tyre.y * height).toBeLessThan(102);
  });
  it("says nothing where there is no tyre", () => {
    expect(tyreEdge(gray, width, height, box, -1)).toBeNull();
  });
});

describe("crossing: the cases asked for", () => {
  it("orders two riders that cross between the same two frames", () => {
    const { tracker } = ride([{ start: 0.21, speed: 0.6, y: 0.2 }, { start: 0.228, speed: 0.6, y: 0.6 }]);
    const crossings = tracker.all.flatMap((t) => findCrossing(t, line) ?? []);
    expect(new Set(crossings.map((c) => c.beforeMs)).size).toBe(1);
    const order = finishOrder(crossings);
    expect(order.map((c) => c.trackId)).toEqual([2, 1]);
    expect(order.every((c) => c.tiedWith.length === 1)).toBe(true); // 30 ms apart: not claimed
  });
  it("orders six in a group", () => {
    const riders = [0.30, 0.24, 0.18, 0.12, 0.06, 0.0].map((start, i) => ({ start, speed: 0.4, y: i % 2 ? 0.6 : 0.2 }));
    const { tracker } = ride(riders.map((r, i) => ({ ...r, y: 0.02 + i * 0.16 })), 25);
    const order = finishOrder(tracker.all.flatMap((t) => findCrossing(t, line) ?? []));
    expect(order.map((c) => c.trackId)).toEqual([1, 2, 3, 4, 5, 6]);
  });
  it("works for a line seen at a slant", () => {
    const slant: Line = { a: { x: 0.3, y: 1 }, b: { x: 0.7, y: 0 }, behind: { x: 0, y: 0.5 } };
    // Same front position: the lower rider (nearer the camera) meets the slanting line first.
    const { tracker } = ride([{ start: 0.2, speed: 0.4, y: 0.1 }, { start: 0.2, speed: 0.4, y: 0.6 }]);
    const order = finishOrder(tracker.all.flatMap((t) => findCrossing(t, slant) ?? []));
    expect(order.map((c) => c.trackId)).toEqual([2, 1]);
  });
  it("keeps the identity of a rider hidden for a few frames", () => {
    const tracker = new BoxTracker();
    for (let i = 0; i < 12; i++) tracker.update(i * FRAME, i >= 4 && i < 7 ? [] : [bike(0.2 + 0.04 * i, 0.4)]);
    expect(tracker.all).toHaveLength(1);
  });
  it("does not invent a time when the rider was hidden while crossing", () => {
    const tracker = new BoxTracker({ goneMs: 1000, minOverlap: 0.2 });
    for (let i = 0; i < 16; i++) tracker.update(i * FRAME, i >= 4 && i < 10 ? [] : [bike(0.3 + 0.03 * i, 0.4)]);
    expect(findCrossing(tracker.all[0]!, line)).toBeNull();
  });
});
