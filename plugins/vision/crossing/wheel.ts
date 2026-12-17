/**
 * The leading edge of the front tyre, inside a bicycle box. Classical image maths, no model: tyre rubber is the
 * darkest large thing low in the front of a bicycle. It returns null when nothing convincing is there, and the
 * caller then keeps the box corner.
 */
import type { Box } from "../recognition/engine";

export interface Tyre {
  /** Furthest dark point in the direction of travel, 0..1 of the picture. */
  x: number;
  /** Lowest point of the same shape: where the tyre meets the ground. */
  y: number;
}

export function tyreEdge(gray: Uint8Array, width: number, height: number, box: Box, direction: number): Tyre | null {
  const right = direction >= 0;
  // The front 45% of the box, a little beyond it (detector boxes are tight), lower 65%.
  const bx = box.x * width, bw = box.w * width, by = box.y * height, bh = box.h * height;
  const x0 = Math.max(0, Math.floor(right ? bx + bw * 0.55 : bx - bw * 0.08));
  const x1 = Math.min(width, Math.ceil(right ? bx + bw * 1.08 : bx + bw * 0.45));
  const y0 = Math.max(0, Math.floor(by + bh * 0.35)), y1 = Math.min(height, Math.ceil(by + bh * 1.05));
  const w = x1 - x0, h = y1 - y0;
  if (w < 6 || h < 6) return null;
  const values: number[] = [];
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) values.push(gray[y * width + x]!);
  const sorted = [...values].sort((a, b) => a - b);
  // Dark relative to what surrounds it here, so sun and shade both work.
  const limit = Math.min(80, sorted[sorted.length >> 1]! * 0.55);
  const seen = new Uint8Array(w * h);
  let best: number[] = [];
  for (let start = 0; start < values.length; start++) {
    if (seen[start] || values[start]! > limit) continue;
    const stack = [start], part: number[] = [];
    seen[start] = 1;
    while (stack.length) {
      const p = stack.pop()!;
      part.push(p);
      const px = p % w, py = (p / w) | 0;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const nx = px + dx, ny = py + dy, n = ny * w + nx;
          if (nx >= 0 && ny >= 0 && nx < w && ny < h && !seen[n] && values[n]! <= limit) {
            seen[n] = 1;
            stack.push(n);
          }
        }
      }
    }
    if (part.length > best.length) best = part;
  }
  // A tyre arc spans a fair part of the region; a shoe or a shadow speck does not.
  const xs = best.map((p) => p % w).sort((a, b) => a - b);
  const ys = best.map((p) => (p / w) | 0);
  if (best.length < 12 || Math.max(...ys) - Math.min(...ys) < h * 0.25) return null;
  // The second percentile from the front, not the extreme: one stray pixel must not move the edge.
  const edge = xs[Math.floor((xs.length - 1) * (right ? 0.98 : 0.02))]!;
  return { x: (x0 + edge + (right ? 1 : 0)) / width, y: (y0 + Math.max(...ys) + 1) / height };
}
