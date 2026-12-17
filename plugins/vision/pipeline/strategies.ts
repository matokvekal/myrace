/**
 * Frame strategies. Each one answers: which captured frame does OCR work on next, and what becomes a passage.
 *   A latest   the current behaviour: a frame is used only if OCR is idle when it arrives; the rest are lost.
 *   B burst    idle sampling, every frame while something moves, a bounded queue worked off later.
 *   C rolling  a rolling buffer; after movement ends, the sharpest frames of the whole event are read.
 *   D tracks   detector only, each plate followed across frames; only plates still unknown are recognized.
 * (E, other OCR models and numeric-only decoding, is an engine setting and combines with any of these.)
 * No timers and no DOM: the caller owns the clock.
 */
import { isBibText, type Box, type OcrRead } from "../recognition/engine";
import { PassageTracker, type TrackerEvent, type TrackerOptions } from "../tracking/passageTracker";
import { motionScore, sharpness } from "./motion";
import type { Captured, Job, JobResult } from "./types";

export interface Strategy {
  /** A frame was taken. Never blocks: a frame the strategy cannot use is simply not retained. */
  capture(frame: Captured): void;
  /** OCR is idle: the next piece of work, or null. */
  take(): Job | null;
  done(job: Job, result: JobResult): TrackerEvent[];
  /** No more frames are coming. Keep calling take() until it returns null, then flush(). */
  end(): void;
  flush(): TrackerEvent[];
  /** Frames whose pixels are still needed: the caller may free every other one. */
  retained(): Set<number>;
  readonly stats: { captured: number; used: number; dropped: number; peakBuffered: number };
}

export const STRATEGIES = {
  latest: "A: latest frame only (baseline)",
  burst: "B: motion burst + bounded queue",
  rolling: "C: rolling buffer, read afterwards",
  tracks: "D: plate tracks + best frame",
} as const;
export type StrategyId = keyof typeof STRATEGIES;

export const TUNING = {
  /** A: the harness's OCR rate cap. */
  maxFps: 8,
  /** Share of changed pixels that counts as movement. */
  motion: 0.004,
  /** Movement is assumed to continue this long after the last changed frame. */
  holdMs: 400,
  /** Sampling while nothing moves: a standing plate must still be seen. */
  idleMs: 500,
  burstQueue: 24,
  /** B: least time between sampled frames when the queue is a third / two thirds full. */
  busyGapMs: 150,
  fullGapMs: 240,
  /** C: an unnamed plate is read again from the buffer this long after it was last seen. */
  lookBackMs: 600,
  lookBackFrames: 6,
  rollingFrames: 48,
  eventMaxMs: 2500,
  framesPerEvent: 8,
  eventQueue: 32,
  trackQueue: 16,
  /** D: unread sightings of a plate before the best ones are read while it is still in view. */
  sightings: 4,
  /** D: a plate already named is read again this often, in case another rider took its place. */
  verifyMs: 600,
  departed: 24,
};

/** A bounded FIFO that, when full, thins the most crowded moment instead of losing the start or the end. */
export function boundedPush(queue: Captured[], frame: Captured, limit: number): number {
  let place = queue.length;
  while (place > 0 && queue[place - 1]!.tMs > frame.tMs) place--;
  queue.splice(place, 0, frame);
  if (queue.length <= limit) return 0;
  let at = 1, gap = Infinity;
  for (let i = 1; i < queue.length - 1; i++) {
    const span = queue[i + 1]!.tMs - queue[i - 1]!.tMs;
    if (span < gap) { gap = span; at = i; }
  }
  queue.splice(at, 1);
  return 1;
}

abstract class Base implements Strategy {
  readonly stats = { captured: 0, used: 0, dropped: 0, peakBuffered: 0 };
  protected readonly tracker: PassageTracker;
  protected lastMs = 0;
  protected ended = false;
  private previous: Captured | null = null;
  private movingUntil = -Infinity;
  constructor(options: TrackerOptions, session?: string) {
    this.tracker = new PassageTracker(options, session);
  }

  /** True while something is, or was just now, moving in the zone. */
  protected moving(frame: Captured): boolean {
    if (motionScore(this.previous?.thumb ?? null, frame.thumb) >= TUNING.motion) this.movingUntil = frame.tMs + TUNING.holdMs;
    this.previous = frame;
    return frame.tMs <= this.movingUntil;
  }

  capture(frame: Captured): void {
    this.stats.captured++;
    this.lastMs = frame.tMs;
    this.accept(frame);
    this.stats.peakBuffered = Math.max(this.stats.peakBuffered, this.retained().size);
  }

  protected abstract accept(frame: Captured): void;
  abstract take(): Job | null;
  abstract retained(): Set<number>;

  done(job: Job, result: JobResult): TrackerEvent[] {
    return this.tracker.update(result.reads, job.frame.tMs);
  }
  end(): void {
    this.ended = true;
  }
  flush(): TrackerEvent[] {
    return this.tracker.flush(this.lastMs);
  }
}

class Latest extends Base {
  private next: Captured | null = null;
  private busy = false;
  private dueMs = -Infinity;
  protected accept(frame: Captured): void {
    // The cap is an average: a source that is not a multiple of it must not be halved.
    if (this.busy || this.next || frame.tMs < this.dueMs - 1) {
      this.stats.dropped++;
      return;
    }
    this.next = frame;
    const gap = 1000 / TUNING.maxFps;
    this.dueMs = Math.max(this.dueMs + gap, frame.tMs);
  }
  take(): Job | null {
    const frame = this.next;
    if (!frame) return null;
    this.next = null;
    this.busy = true;
    this.stats.used++;
    return { kind: "full", frame };
  }
  done(job: Job, result: JobResult): TrackerEvent[] {
    this.busy = false;
    return super.done(job, result);
  }
  retained(): Set<number> {
    return new Set(this.next ? [this.next.seq] : []);
  }
}

class Burst extends Base {
  private queue: Captured[] = [];
  private queuedMs = -Infinity;
  protected accept(frame: Captured): void {
    // Adaptive: every frame while something moves and OCR keeps up; thinner as the queue fills.
    const fill = this.queue.length / TUNING.burstQueue;
    const gap = !this.moving(frame) ? TUNING.idleMs : fill < 1 / 3 ? 0 : fill < 2 / 3 ? TUNING.busyGapMs : TUNING.fullGapMs;
    if (frame.tMs - this.queuedMs < gap) return;
    this.queuedMs = frame.tMs;
    this.stats.dropped += boundedPush(this.queue, frame, TUNING.burstQueue);
  }
  take(): Job | null {
    const frame = this.queue.shift();
    if (!frame) return null;
    this.stats.used++;
    return { kind: "full", frame };
  }
  retained(): Set<number> {
    return new Set(this.queue.map((f) => f.seq));
  }
}

class Rolling extends Base {
  private ring: Captured[] = [];
  private event: Captured[] = [];
  private queue: Captured[] = [];
  private idleMs = -Infinity;
  /** A picture is read once: the same pixels twice would count as two reads. */
  private readonly picked = new Set<number>();
  private readonly lookedBack = new Set<string>();

  private pick(frame: Captured): void {
    if (this.picked.has(frame.seq)) return;
    this.picked.add(frame.seq);
    if (this.picked.size > 500) this.picked.delete(this.picked.values().next().value!);
    this.stats.dropped += boundedPush(this.queue, frame, TUNING.eventQueue);
  }

  protected accept(frame: Captured): void {
    const moving = this.moving(frame);
    this.ring.push(frame);
    if (this.ring.length > TUNING.rollingFrames) this.ring.shift();
    if (moving) {
      // The buffer gives the moments just before movement was noticed.
      if (!this.event.length) this.event = this.ring.slice(-3, -1);
      this.event.push(frame);
      if (frame.tMs - this.event[0]!.tMs >= TUNING.eventMaxMs) this.close();
    } else {
      this.close();
      if (frame.tMs - this.idleMs >= TUNING.idleMs * 2) {
        this.idleMs = frame.tMs;
        this.pick(frame);
      }
    }
  }

  /** One sharpest frame from each equal slice of the event. */
  private close(): void {
    const event = this.event.filter((f) => !this.picked.has(f.seq));
    this.event = [];
    if (!event.length) return;
    const count = Math.min(TUNING.framesPerEvent, event.length);
    for (let i = 0; i < count; i++) {
      const slice = event.slice(Math.floor((i * event.length) / count), Math.floor(((i + 1) * event.length) / count));
      const best = slice.reduce((a, b) => (sharpness(b.thumb) > sharpness(a.thumb) ? b : a));
      this.pick(best);
    }
  }

  /** A plate that was read but not named: go back to the buffer for its other frames. */
  private lookBack(): void {
    const nextMs = this.queue[0]?.tMs ?? (this.event.length && !this.ended ? -Infinity : Infinity);
    for (const plate of this.tracker.pending()) {
      if (this.lookedBack.has(plate.eventId) || nextMs - plate.lastSeenMs < TUNING.lookBackMs) continue;
      this.lookedBack.add(plate.eventId);
      this.ring
        .filter((f) => !this.picked.has(f.seq) && f.tMs >= plate.firstSeenMs - 300 && f.tMs <= plate.lastSeenMs + 300)
        .sort((a, b) => sharpness(b.thumb) - sharpness(a.thumb))
        .slice(0, TUNING.lookBackFrames)
        .forEach((f) => this.pick(f));
    }
  }

  take(): Job | null {
    this.lookBack();
    const frame = this.queue.shift();
    if (!frame) return null;
    this.stats.used++;
    return { kind: "full", frame };
  }
  end(): void {
    super.end();
    this.close();
  }
  retained(): Set<number> {
    // The whole buffer is kept: what it holds can still be read.
    return new Set([...this.queue, ...this.event, ...this.ring].map((f) => f.seq));
  }
}

interface Sighting { frame: Captured; box: Box; score: number }

interface Plate {
  box: Box;
  /** Box movement per millisecond, from the last two sightings. */
  vx: number;
  vy: number;
  seenMs: number;
  /** Its own votes: reads of two plates are never mixed. */
  votes: PassageTracker;
  /** Sightings not recognized yet, best first. */
  unread: Sighting[];
  tried: number;
  nonNumber: number;
  /** Height when it was given up as not a number: it gets another chance if it grows. */
  junkHeight: number;
  bib: string | null;
  verifiedMs: number;
  /** The numbers read so far, until the plate is named. */
  seen: { read: OcrRead; tMs: number }[];
  /** A different number seen once where a named plate is: twice means another rider. */
  doubt: { read: OcrRead; tMs: number } | null;
}

/** Sightings further apart than this are never pooled: it could be a later lap. */
const POOL_MS = 3000;

/** A plate not seen for this long (or two detector runs, on a slow device) has left. */
const GONE_MS = 700;

class Tracks extends Base {
  private queue: Captured[] = [];
  private queuedMs = -Infinity;
  private plates: Plate[] = [];
  private departed: Plate[] = [];
  /** Left without a number, kept briefly: a fast rider is split into several plates whose reads belong together. */
  private orphans: Plate[] = [];
  private current: { plate: Plate; sighting: Sighting } | null = null;
  private readsSinceDetect = 0;
  private detectedMs: number | null = null;
  private pace = 0;
  private finished: TrackerEvent[] = [];
  private readonly lastByBib = new Map<string, number>();
  private plateSeq = 0;

  constructor(private readonly o: TrackerOptions, private readonly session = "d") {
    super(o, session);
  }

  protected accept(frame: Captured): void {
    if (!this.moving(frame) && frame.tMs - this.queuedMs < TUNING.idleMs) return;
    this.queuedMs = frame.tMs;
    this.stats.dropped += boundedPush(this.queue, frame, TUNING.trackQueue);
  }

  /** The plate whose best sighting should be recognized now. Departed plates come first. */
  private nextRead(urgentOnly: boolean): Plate | null {
    const left = this.departed.find((p) => p.unread.length);
    if (left) return left;
    return this.plates.find((p) => p.unread.length >= (urgentOnly ? TUNING.sightings : 1) && !p.bib) ?? this.plates.find((p) => p.unread.length && p.bib) ?? null;
  }

  take(): Job | null {
    // Detection keeps the plates followed; a few recognitions are let in between while frames are waiting.
    let plate = this.queue.length && this.readsSinceDetect >= 4 ? null : this.nextRead(this.queue.length > 0);
    if (!plate) {
      const frame = this.queue.shift();
      if (frame) {
        this.stats.used++;
        this.readsSinceDetect = 0;
        return { kind: "detect", frame };
      }
      if (this.ended && this.plates.length) {
        this.leave(Infinity);
        plate = this.nextRead(false);
      }
      if (!plate) return null;
    }
    const sighting = plate.unread.shift()!;
    this.current = { plate, sighting };
    this.readsSinceDetect++;
    return { kind: "read", frame: sighting.frame, boxes: [sighting.box] };
  }

  /** Nearest plate to where each one should be by now. */
  private assign(box: Box, tMs: number, used: Set<Plate>): Plate | null {
    let found: Plate | null = null, best = 0.7;
    for (const p of this.plates) {
      if (used.has(p)) continue;
      const dt = tMs - p.seenMs;
      const dx = Math.abs(box.x + box.w / 2 - (p.box.x + p.box.w / 2 + p.vx * dt)) / Math.max(box.w, p.box.w);
      const dy = Math.abs(box.y + box.h / 2 - (p.box.y + p.box.h / 2 + p.vy * dt)) / Math.max(box.h, p.box.h);
      const size = box.h / p.box.h;
      const d = (dx + dy) / 2.5;
      if (size > 0.75 && size < 1.33 && d < best) { best = d; found = p; }
    }
    return found;
  }

  private create(box: Box, tMs: number): Plate {
    const plate: Plate = { box, vx: 0, vy: 0, seenMs: tMs, votes: new PassageTracker({ ...this.o, goneMs: Infinity }, `${this.session}${++this.plateSeq}`), seen: [], doubt: null, unread: [], tried: 0, nonNumber: 0, junkHeight: 0, bib: null, verifiedMs: -Infinity };
    this.plates.push(plate);
    return plate;
  }

  private leave(nowMs: number): void {
    const gone = Math.min(6000, Math.max(GONE_MS, 2 * this.pace));
    this.plates = this.plates.filter((p) => {
      if (nowMs !== Infinity && nowMs - p.seenMs <= gone) return true;
      if (p.bib) {
        // Its last sightings may be another rider who took the place just before leaving: read them.
        if (p.unread.length) this.departed.push(p);
        return false;
      }
      // Keep only as many crops as could still decide it.
      p.unread.splice(Math.max(0, this.o.minReads + 2 - p.tried));
      if (p.unread.length) this.departed.push(p);
      else this.retire(p);
      return false;
    });
    while (this.departed.length > TUNING.departed) {
      const lost = this.departed.shift()!;
      this.stats.dropped += lost.unread.length;
      this.retire(lost);
    }
    if (nowMs !== Infinity) {
      while (this.orphans.length && (nowMs - this.orphans[0]!.seenMs > POOL_MS || this.orphans.length > TUNING.departed)) this.decide(this.orphans.shift()!);
    }
  }

  /** No more crops of this plate: hold its reads for a moment, in case the rest of them sit on another plate. */
  private retire(plate: Plate): void {
    if (!plate.bib && plate.seen.length) this.orphans.push(plate);
  }

  private decide(plate: Plate): void {
    this.finished.push(...this.named(plate, plate.votes.flush(plate.seenMs)));
  }

  /** Counts one read for a plate, taking over the reads of other unnamed plates that showed the same number. */
  private vote(plate: Plate, read: OcrRead, tMs: number): TrackerEvent[] {
    const moved = [{ read, tMs }];
    for (const other of [...this.orphans, ...this.departed, ...this.plates]) {
      if (other === plate || other.bib || Math.abs(other.seenMs - plate.seenMs) > POOL_MS) continue;
      if (!other.seen.some((x) => x.read.text === read.text)) continue;
      moved.push(...other.seen.splice(0));
      other.votes = new PassageTracker({ ...this.o, goneMs: Infinity }, `${this.session}${++this.plateSeq}`);
    }
    this.orphans = this.orphans.filter((p) => p.seen.length);
    moved.sort((a, b) => a.tMs - b.tMs);
    plate.seen.push(...moved);
    return this.named(plate, moved.flatMap((x) => plate.votes.update([x.read], x.tMs)));
  }

  /** Marks the plate and recognizes a number seen again shortly after as a repeat. */
  private named(plate: Plate, events: TrackerEvent[]): TrackerEvent[] {
    for (const e of events) {
      if (e.kind !== "passage") continue;
      const last = this.lastByBib.get(e.bib);
      e.repeat = last !== undefined && Math.abs(e.firstSeenMs - last) < this.o.repeatMs;
      plate.bib = e.bib;
      this.lastByBib.set(e.bib, plate.seenMs);
    }
    return events;
  }

  done(job: Job, result: JobResult): TrackerEvent[] {
    if (job.kind === "detect") {
      const tMs = job.frame.tMs;
      if (this.detectedMs !== null && tMs > this.detectedMs) this.pace = tMs - this.detectedMs;
      this.detectedMs = tMs;
      this.leave(tMs);
      const used = new Set<Plate>();
      for (const box of result.boxes) {
        let p = this.assign(box, tMs, used);
        if (p) {
          const dt = Math.max(1, tMs - p.seenMs);
          p.vx = (box.x - p.box.x) / dt;
          p.vy = (box.y - p.box.y) / dt;
          p.box = box;
          p.seenMs = tMs;
        } else p = this.create(box, tMs);
        used.add(p);
        if (p.junkHeight && box.h > p.junkHeight * 1.3) p.junkHeight = p.nonNumber = 0;
        if (p.junkHeight) continue;
        const sighting = { frame: job.frame, box, score: box.h * sharpness(job.frame.thumb, box) };
        if (p.bib) {
          this.lastByBib.set(p.bib, tMs);
          if (tMs - p.verifiedMs >= TUNING.verifyMs) p.unread = [sighting, ...p.unread].slice(0, 2);
          continue;
        }
        p.unread.push(sighting);
        p.unread.sort((a, b) => b.score - a.score).splice(TUNING.sightings + 1);
      }
      return this.finished.splice(0);
    }

    const { plate, sighting } = this.current!;
    this.current = null;
    const read = result.reads[0];
    const number = read && isBibText(read.text) && read.confidence >= this.o.minConfidence ? read.text : null;
    const tMs = sighting.frame.tMs;
    if (plate.bib) {
      plate.verifiedMs = tMs;
      // A shorter number that is itself on the start list is another rider, not a cut-off view of this one.
      if (!number || number === plate.bib || (plate.bib.includes(number) && !this.o.startList?.has(number))) {
        if (number) plate.doubt = null;
      } else if (!plate.doubt || plate.doubt.read.text !== number) {
        // Once may be a misread: look again at the next sighting.
        plate.doubt = { read: read!, tMs };
        plate.verifiedMs = -Infinity;
      } else if (this.plates.includes(plate) || this.departed.includes(plate)) {
        // Another number, twice, where a named plate was: another rider. Start over with them.
        if (this.plates.includes(plate)) this.plates.splice(this.plates.indexOf(plate), 1);
        else this.departed.splice(this.departed.indexOf(plate), 1);
        const next = this.create(sighting.box, plate.seenMs);
        next.tried = 2;
        this.finished.push(...this.vote(next, plate.doubt.read, plate.doubt.tMs), ...this.vote(next, read!, tMs));
      }
      const gone = this.departed.indexOf(plate);
      if (gone >= 0 && !plate.unread.length) this.departed.splice(gone, 1);
      return this.finished.splice(0);
    }
    plate.tried++;
    if (read && !isBibText(read.text) && ++plate.nonNumber >= 3 && ![...plate.unread].length) plate.junkHeight = sighting.box.h;
    const events = number ? this.vote(plate, read!, tMs) : [];
    if (number) plate.verifiedMs = tMs;
    const at = this.departed.indexOf(plate);
    if (plate.bib || plate.tried >= this.o.minReads + 3) plate.unread = [];
    if (at >= 0 && !plate.unread.length) {
      this.departed.splice(at, 1);
      this.retire(plate);
    }
    return [...this.finished.splice(0), ...events];
  }

  flush(): TrackerEvent[] {
    this.leave(Infinity);
    for (const p of this.departed.splice(0)) this.retire(p);
    for (const p of this.orphans.splice(0)) this.decide(p);
    return this.finished.splice(0);
  }

  retained(): Set<number> {
    const sightings = [...this.plates, ...this.departed].flatMap((p) => p.unread);
    const frames = [...this.queue, ...sightings.map((x) => x.frame), ...(this.current ? [this.current.sighting.frame] : [])];
    return new Set(frames.map((f) => f.seq));
  }
}

export function createStrategy(id: StrategyId, options: TrackerOptions, session?: string): Strategy {
  const Class = { latest: Latest, burst: Burst, rolling: Rolling, tracks: Tracks }[id];
  return new Class(options, session);
}
