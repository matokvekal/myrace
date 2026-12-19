/**
 * When did each tracked bicycle's front reach the reference line, and in which order.
 *
 * Deliberately separate from number recognition: a crossing has a track id and a time, never a number. Numbers
 * are attached to tracks afterwards (associate.ts), so how long OCR took cannot change a position.
 *
 * The "front wheel" is ESTIMATED from the bicycle detector's box: its leading bottom corner. There is no wheel
 * detector. Coordinates are picture pixels divided by width and height; the line is given the same way.
 */
import type { Observation, Track } from "./tracks";

/** Which point of a sighting is taken as the front of the bicycle. Measured against each other. */
export type FrontPoint = "centre" | "corner" | "tyre";

export interface Point { x: number; y: number }
/** Riders cross from the side where `behind` lies to the other side. */
export interface Line { a: Point; b: Point; behind: Point }

export interface Crossing {
  trackId: number;
  /** Interpolated between the two frames on either side of the line. */
  tMs: number;
  /** Half-width of the time interval, from box jitter and how fast the front moved. */
  uncertaintyMs: number;
  beforeMs: number;
  afterMs: number;
  /** True when the rider was first seen already at or just past the line (rear camera, late sighting): the time is extrapolated backwards. */
  estimated?: boolean;
}

export interface Placed extends Crossing {
  position: number;
  /** Ids this crossing cannot be told apart from: their time intervals overlap. */
  tiedWith: number[];
}

export interface CrossingOptions {
  /** Pull the estimated wheel point inwards from the box corner, as a share of the box. */
  insetX: number;
  insetY: number;
  /** Detector box edge noise, as a share of the box width. */
  jitter: number;
  /** A track must move at least this many box widths in all: standing bicycles do not cross. */
  minTravel: number;
  /** No estimate across a gap longer than this. */
  maxGapMs: number;
  point?: FrontPoint;
}

export const DEFAULT_CROSSING: CrossingOptions = { insetX: 0.04, insetY: 0.04, jitter: 0.03, minTravel: 0.25, maxGapMs: 400 };

/**
 * Which way riders move across the picture. A line that runs mostly left-right (the default, finish line across the picture) is
 * crossed by riders moving up or down the picture ("y"); a mostly vertical line by riders moving sideways ("x").
 */
export type Axis = "x" | "y";
export const travelAxis = (line: Line): Axis => (Math.abs(line.b.x - line.a.x) >= Math.abs(line.b.y - line.a.y) ? "y" : "x");

/** The estimated front-wheel point of one sighting. "tyre" falls back to the corner when no tyre was found. */
export function frontPoint(o: Observation, direction: number, options: CrossingOptions = DEFAULT_CROSSING, axis: Axis = "x"): Point {
  const { x, y, w, h } = o.box;
  // Riders move up or down the picture: the wheels are at the bottom of the box, centred. (Approaching: the front wheel. Moving
  // away: the rear wheel, a bike length behind the front one; the crossing is marked estimated by its uncertainty, never by a guess.)
  if (axis === "y") return { x: x + w / 2, y: y + h * (1 - options.insetY) };
  if (options.point === "centre") return { x: x + w / 2, y: y + h * (1 - options.insetY) };
  if (options.point === "tyre") {
    const tyre = direction >= 0 ? o.tyreRight : o.tyreLeft;
    if (tyre) return tyre;
  }
  return { x: direction >= 0 ? x + w * (1 - options.insetX) : x + w * options.insetX, y: y + h * (1 - options.insetY) };
}

/** Signed distance from the line, positive beyond it (the side away from `behind`). */
export function beyond(line: Line, p: Point): number {
  const dx = line.b.x - line.a.x, dy = line.b.y - line.a.y;
  const side = (q: Point) => (dx * (q.y - line.a.y) - dy * (q.x - line.a.x)) / (Math.hypot(dx, dy) || 1);
  return side(p) * -Math.sign(side(line.behind) || 1);
}

/** `line` may move with time: a hand-held camera. */
export function findCrossing(track: Track, line: Line | ((tMs: number) => Line), options: CrossingOptions = DEFAULT_CROSSING): Crossing | null {
  const seen = track.seen;
  if (seen.length < 2) return null;
  const first = seen[0]!, last = seen[seen.length - 1]!;
  const lineAt = typeof line === "function" ? line : () => line;
  const axis = travelAxis(lineAt(first.tMs));
  const direction = axis === "y" ? last.box.y + last.box.h - (first.box.y + first.box.h) : last.box.x + last.box.w / 2 - (first.box.x + first.box.w / 2);
  const distance = seen.map((o) => beyond(lineAt(o.tMs), frontPoint(o, direction, options, axis)));
  const width = seen.reduce((s, o) => s + o.box.w, 0) / seen.length;
  if (Math.max(...distance) - Math.min(...distance) < options.minTravel * width) return null;
  for (let i = 1; i < seen.length; i++) {
    const d0 = distance[i - 1]!, d1 = distance[i]!;
    if (!(d0 < 0 && d1 >= 0)) continue;
    // One noisy box over the line is not a crossing: it must stay beyond on the next sighting.
    if (i + 1 < seen.length && distance[i + 1]! < 0) continue;
    const before = seen[i - 1]!, after = seen[i]!;
    const gap = after.tMs - before.tMs;
    if (gap > options.maxGapMs) return null;
    const tMs = before.tMs + (gap * -d0) / (d1 - d0);
    // Speed across the line over a few frames, steadier than the two nearest ones.
    const lo = Math.max(0, i - 3), hi = Math.min(seen.length - 1, i + 2);
    const rate = (distance[hi]! - distance[lo]!) / (seen[hi]!.tMs - seen[lo]!.tMs || 1);
    const uncertaintyMs = Math.min(1000, Math.max(gap / 2, rate > 0 ? (options.jitter * width) / rate : 1000));
    return { trackId: track.id, tMs, uncertaintyMs, beforeMs: before.tMs, afterMs: after.tMs };
  }
  return null;
}

/** Order by crossing time only. */
export function finishOrder(crossings: Crossing[]): Placed[] {
  const sorted = [...crossings].sort((a, b) => a.tMs - b.tMs);
  return sorted.map((c, i) => ({
    ...c,
    position: i + 1,
    tiedWith: sorted.filter((o) => o !== c && Math.abs(o.tMs - c.tMs) < o.uncertaintyMs + c.uncertaintyMs).map((o) => o.trackId),
  }));
}

/**
 * A rider first SEEN at or just beyond the line (a rear-facing camera, or no view of the approach): there was no sighting
 * before the line, so findCrossing finds nothing. The crossing time is extrapolated backwards from the speed over the first
 * sightings and is marked `estimated` with a wide uncertainty. Refuses when the rider was already far past the line, when
 * it was not moving away, or when the extrapolation would reach back more than `maxBackMs`. It is a time, never a number.
 */
export function findLateCrossing(track: Track, line: Line, options: CrossingOptions = DEFAULT_CROSSING, maxBackMs = 600, nearWidths = 1.2): Crossing | null {
  const seen = track.seen;
  if (seen.length < 3) return null;
  const first = seen[0]!, last = seen[seen.length - 1]!;
  const axis = travelAxis(line);
  const direction = axis === "y" ? last.box.y + last.box.h - (first.box.y + first.box.h) : last.box.x + last.box.w / 2 - (first.box.x + first.box.w / 2);
  const distance = seen.map((o) => beyond(line, frontPoint(o, direction, options, axis)));
  const width = seen.reduce((s, o) => s + o.box.w, 0) / seen.length;
  const d0 = distance[0]!;
  if (d0 < 0 || d0 > nearWidths * width) return null;
  const k = Math.min(seen.length - 1, 4);
  const rate = (distance[k]! - d0) / (seen[k]!.tMs - first.tMs || 1);
  if (!(rate > 0) || distance[seen.length - 1]! - d0 < options.minTravel * width) return null;
  const back = d0 / rate;
  if (back > maxBackMs) return null;
  const gap = seen[1]!.tMs - first.tMs;
  return { trackId: track.id, tMs: first.tMs - back, uncertaintyMs: Math.min(1000, Math.max(250, back * 0.5 + gap)), beforeMs: first.tMs - back, afterMs: first.tMs, estimated: true };
}
