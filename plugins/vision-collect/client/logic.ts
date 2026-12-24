/** Pure rules of the collector: which frames belong to a crossing, when to capture, and the clock offset. No DOM. */
import type { FrameRef, RaceState } from "../../../src/shared/collect/dataset";

export interface CollectConfig {
  intervalMs: number;
  bufferSec: number;
  /** The window around a crossing, in time: it does not change with the capture interval. */
  preMs: number;
  postMs: number;
  maxWidth: number;
  quality: number;
  storageLimitMb: number;
  uploadKBps: number;
}

export const DEFAULT_CONFIG: CollectConfig = { intervalMs: 250, bufferSec: 300, preMs: 5000, postMs: 2500, maxWidth: 1280, quality: 0.8, storageLimitMb: 1000, uploadKBps: 300 };

const LIMITS: Record<keyof CollectConfig, [number, number]> = {
  intervalMs: [200, 5000], bufferSec: [30, 900], preMs: [0, 15_000], postMs: [0, 10_000], maxWidth: [640, 1920], quality: [0.4, 0.95], storageLimitMb: [100, 8000], uploadKBps: [50, 5000],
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
export const settleMs = (c: CollectConfig): number => c.postMs + 2 * c.intervalMs + 1000;

export interface Selection { frames: FrameRef[]; missingBefore: number; missingAfter: number }

/**
 * The frames of one crossing: every picture taken from `preMs` before to `postMs` after the ORIGINAL crossing time (half a
 * capture interval of slack at each edge). `frames` is sorted by time. Frames are only referred to, never copied, so
 * crossings close together share them. "Missing" counts the pictures the interval should have given on that side; one is
 * ordinary timer jitter and is not reported.
 */
export function selectWindow(frames: readonly { id: string; t: number }[], at: number, c: CollectConfig): Selection {
  const half = c.intervalMs / 2;
  let lo = 0, hi = frames.length;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (frames[mid]!.t < at - c.preMs - half) lo = mid + 1; else hi = mid; }
  const picked: FrameRef[] = [];
  let before = 0, after = 0;
  for (let i = lo; i < frames.length && frames[i]!.t <= at + c.postMs + half; i++) {
    const offset = frames[i]!.t - at;
    if (offset < -half) before++;
    else if (offset > half) after++;
    picked.push({ frameId: frames[i]!.id, offsetMs: Math.round(offset) });
  }
  const short = (ms: number, got: number) => {
    const n = Math.floor(ms / c.intervalMs) - got;
    return n > 1 || (n > 0 && !picked.length) ? n : 0;
  };
  return { frames: picked, missingBefore: short(c.preMs, before), missingAfter: short(c.postMs, after) };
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
