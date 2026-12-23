/** Pure rules of the collector: which frames belong to a crossing, when to capture, and the clock offset. No DOM. */
import type { FrameRef, RaceState } from "../../../src/shared/collect/dataset";

export interface CollectConfig {
  intervalMs: number;
  bufferSec: number;
  before: number;
  after: number;
  maxWidth: number;
  quality: number;
  storageLimitMb: number;
  uploadKBps: number;
}

export const DEFAULT_CONFIG: CollectConfig = { intervalMs: 250, bufferSec: 300, before: 10, after: 5, maxWidth: 1280, quality: 0.8, storageLimitMb: 1000, uploadKBps: 300 };

const LIMITS: Record<keyof CollectConfig, [number, number]> = {
  intervalMs: [200, 5000], bufferSec: [30, 900], before: [0, 60], after: [0, 40], maxWidth: [640, 1920], quality: [0.4, 0.95], storageLimitMb: [100, 8000], uploadKBps: [50, 5000],
};

export function sanitizeConfig(raw: unknown): CollectConfig {
  const out = { ...DEFAULT_CONFIG };
  if (raw && typeof raw === "object") {
    for (const key of Object.keys(LIMITS) as (keyof CollectConfig)[]) {
      const v = (raw as Record<string, unknown>)[key];
      if (typeof v === "number" && Number.isFinite(v)) out[key] = Math.min(LIMITS[key][1], Math.max(LIMITS[key][0], v));
    }
  }
  return out;
}

/** How long after a crossing its last "after" frame may still arrive. */
export const settleMs = (c: CollectConfig): number => (c.after + 2) * c.intervalMs + 1000;

export interface Selection { frames: FrameRef[]; missingBefore: number; missingAfter: number }

/**
 * The frames of one crossing: `before` frames, the nearest one, `after` frames, by the ORIGINAL crossing time.
 * `frames` is sorted by time. Nothing is selected when the camera has no picture near the crossing: a frame from another moment
 * would carry a wrong label.
 */
export function selectWindow(frames: readonly { id: string; t: number }[], at: number, c: CollectConfig): Selection {
  const none: Selection = { frames: [], missingBefore: c.before, missingAfter: c.after };
  if (!frames.length) return none;
  let lo = 0, hi = frames.length;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (frames[mid]!.t < at) lo = mid + 1; else hi = mid; }
  let near = lo;
  if (near === frames.length || (near > 0 && at - frames[near - 1]!.t <= frames[near]!.t - at)) near--;
  if (Math.abs(frames[near]!.t - at) > Math.max(2 * c.intervalMs, 1500)) return none;
  // A frame much older or newer than its place in the window belongs to another moment (the camera had paused).
  const reach = (n: number) => (n + 1) * c.intervalMs * 1.5 + 500;
  const before = frames.slice(Math.max(0, near - c.before), near).filter((f) => at - f.t <= reach(c.before));
  const after = frames.slice(near + 1, near + 1 + c.after).filter((f) => f.t - at <= reach(c.after));
  return {
    frames: [...before, frames[near]!, ...after].map((f) => ({ frameId: f.id, offsetMs: Math.round(f.t - at) })),
    missingBefore: c.before - before.length,
    missingAfter: c.after - after.length,
  };
}

export type Activity = "waiting" | "collecting" | "finished";

/** Today's date of `now` as the app stores race dates (both formats). */
function isRaceDay(date: string | null, now: number): boolean {
  if (!date) return false;
  const d = new Date(now);
  const p = (n: number) => String(n).padStart(2, "0");
  const iso = `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
  return date.startsWith(iso) || date === `${p(d.getDate())}/${p(d.getMonth() + 1)}/${d.getFullYear()}`;
}

const minutesOfDay = (hhmm: string | null): number | null => {
  const m = /^(\d{1,2}):(\d{2})/.exec(hhmm ?? "");
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
};

/**
 * Should frames be captured now? Active while any wave is running, plus a tail after it finishes so the "after" frames of its
 * last riders exist. Offline since before a scheduled start on race day: capture anyway (the start cannot be heard).
 */
export function raceActivity(race: RaceState | null, now: number, c: CollectConfig, offline: boolean): Activity {
  if (!race) return "waiting";
  const tail = settleMs(c) + 10_000;
  const active = race.waves.some((w) => w.startedAt !== null && (w.finishedAt === null ? w.status !== "finished" : now - w.finishedAt < tail));
  if (active) return "collecting";
  if (race.finalized || (race.waves.length > 0 && race.waves.every((w) => w.status === "finished"))) return "finished";
  if (offline && isRaceDay(race.date, now)) {
    const d = new Date(now), minutes = d.getHours() * 60 + d.getMinutes();
    if (race.waves.some((w) => { const s = minutesOfDay(w.startTime); return w.startedAt === null && s !== null && minutes >= s - 2; })) return "collecting";
  }
  return "waiting";
}

export interface ClockSample { offsetMs: number; rttMs: number }

/** server = device + offset. The sample with the shortest round trip among the recent ones is the least wrong. */
export function clockSample(sentAt: number, receivedAt: number, serverTime: number): ClockSample {
  return { offsetMs: Math.round(serverTime - (sentAt + receivedAt) / 2), rttMs: Math.max(0, Math.round(receivedAt - sentAt)) };
}
export const bestClock = (samples: readonly ClockSample[]): ClockSample =>
  samples.reduce<ClockSample>((best, s) => (s.rttMs < best.rttMs ? s : best), samples[0] ?? { offsetMs: 0, rttMs: Number.MAX_SAFE_INTEGER });
