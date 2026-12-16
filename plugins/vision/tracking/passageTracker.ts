/**
 * Many OCR frames -> one physical passage. Camera-only verification; it knows nothing about laps.
 * A plate is followed by its number, else by position; its reads vote. Rules:
 *  - a number is confirmed only after `minReads` confident reads that are a clear majority;
 *  - a number that is part of a longer start-list bib (12 inside 122) is confirmed only after the plate
 *    has LEFT, and only if the longer number was never read on it;
 *  - an unconfirmed plate is reported, never registered;
 *  - a different number is never absorbed by a nearby plate (riders follow each other closely);
 *  - after the plate is gone a new sighting is a new passage (a later lap is never blocked for good);
 *    within `repeatMs` it is marked as a repeat of the same passage.
 */
import { isBibText, type Box, type OcrRead } from "../recognition/engine";

export interface TrackerOptions {
  minReads: number;
  minConfidence: number;
  majority: number;
  goneMs: number;
  repeatMs: number;
  /** Bibs of the race, when known: used only to spot partial-number ambiguity. */
  startList?: ReadonlySet<string>;
}

export const DEFAULT_TRACKER: TrackerOptions = { minReads: 3, minConfidence: 0.8, majority: 0.6, goneMs: 1500, repeatMs: 10_000 };

export interface Passage {
  kind: "passage";
  eventId: string;
  bib: string;
  confidence: number;
  reads: number;
  firstSeenMs: number;
  /** Time of the read nearest the reference line. A positioning aid, NOT certified finish timing. */
  lineMs: number;
  confirmedMs: number;
  repeat: boolean;
}

export interface Unconfirmed {
  kind: "unconfirmed";
  eventId: string;
  reason: "too-few-reads" | "no-majority" | "partial-number";
  candidates: { text: string; reads: number }[];
  firstSeenMs: number;
}

export type TrackerEvent = Passage | Unconfirmed;

interface Track {
  eventId: string;
  box: Box;
  firstSeenMs: number;
  lastSeenMs: number;
  votes: Map<string, { reads: number; best: number }>;
  lineMs: number;
  lineDistance: number;
  done: boolean;
}

/** One character differs: an OCR misread of the same plate, or the next bib in sequence. */
const oneOff = (a: string, b: string): boolean => a.length === b.length && [...a].filter((c, i) => c !== b[i]).length === 1;

/** Same plate in two consecutive processed frames: centres within two plate sizes of each other. */
const near = (a: Box, b: Box): number | null => {
  const dx = Math.abs(a.x + a.w / 2 - (b.x + b.w / 2)) / Math.max(a.w, b.w);
  const dy = Math.abs(a.y + a.h / 2 - (b.y + b.h / 2)) / Math.max(a.h, b.h);
  return dx <= 2 && dy <= 2 ? dx + dy : null;
};

export class PassageTracker {
  private tracks: Track[] = [];
  private lastByBib = new Map<string, number>();
  private seq = 0;
  constructor(private readonly o: TrackerOptions = DEFAULT_TRACKER, private readonly session = Math.random().toString(36).slice(2, 8)) {}

  update(reads: OcrRead[], nowMs: number): TrackerEvent[] {
    const events = this.expire(nowMs);
    const used = new Set<Track>();
    const usable = reads.filter((r) => isBibText(r.text) && r.confidence >= this.o.minConfidence).sort((a, b) => b.confidence - a.confidence);
    for (const read of usable) {
      let track = this.match(read, used);
      if (!track) {
        track = { eventId: `${this.session}-${++this.seq}`, box: read.box, firstSeenMs: nowMs, lastSeenMs: nowMs, votes: new Map(), lineMs: nowMs, lineDistance: Infinity, done: false };
        this.tracks.push(track);
      }
      used.add(track);
      track.box = read.box;
      track.lastSeenMs = nowMs;
      const fromLine = Math.abs(read.box.y + read.box.h / 2 - 0.5);
      if (fromLine < track.lineDistance) { track.lineDistance = fromLine; track.lineMs = nowMs; }
      const v = track.votes.get(read.text) ?? { reads: 0, best: 0 };
      track.votes.set(read.text, { reads: v.reads + 1, best: Math.max(v.best, read.confidence) });
    }
    for (const t of used) {
      if (t.done) continue;
      const verdict = this.verdict(t);
      // A possible part of a longer bib waits for the whole passage.
      if (verdict.bib && !this.partOfLonger(verdict.bib)) events.push(this.confirm(t, verdict.bib, nowMs));
    }
    return events;
  }

  /**
   * The same number is the same plate however far it moved (a slow phone processes few frames). Otherwise
   * the nearest plate whose numbers could be this read: a part of it or one character off. A confirmed plate
   * only takes back a part of its own number, and not one that is a rider's bib.
   */
  private match(read: OcrRead, used: Set<Track>): Track | undefined {
    const free = this.tracks.filter((t) => !used.has(t));
    const same = free.find((t) => t.votes.has(read.text));
    if (same) return same;
    let track: Track | undefined, best = Infinity;
    for (const t of free) {
      const fits = [...t.votes.keys()].some((text) =>
        t.done
          ? text.includes(read.text) && !this.o.startList?.has(read.text)
          : text.includes(read.text) || read.text.includes(text) || oneOff(text, read.text),
      );
      const d = fits ? near(t.box, read.box) : null;
      if (d !== null && d < best) { best = d; track = t; }
    }
    return track;
  }

  /** End of a clip or camera stop: decide every plate still being followed. */
  flush(nowMs: number): TrackerEvent[] {
    return this.expire(nowMs + this.o.goneMs + 1);
  }

  private expire(nowMs: number): TrackerEvent[] {
    const events: TrackerEvent[] = [];
    this.tracks = this.tracks.filter((t) => {
      if (nowMs - t.lastSeenMs <= this.o.goneMs) return true;
      if (t.done) return false;
      const verdict = this.verdict(t);
      if (verdict.bib) events.push(this.confirm(t, verdict.bib, nowMs));
      else {
        events.push({
          kind: "unconfirmed",
          eventId: t.eventId,
          reason: verdict.reason!,
          candidates: [...t.votes].map(([text, v]) => ({ text, reads: v.reads })).sort((a, b) => b.reads - a.reads),
          firstSeenMs: t.firstSeenMs,
        });
      }
      return false;
    });
    return events;
  }

  private partOfLonger(bib: string): boolean {
    for (const other of this.o.startList ?? []) if (other.length > bib.length && other.includes(bib)) return true;
    return false;
  }

  private verdict(t: Track): { bib?: string; reason?: Unconfirmed["reason"] } {
    let total = 0, bib = "", top = 0;
    for (const [text, v] of t.votes) {
      total += v.reads;
      if (v.reads > top || (v.reads === top && text.length > bib.length)) { top = v.reads; bib = text; }
    }
    // A longer number containing the winner was seen on this plate: the winner may be an incomplete read.
    for (const text of t.votes.keys()) if (text.length > bib.length && text.includes(bib)) return { reason: "partial-number" };
    if (top < this.o.minReads) return { reason: "too-few-reads" };
    if (top / total < this.o.majority) return { reason: "no-majority" };
    return { bib };
  }

  private confirm(t: Track, bib: string, nowMs: number): Passage {
    t.done = true;
    const last = this.lastByBib.get(bib);
    this.lastByBib.set(bib, t.lastSeenMs);
    const v = t.votes.get(bib)!;
    return { kind: "passage", eventId: t.eventId, bib, confidence: v.best, reads: v.reads, firstSeenMs: t.firstSeenMs, lineMs: t.lineMs, confirmedMs: nowMs, repeat: last !== undefined && t.firstSeenMs - last < this.o.repeatMs };
  }
}
