/** Cheap image measures on the thumbnail: a few milliseconds, no model. */
import type { Box } from "../recognition/engine";
import type { Thumb } from "./types";

/** Share of pixels that changed noticeably. A mean difference would let one small moving plate vanish. */
export function motionScore(a: Thumb | null, b: Thumb, step = 24): number {
  if (!a || a.data.length !== b.data.length) return 0;
  let changed = 0;
  for (let i = 0; i < b.data.length; i++) if (Math.abs(b.data[i]! - a.data[i]!) > step) changed++;
  return changed / b.data.length;
}

/** Mean absolute horizontal gradient inside a box (0..1 coordinates): higher = less motion blur. */
export function sharpness(t: Thumb, box: Box = { x: 0, y: 0, w: 1, h: 1 }): number {
  const x0 = Math.max(0, Math.floor(box.x * t.w)), x1 = Math.min(t.w, Math.ceil((box.x + box.w) * t.w));
  const y0 = Math.max(0, Math.floor(box.y * t.h)), y1 = Math.min(t.h, Math.ceil((box.y + box.h) * t.h));
  let sum = 0, n = 0;
  for (let y = y0; y < y1; y++) {
    for (let x = x0 + 1; x < x1; x++) {
      sum += Math.abs(t.data[y * t.w + x]! - t.data[y * t.w + x - 1]!);
      n++;
    }
  }
  return n ? sum / n : 0;
}
