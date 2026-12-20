/**
 * DB text detector output -> axis-aligned boxes. Deliberately no OpenCV: connected components on the
 * thresholded map, scored by mean probability and grown by the DB "unclip" distance (area*ratio/perimeter).
 * Rotated text gets a looser box; perspective correction is added only if experiments show it is needed.
 */
import type { Box } from "./engine";

export interface DbOptions { thresh: number; boxThresh: number; unclipRatio: number; minSize: number }

export function dbBoxes(prob: Float32Array, width: number, height: number, o: DbOptions): (Box & { score: number })[] {
  const seen = new Uint8Array(width * height);
  const stack = new Int32Array(width * height);
  const boxes: (Box & { score: number })[] = [];
  for (let start = 0; start < prob.length; start++) {
    if (seen[start] || prob[start]! <= o.thresh) continue;
    let top = 0, count = 0, sum = 0;
    let minX = width, minY = height, maxX = 0, maxY = 0;
    stack[top++] = start;
    seen[start] = 1;
    while (top) {
      const p = stack[--top]!;
      const x = p % width, y = (p / width) | 0;
      count++;
      sum += prob[p]!;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx, ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
          const n = ny * width + nx;
          if (!seen[n] && prob[n]! > o.thresh) {
            seen[n] = 1;
            stack[top++] = n;
          }
        }
      }
    }
    const w = maxX - minX + 1, h = maxY - minY + 1;
    const score = sum / count;
    if (w < o.minSize || h < o.minSize || score < o.boxThresh) continue;
    const grow = (w * h * o.unclipRatio) / (2 * (w + h));
    const x0 = Math.max(0, minX - grow), y0 = Math.max(0, minY - grow);
    boxes.push({ x: x0, y: y0, w: Math.min(width, maxX + 1 + grow) - x0, h: Math.min(height, maxY + 1 + grow) - y0, score });
  }
  return boxes;
}
