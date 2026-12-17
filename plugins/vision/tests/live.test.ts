import { describe, expect, it } from "vitest";
import { LiveScene, type Det } from "../crossing/live";
import type { Line } from "../crossing/crossing";

const line: Line = { a: { x: 0.5, y: 0 }, b: { x: 0.5, y: 1 }, behind: { x: 0, y: 0.5 } };
const bike = (front: number, y: number): Det => ({ box: { x: front - 0.2 * 0.96, y, w: 0.2, h: 0.2 }, score: 0.9 });
const person = (front: number, y: number): Det => ({ box: { x: front - 0.15, y: y - 0.12, w: 0.1, h: 0.25 }, score: 0.9 });
/** A plate on the handlebar, in a picture of its own zone (the whole picture here). */
const read = (front: number, y: number, text: string) => ({ text, confidence: 0.95, box: { x: front - 0.12, y: y + 0.02, w: 0.06, h: 0.05 } });
const ZONE = { x: 0, y: 0, w: 1, h: 1 };

function ride(scene: LiveScene, riders: { start: number; speed: number; y: number }[], to = 20, from = 0) {
  for (let i = from; i < to; i++) {
    const t = i * 100;
    scene.detections(t, riders.map((r) => person(r.start + (r.speed * t) / 1000, r.y)), riders.map((r) => bike(r.start + (r.speed * t) / 1000, r.y)));
  }
}

describe("live scene", () => {
  it("joins a rider and a bicycle, keeps separate ids for several riders, ignores people without a bicycle", () => {
    const scene = new LiveScene(line);
    scene.detections(0, [person(0.3, 0.3), person(0.3, 0.6), { box: { x: 0.8, y: 0.1, w: 0.05, h: 0.2 }, score: 0.9 }], [bike(0.3, 0.3), bike(0.3, 0.6)]);
    const d = scene.drawn();
    expect(d.riders.map((r) => r.id).sort()).toEqual([1, 2]);
    expect(d.riders.every((r) => r.box.h > 0.2)).toBe(true); // rider + bicycle together
  });

  it("registers only when the rider crossed AND the number was validated; beeps once; a late number never moves the row", () => {
    const scene = new LiveScene(line);
    const beeps: string[] = [];
    scene.onRegistered = (r) => beeps.push(r.bib!);
    // two riders; B crosses later than A but is recognised first
    const riders = [{ start: 0.1, speed: 0.6, y: 0.2 }, { start: 0.05, speed: 0.4, y: 0.6 }];
    ride(scene, riders, 6); // up to 0.5 s: nobody is across yet
    // B's plate is read at 0.5 s and validated at once, long before B reaches the line
    scene.plate(500, ZONE, [read(0.05 + 0.4 * 0.5, 0.6, "22"), read(0.05 + 0.4 * 0.5, 0.6, "22")]);
    scene.validate("22", 500);
    expect(scene.rows().map((r) => r.state)).toEqual(["recognised"]);
    expect(beeps).toEqual([]);
    ride(scene, riders, 30, 6);
    // A crossed first and nobody read its plate yet: crossed, no number
    let rows = scene.rows();
    expect(rows.filter((r) => r.state === "crossed").length).toBe(1);
    expect(rows.find((r) => r.state === "recognised" || r.state === "registered")!.bib).toBe("22");
    // now A's plate is read late (capture time 800 ms) and validated: the row keeps its crossing time and first position
    const before = scene.rows().find((r) => r.state === "crossed")!;
    scene.plate(800, ZONE, [read(0.1 + 0.6 * 0.8, 0.2, "11"), read(0.1 + 0.6 * 0.8, 0.2, "11")]);
    scene.validate("11", 800);
    rows = scene.rows();
    const a = rows.find((r) => r.bib === "11")!;
    expect(a.state).toBe("registered");
    expect(a.crossedMs).toBe(before.crossedMs);
    expect(a.position).toBe(1);
    expect(rows.find((r) => r.bib === "22")!.position).toBe(2);
    expect(beeps).toEqual(["22", "11"]); // 22 became registered when it crossed, 11 when its number arrived
    // validating again changes nothing and does not beep again
    scene.validate("11", 900);
    expect(beeps.filter((b) => b === "11").length).toBe(1);
  });

  it("lists a number read on a plate no rider held as recognised only", () => {
    const scene = new LiveScene(line);
    scene.detections(0, [], []);
    scene.plate(0, ZONE, [read(0.5, 0.5, "33"), read(0.5, 0.5, "33")]);
    scene.validate("33", 0);
    const r = scene.rows()[0]!;
    expect(r.state).toBe("recognised");
    expect(r.trackId).toBeNull();
    expect(r.note).toMatch(/no rider box/);
  });

  it("a rider who stands still never crosses", () => {
    const scene = new LiveScene(line);
    ride(scene, [{ start: 0.45, speed: 0, y: 0.4 }], 20);
    expect(scene.rows()).toEqual([]);
  });

  it("Strategy G, rear camera: first seen just past the line, number read AFTER the crossing, crossing time never changes", () => {
    const scene = new LiveScene(line);
    const crossed: { trackId: number; tMs: number; estimated?: boolean }[] = [];
    scene.onCrossed = (c) => crossed.push({ trackId: c.trackId, tMs: c.crossing.tMs, estimated: c.crossing.estimated });
    // the rider's front is already at 0.52 when first seen, moving away at 0.5 picture widths per second
    for (let i = 0; i < 12; i++) {
      const t = i * 100, front = 0.52 + (0.5 * t) / 1000;
      scene.detections(t, [person(front, 0.4)], [bike(front, 0.4)]);
    }
    expect(crossed).toHaveLength(1);
    expect(crossed[0]!.estimated).toBe(true);
    expect(crossed[0]!.tMs).toBeLessThan(0); // extrapolated back to before the first sighting
    const first = scene.rows()[0]!;
    expect(first.state).toBe("crossed");
    // the plate is read 1 s later, on frames captured AFTER the crossing, and validated even later
    scene.plate(800, ZONE, [read(0.52 + 0.4, 0.4, "77"), read(0.52 + 0.4, 0.4, "77")]);
    scene.validate("77", 800);
    const row = scene.rows()[0]!;
    expect(row.state).toBe("registered");
    expect(row.crossedMs).toBe(first.crossedMs); // the delayed number never moves the time
    expect(scene.detail(row.trackId!)!.best!.text).toBe("77");
  });

  it("a rider first seen far past the line is not called a crossing", () => {
    const scene = new LiveScene(line);
    for (let i = 0; i < 8; i++) scene.detections(i * 100, [], [bike(0.95 + i * 0.001, 0.4)]);
    expect(scene.rows()).toEqual([]);
  });

  it("reports every crossing the moment it is found, with or without a number", () => {
    const scene = new LiveScene(line);
    const ids: number[] = [];
    scene.onCrossed = (c) => ids.push(c.trackId);
    ride(scene, [{ start: 0.1, speed: 0.6, y: 0.2 }, { start: 0.05, speed: 0.4, y: 0.6 }], 30);
    expect(ids.length).toBe(2);
    expect(new Set(ids).size).toBe(2);
  });

  it("moving the line does not create crossings from the past", () => {
    const scene = new LiveScene(line);
    const crossed: number[] = [];
    scene.onCrossed = (c) => crossed.push(c.trackId);
    // a rider travelling from 0.1 to 0.45: the line at 0.5 is not reached
    for (let i = 0; i < 8; i++) scene.detections(i * 100, [person(0.1 + i * 0.05, 0.4)], [bike(0.1 + i * 0.05, 0.4)]);
    expect(crossed).toEqual([]);
    // the line is dragged to 0.2 (the rider is already past it): history is not re-judged
    scene.setLine({ a: { x: 0.2, y: 0 }, b: { x: 0.2, y: 1 }, behind: { x: 0, y: 0.5 } });
    scene.detections(800, [person(0.5, 0.4)], [bike(0.5, 0.4)]);
    scene.detections(900, [person(0.55, 0.4)], [bike(0.55, 0.4)]);
    expect(crossed).toEqual([]);
  });

  it("a track lost and found again just past the line is not a second crossing", () => {
    const scene = new LiveScene(line);
    const crossed: number[] = [];
    scene.onCrossed = (c) => crossed.push(c.trackId);
    for (let i = 0; i < 12; i++) scene.detections(i * 100, [person(0.1 + i * 0.07, 0.4)], [bike(0.1 + i * 0.07, 0.4)]);
    expect(crossed).toHaveLength(1);
    // lost for a second (more than the tracker keeps), then found again right next to where it was
    for (let i = 0; i < 6; i++) scene.detections(2300 + i * 100, [person(0.95 + i * 0.01, 0.4)], [bike(0.95 + i * 0.01, 0.4)]);
    expect(crossed).toHaveLength(1);
  });

  it("the same unplaced number is one row; a failing listener costs nothing", () => {
    const scene = new LiveScene(line);
    scene.detections(0, [], []);
    for (let i = 0; i < 5; i++) scene.validate("44", i * 100);
    expect(scene.rows().filter((r) => r.bib === "44")).toHaveLength(1);
    const s2 = new LiveScene(line);
    s2.onCrossed = () => { throw new Error("disk full"); };
    s2.onRegistered = () => { throw new Error("no audio"); };
    ride(s2, [{ start: 0.1, speed: 0.6, y: 0.2 }], 20);
    expect(s2.rows()).toHaveLength(1);
  });

  it("survives more than 400 tracks while a real rider is still crossing", () => {
    const scene = new LiveScene(line);
    // 450 flickering false bicycles far from the line, then one real rider
    for (let i = 0; i < 450; i++) scene.detections(i * 5, [], [bike(0.05 + (i % 7) * 0.001, 0.02 + (i % 50) * 0.018)]);
    const base = 2250;
    expect(() => { for (let i = 0; i < 20; i++) scene.detections(base + i * 100, [], [bike(0.2 + i * 0.05, 0.9)]); }).not.toThrow();
    expect(scene.rows().length).toBeGreaterThanOrEqual(1);
  });
});
