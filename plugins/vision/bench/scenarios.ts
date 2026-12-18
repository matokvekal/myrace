/**
 * The shared benchmark dataset: SYNTHETIC scenes defined by numbers, so every strategy sees identical pixels
 * and the truth is exact. No riders, shadows or real motion blur: results compare strategies, they are not
 * course accuracy.
 */
export interface Plate {
  bib: string;
  enter: number;
  leave: number;
  /** Centre at entry and exit, in a 1920x1080 frame. The zone spans x 192..1728, y 378..702. */
  from: [number, number];
  to: [number, number];
  /** Digit height at entry and exit. */
  size: [number, number];
  yaw: number;
  blur?: number;
}

export interface Scenario {
  name: string;
  duration: number;
  plates: Plate[];
}

export const BENCH_FPS = 12;

/** Deterministic pseudo-random numbers in 0..1. */
function random(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

const BIBS = ["9", "27", "148", "1305", "61", "502", "73", "2048", "34", "256", "1870", "11", "88", "403", "9001", "5", "60", "712", "3344", "97"];

/**
 * `count` riders arriving in bunches. Lanes keep plates apart except where `overlap` pulls them together
 * (a later plate is drawn on top of an earlier one).
 */
function group(name: string, count: number, o: { seed: number; lanes: number; gap: number; visible: [number, number]; yaw: [number, number]; overlap?: boolean }): Scenario {
  const r = random(o.seed);
  const between = ([a, b]: [number, number]) => a + r() * (b - a);
  const plates: Plate[] = [];
  let at = 1;
  for (let i = 0; i < count; i++) {
    const lane = i % o.lanes;
    const x = 360 + lane * (1200 / Math.max(1, o.lanes - 1 || 1));
    const visible = between(o.visible);
    const yaw = between(o.yaw) * (r() < 0.5 ? -1 : 1);
    const pull = o.overlap && i % 2 ? -(1200 / Math.max(1, o.lanes - 1)) * 0.82 : 0;
    const xx = (o.lanes === 1 ? 960 : x) + pull;
    plates.push({ bib: BIBS[i]!, enter: at, leave: at + visible, from: [xx - 50, 470], to: [xx + 60, 620], size: [32, 52], yaw, blur: r() < 0.25 ? 1 : 0 });
    at += o.overlap && i % 2 === 0 ? 0.1 : o.gap;
  }
  return { name, duration: Math.ceil(Math.max(...plates.map((p) => p.leave)) + 1.5), plates };
}

export const SCENARIOS: Scenario[] = [
  group("riders-1", 1, { seed: 1, lanes: 1, gap: 1, visible: [1.2, 1.2], yaw: [15, 15] }),
  group("riders-2", 2, { seed: 2, lanes: 2, gap: 0.2, visible: [1.2, 1.4], yaw: [10, 30] }),
  group("riders-4", 4, { seed: 3, lanes: 4, gap: 0.25, visible: [1.0, 1.6], yaw: [10, 30] }),
  group("riders-6", 6, { seed: 4, lanes: 4, gap: 0.3, visible: [0.9, 1.5], yaw: [10, 35] }),
  group("riders-10", 10, { seed: 5, lanes: 4, gap: 0.3, visible: [0.8, 1.5], yaw: [10, 35] }),
  group("riders-20", 20, { seed: 6, lanes: 5, gap: 0.25, visible: [0.8, 1.4], yaw: [10, 35] }),
  group("overlap-6", 6, { seed: 7, lanes: 4, gap: 0.7, visible: [1.2, 1.6], yaw: [5, 25], overlap: true }),
  group("oblique-6", 6, { seed: 8, lanes: 3, gap: 0.45, visible: [1.1, 1.6], yaw: [45, 62] }),
];
