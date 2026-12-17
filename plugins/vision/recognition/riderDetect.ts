/**
 * YOLOX-Nano output -> rider boxes. Pure maths, no model: see paddleEngine.ts for the session.
 * COCO class 0 is a person (the rider), class 1 a bicycle (its front is what crosses a line).
 */
import type { Box } from "./engine";

export const RIDER_INPUT = 416;
const STRIDES = [8, 16, 32];

const overlap = (a: Box, b: Box): number => {
  const w = Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x));
  const h = Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
  const both = w * h;
  return both / (a.w * a.h + b.w * b.h - both || 1);
};

/**
 * `out` is [cells, 85] flattened: centre offsets, log sizes, objectness, 80 class scores (already sigmoid).
 * `scale` is input pixels per source pixel of the letterbox (image placed top-left). Boxes come back in 0..1
 * of the source picture.
 */
export function riderBoxes(out: Float32Array, scale: number, width: number, height: number, minScore = 0.35, maxOverlap = 0.55, cls = 0): (Box & { score: number })[] {
  const found: (Box & { score: number })[] = [];
  let cell = 0;
  for (const stride of STRIDES) {
    const n = RIDER_INPUT / stride;
    for (let y = 0; y < n; y++) {
      for (let x = 0; x < n; x++, cell++) {
        const at = cell * 85;
        const score = out[at + 4]! * out[at + 5 + cls]!;
        if (!(score >= minScore)) continue;
        const w = (Math.exp(out[at + 2]!) * stride) / scale, h = (Math.exp(out[at + 3]!) * stride) / scale;
        const cx = ((out[at]! + x) * stride) / scale, cy = ((out[at + 1]! + y) * stride) / scale;
        const x0 = Math.max(0, cx - w / 2), y0 = Math.max(0, cy - h / 2);
        const x1 = Math.min(width, cx + w / 2), y1 = Math.min(height, cy + h / 2);
        if (x1 > x0 && y1 > y0) found.push({ x: x0 / width, y: y0 / height, w: (x1 - x0) / width, h: (y1 - y0) / height, score });
      }
    }
  }
  found.sort((a, b) => b.score - a.score);
  const kept: typeof found = [];
  for (const box of found) if (kept.every((k) => overlap(k, box) <= maxOverlap)) kept.push(box);
  return kept;
}
