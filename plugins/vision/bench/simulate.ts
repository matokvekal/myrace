/**
 * Offline replay: the real strategy and tracker code, fed with OCR results recorded once per frame, on a virtual
 * clock. An OCR job takes as long as the chosen speed profile says, so runs repeat exactly and slower or
 * faster devices can be asked about. Capture never waits for OCR.
 */
import { compareToManifest, type Comparison } from "../harness/compare";
import { createStrategy as createBaseline } from "../baseline/strategies";
import { createStrategy, type StrategyId } from "../pipeline/strategies";
import type { Job, JobResult } from "../pipeline/types";
import type { Box, OcrRead } from "../recognition/engine";
import { DEFAULT_TRACKER, type TrackerEvent, type TrackerOptions } from "../tracking/passageTracker";
import type { Scenario } from "./scenarios";

export interface CachedRead { box: Box; text: string; confidence: number; digits: string; digitsConfidence: number }
export interface CachedFrame { thumb: Uint8Array; reads: CachedRead[] }
export interface Profile { detMs: number; recMs: number }

/** "baseline" is the frozen Baseline A (latest-frame policy and tracker before the QA fixes). */
export type RunId = StrategyId | "baseline";

export interface Outcome {
  comparison: Comparison;
  /** Same number seen again within the repeat window: listed, not registered (the baseline registers them). */
  suppressedRepeats: number;
  /** Capture of a plate's first read -> decision, ms. */
  delays: number[];
  detectCalls: number;
  boxesRecognized: number;
  peakBuffered: number;
  droppedFrames: number;
  /** Time OCR was still working after the last frame was taken. */
  backlogMs: number;
}

export interface SimOptions {
  strategy: RunId;
  profile: Profile;
  fps: number;
  thumb: { w: number; h: number };
  digitsOnly?: boolean;
  /** Sensor noise and a one-pixel shake in the motion thumbnails: nothing ever looks perfectly still. */
  shaky?: boolean;
  tracker?: Partial<TrackerOptions>;
  /** Told about every piece of OCR work: which captured frames were actually looked at. */
  onJob?: (job: Job) => void;
}

export function simulate(scenario: Scenario, frames: CachedFrame[], o: SimOptions): Outcome {
  const options: TrackerOptions = { ...DEFAULT_TRACKER, startList: new Set(scenario.plates.map((p) => p.bib)), ...o.tracker };
  const strategy = o.strategy === "baseline" ? createBaseline("latest", options, "sim") : createStrategy(o.strategy, options, "sim");
  const events: (TrackerEvent & { decidedMs: number })[] = [];
  let detectCalls = 0, boxesRecognized = 0;
  let running: { job: Job; endsMs: number } | null = null;

  const answer = (job: Job): JobResult => {
    const frame = frames[job.frame.seq]!;
    const toRead = (r: CachedRead): OcrRead => ({ box: r.box, text: o.digitsOnly ? r.digits : r.text, confidence: o.digitsOnly ? r.digitsConfidence : r.confidence });
    if (job.kind === "detect") return { boxes: frame.reads.map((r) => r.box), reads: [] };
    if (job.kind === "full") return { boxes: frame.reads.map((r) => r.box), reads: frame.reads.map(toRead) };
    return { boxes: job.boxes, reads: job.boxes.flatMap((b) => frame.reads.filter((r) => r.box.x === b.x && r.box.y === b.y).map(toRead)) };
  };
  const start = (nowMs: number) => {
    const job = running ? null : strategy.take();
    if (!job) return;
    o.onJob?.(job);
    let cost = 0;
    if (job.kind !== "read") { cost += o.profile.detMs; detectCalls++; }
    const n = job.kind === "full" ? frames[job.frame.seq]!.reads.length : job.kind === "read" ? job.boxes.length : 0;
    cost += n * o.profile.recMs;
    boxesRecognized += n;
    running = { job, endsMs: nowMs + Math.max(1, cost) };
  };
  const finishUntil = (nowMs: number) => {
    while (running && running.endsMs <= nowMs) {
      const { job, endsMs } = running;
      running = null;
      events.push(...strategy.done(job, answer(job)).map((e) => ({ ...e, decidedMs: endsMs })));
      start(endsMs);
    }
  };

  const shake = (data: Uint8Array, i: number) => {
    let seed = (i + 1) * 2654435761;
    const out = new Uint8Array(data.length);
    const dx = i % 3 === 0 ? 1 : i % 3 === 1 ? -1 : 0;
    for (let p = 0; p < data.length; p++) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      out[p] = Math.max(0, Math.min(255, data[Math.max(0, Math.min(data.length - 1, p + dx))]! + (seed >>> 28) - 8));
    }
    return out;
  };
  let lastMs = 0;
  frames.forEach((f, i) => {
    const tMs = (i * 1000) / o.fps;
    finishUntil(tMs);
    lastMs = tMs;
    strategy.capture({ seq: i, tMs, thumb: { data: o.shaky ? shake(f.thumb, i) : f.thumb, ...o.thumb } });
    start(tMs);
  });
  strategy.end();
  let now = lastMs;
  start(now);
  while (running) {
    now = (running as { endsMs: number }).endsMs;
    finishUntil(now);
  }
  events.push(...strategy.flush().map((e) => ({ ...e, decidedMs: now })));

  const all = events.flatMap((e) => (e.kind === "passage" ? [e] : []));
  const passages = o.strategy === "baseline" ? all : all.filter((e) => !e.repeat);
  const manifest = { passages: scenario.plates.map((p) => ({ bib: p.bib, fromSec: p.enter, toSec: p.leave })) };
  return {
    suppressedRepeats: all.length - passages.length,
    comparison: compareToManifest(manifest, passages.map((p) => ({ bib: p.bib, atSec: p.lineMs / 1000 })), 0.7),
    delays: passages.map((p) => p.decidedMs - p.firstSeenMs),
    detectCalls,
    boxesRecognized,
    peakBuffered: strategy.stats.peakBuffered,
    droppedFrames: strategy.stats.dropped,
    backlogMs: now - lastMs,
  };
}
