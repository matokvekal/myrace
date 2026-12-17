/**
 * Multi-object tracking over detector boxes (bicycles or riders). Geometry only: it never sees a number.
 * Each track keeps its identity through short gaps by predicting where it should be.
 */
import type { Box } from "../recognition/engine";

export interface Detection {
  box: Box;
  score: number;
  /** Front-tyre edge for each direction of travel, when one was found (wheel.ts). */
  tyreLeft?: { x: number; y: number } | null;
  tyreRight?: { x: number; y: number } | null;
}
export interface Observation extends Detection { tMs: number }

export interface Track {
  id: number;
  seen: Observation[];
}

export interface TrackOptions {
  /** A track not seen for this long is closed. */
  goneMs: number;
  /** Least overlap between the predicted and the detected box. */
  minOverlap: number;
}

export const DEFAULT_TRACKS: TrackOptions = { goneMs: 500, minOverlap: 0.2 };

export function iou(a: Box, b: Box): number {
  const w = Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x));
  const h = Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
  const both = w * h;
  return both / (a.w * a.h + b.w * b.h - both || 1);
}

/** Where the track should be at `tMs`, from the movement over its last few sightings. */
export function predict(t: Track, tMs: number): Box {
  const last = t.seen[t.seen.length - 1]!;
  const from = t.seen[Math.max(0, t.seen.length - 4)]!;
  const span = last.tMs - from.tMs;
  if (span <= 0) return last.box;
  const k = (tMs - last.tMs) / span;
  return { x: last.box.x + (last.box.x - from.box.x) * k, y: last.box.y + (last.box.y - from.box.y) * k, w: last.box.w, h: last.box.h };
}

export class BoxTracker {
  private open: Track[] = [];
  readonly all: Track[] = [];
  private next = 0;
  constructor(private readonly o: TrackOptions = DEFAULT_TRACKS) {}

  /** Frames must come in capture order. Returns the track id of each detection, in input order. */
  update(tMs: number, detections: Detection[]): number[] {
    this.open = this.open.filter((t) => tMs - t.seen[t.seen.length - 1]!.tMs <= this.o.goneMs);
    // Best pair first over the whole frame, so that one rider cannot take a neighbour's detection by order.
    const pairs = this.open.flatMap((t) => {
      const expected = predict(t, tMs);
      return detections.map((d, i) => ({ t, i, score: iou(expected, d.box) }));
    });
    pairs.sort((a, b) => b.score - a.score);
    const ids = new Array<number>(detections.length).fill(-1);
    const taken = new Set<Track>();
    for (const p of pairs) {
      if (p.score < this.o.minOverlap) break;
      if (taken.has(p.t) || ids[p.i] !== -1) continue;
      taken.add(p.t);
      ids[p.i] = p.t.id;
      p.t.seen.push({ tMs, ...detections[p.i]! });
    }
    detections.forEach((d, i) => {
      if (ids[i] !== -1) return;
      const track: Track = { id: ++this.next, seen: [{ tMs, ...d }] };
      this.open.push(track);
      this.all.push(track);
      ids[i] = track.id;
    });
    return ids;
  }
}
