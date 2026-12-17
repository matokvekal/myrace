/**
 * Many OCR frames -> one physical passage. Camera-only verification; it knows nothing about laps.
 * A plate is followed by its number, else by position; its reads vote. Rules:
 *  - a number is confirmed only after `minReads` confident reads that are a clear majority;
 *  - a number that is part of a longer start-list bib (12 inside 122) is confirmed only after the plate
 *    has LEFT, and only if the longer number was never read on it;
 *  - an unconfirmed plate is reported, never registered;
 *  - a confirmed plate answers only to its own number: a different number is a different rider (a cut-off part
 *    of it, nearby and not a listed bib, is ignored and does not keep it alive);
 *  - without a start list, a read cut by the edge of the zone does not count: it may be part of a longer number;
 *  - after the plate is gone a new sighting is a new passage (a later lap is never blocked for good); the same
 *    number within `repeatMs` is marked `repeat`: the same passage seen again, NOT to be registered.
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
  /** Optional shortcut: a listed bib is confirmed by two reads this sure, when nothing else was read on it. */
  quickConfidence?: number;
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
  /** Where the plate was last seen. */
  box: Box;
  /** Set when the number may be a cut-off view of this longer, already confirmed one: check the picture. */
  maybePartOf?: string;
}

export interface Unconfirmed {
  kind: "unconfirmed";
  eventId: string;
  /** "also-read": a second number on a plate that was confirmed as something else. Possibly a second rider. */
  reason: "too-few-reads" | "no-majority" | "partial-number" | "also-read";
  candidates: { text: string; reads: number }[];
  firstSeenMs: number;
}

export type TrackerEvent = Passage | Unconfirmed;

interface Track {
  eventId: string;
  box: Box;
  /** Movement of the box per millisecond, once it has been seen twice. */
  velocity: { x: number; y: number } | null;
  firstSeenMs: number;
  lastSeenMs: number;
  votes: Map<string, { reads: number; best: number; sure: number }>;
  lineMs: number;
  lineDistance: number;
  /** The confirmed number, once. */
  bib: string | null;
  maybePartOf?: string;
}

/** One character differs: an OCR misread of the same plate, or the next bib in sequence. */
const oneOff = (a: string, b: string): boolean => a.length === b.length && [...a].filter((c, i) => c !== b[i]).length === 1;

/** Same plate in two consecutive processed frames: centres within two plate sizes of each other. */
const near = (a: Box, b: Box): number | null => {
  const dx = Math.abs(a.x + a.w / 2 - (b.x + b.w / 2)) / Math.max(a.w, b.w);
  const dy = Math.abs(a.y + a.h / 2 - (b.y + b.h / 2)) / Math.max(a.h, b.h);
  return dx <= 2 && dy <= 2 ? dx + dy : null;
};

/** Where a plate should be by now. The prediction is not stretched over more than a second. */
const predicted = (t: Track, nowMs: number): Box => {
  if (!t.velocity) return t.box;
  const dt = Math.max(0, Math.min(1000, nowMs - t.lastSeenMs));
  return { ...t.box, x: t.box.x + t.velocity.x * dt, y: t.box.y + t.velocity.y * dt };
};

export class PassageTracker {
  private tracks: Track[] = [];
  private lastByBib = new Map<string, number>();
  private seq = 0;
  private previousMs: number | null = null;
  private interval = 0;
  constructor(private readonly o: TrackerOptions = DEFAULT_TRACKER, private readonly session = Math.random().toString(36).slice(2, 8)) {}

  update(reads: OcrRead[], nowMs: number): TrackerEvent[] {
    // A slow device sees a plate only now and then: it is "gone" after two missed frames at its own pace.
    // An infinite goneMs means the caller decides when a plate has left (only flush ends it).
    const events = this.expire(nowMs, this.o.goneMs === Infinity ? Infinity : Math.min(6000, Math.max(this.o.goneMs, 2 * this.interval)));
    // Two results for one instant (or an older one) say nothing about the device's pace.
    if (this.previousMs !== null && nowMs > this.previousMs) this.interval = nowMs - this.previousMs;
    this.previousMs = Math.max(nowMs, this.previousMs ?? nowMs);
    const listed = !!this.o.startList?.size;
    const used = new Set<Track>();
    const usable = reads.filter((r) => isBibText(r.text) && r.confidence >= this.o.minConfidence).sort((a, b) => b.confidence - a.confidence);
    const whole = usable.filter((read) => listed || read.text.length >= 4 || (read.box.x > 0.005 && read.box.x + read.box.w < 0.995));
    const owners = this.match(whole, nowMs);
    for (const [i, read] of whole.entries()) {
      let track = owners[i];
      if (!track) {
        track = { eventId: `${this.session}-${++this.seq}`, box: read.box, velocity: null, firstSeenMs: nowMs, lastSeenMs: nowMs, votes: new Map(), lineMs: nowMs, lineDistance: Infinity, bib: null };
        track.maybePartOf = this.tracks.find((t) => t.bib && t.bib !== read.text && t.bib.includes(read.text) && near(t.box, read.box) !== null)?.bib ?? undefined;
        this.tracks.push(track);
      }
      used.add(track);
      // A cut-off read of a confirmed plate changes nothing: it must not keep the plate alive.
      if (track.bib && track.bib !== read.text) continue;
      const dt = nowMs - track.lastSeenMs;
      if (dt > 0) track.velocity = { x: (read.box.x - track.box.x) / dt, y: (read.box.y - track.box.y) / dt };
      // Retrospective reading can hand over an older picture: time only moves forward on a track.
      if (dt >= 0) track.box = read.box;
      track.lastSeenMs = Math.max(track.lastSeenMs, nowMs);
      track.firstSeenMs = Math.min(track.firstSeenMs, nowMs);
      if (track.bib) this.lastByBib.set(track.bib, track.lastSeenMs);
      const fromLine = Math.abs(read.box.y + read.box.h / 2 - 0.5);
      if (fromLine < track.lineDistance) { track.lineDistance = fromLine; track.lineMs = nowMs; }
      const v = track.votes.get(read.text) ?? { reads: 0, best: 0, sure: 0 };
      const sure = this.o.quickConfidence !== undefined && read.confidence >= this.o.quickConfidence ? 1 : 0;
      track.votes.set(read.text, { reads: v.reads + 1, best: Math.max(v.best, read.confidence), sure: v.sure + sure });
    }
    for (const t of used) {
      if (t.bib) continue;
      const verdict = this.verdict(t);
      // A possible part of a longer bib waits for the whole passage.
      if (verdict.bib && !this.partOfLonger(verdict.bib)) events.push(...this.confirm(t, verdict.bib, nowMs));
    }
    return events;
  }

  /**
   * Which plate each read belongs to, decided for the whole frame at once, so that one read cannot take a
   * neighbour's plate by coming first. The same number is the same plate however far it moved (a slow phone
   * processes few frames). Otherwise the plate that could be this read and is nearest to where it should be by
   * now: for an open plate a part of the number or one character off, for a confirmed one only a cut-off part.
   */
  private match(reads: OcrRead[], nowMs: number): (Track | undefined)[] {
    const pairs: { i: number; track: Track; cost: number }[] = [];
    reads.forEach((read, i) => {
      for (const t of this.tracks) {
        const distance = near(predicted(t, nowMs), read.box);
        if ((t.bib ?? this.leading(t)) === read.text) {
          pairs.push({ i, track: t, cost: (distance ?? 10) / 100 });
          continue;
        }
        const fits = t.bib
          ? t.bib.includes(read.text) && !this.o.startList?.has(read.text)
          : [...t.votes.keys()].some((text) => text === read.text || text.includes(read.text) || read.text.includes(text) || oneOff(text, read.text));
        if (fits && distance !== null) pairs.push({ i, track: t, cost: 1 + distance });
      }
    });
    pairs.sort((a, b) => a.cost - b.cost);
    const owners = new Array<Track | undefined>(reads.length);
    const taken = new Set<Track>();
    for (const p of pairs) {
      if (owners[p.i] || taken.has(p.track)) continue;
      owners[p.i] = p.track;
      taken.add(p.track);
    }
    return owners;
  }

  /** Plates still without a number: retrospective reading looks again at their moment. */
  pending(): { eventId: string; firstSeenMs: number; lastSeenMs: number }[] {
    return this.tracks.filter((t) => !t.bib).map((t) => ({ eventId: t.eventId, firstSeenMs: t.firstSeenMs, lastSeenMs: t.lastSeenMs }));
  }

  /** The number read most often on this plate; the longer one on a tie. */
  private leading(t: Track): string {
    let bib = "", top = 0;
    for (const [text, v] of t.votes) if (v.reads > top || (v.reads === top && text.length > bib.length)) { top = v.reads; bib = text; }
    return bib;
  }

  /** End of a clip or camera stop: decide every plate still being followed. */
  flush(nowMs: number): TrackerEvent[] {
    return this.expire(nowMs, -Infinity);
  }

  private expire(nowMs: number, goneMs: number): TrackerEvent[] {
    const events: TrackerEvent[] = [];
    this.tracks = this.tracks.filter((t) => {
      if (nowMs - t.lastSeenMs <= goneMs) return true;
      if (t.bib) return false;
      const verdict = this.verdict(t);
      if (verdict.bib) events.push(...this.confirm(t, verdict.bib, nowMs));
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
    let bib = this.leading(t);
    // A longer number containing the winner was seen on this plate: the winner may be an incomplete read.
    // With enough reads of its own the longer one wins; with fewer, nothing is registered.
    for (const [text, v] of t.votes) if (text.length > bib.length && text.includes(bib) && v.reads >= this.o.minReads) bib = text;
    let total = 0;
    for (const [text, v] of t.votes) if (text === bib || !bib.includes(text)) total += v.reads;
    for (const text of t.votes.keys()) if (text.length > bib.length && text.includes(bib)) return { reason: "partial-number" };
    const top = t.votes.get(bib)!;
    const quick = top.sure >= 2 && t.votes.size === 1 && !!this.o.startList?.has(bib);
    if (top.reads < this.o.minReads && !quick) return { reason: "too-few-reads" };
    if (top.reads / total < this.o.majority) return { reason: "no-majority" };
    return { bib };
  }

  private confirm(t: Track, bib: string, nowMs: number): TrackerEvent[] {
    t.bib = bib;
    const last = this.lastByBib.get(bib);
    this.lastByBib.set(bib, t.lastSeenMs);
    const v = t.votes.get(bib)!;
    const passage: Passage = { kind: "passage", eventId: t.eventId, bib, confidence: v.best, reads: v.reads, firstSeenMs: t.firstSeenMs, lineMs: t.lineMs, confirmedMs: nowMs, repeat: last !== undefined && Math.abs(t.firstSeenMs - last) < this.o.repeatMs, box: t.box };
    if (t.maybePartOf) passage.maybePartOf = t.maybePartOf;
    // Nothing read twice on this plate disappears silently: it may have been another rider beside it.
    const others = [...t.votes].filter(([text, x]) => text !== bib && x.reads >= 2);
    if (!others.length) return [passage];
    return [passage, { kind: "unconfirmed", eventId: `${t.eventId}-also`, reason: "also-read", candidates: others.map(([text, x]) => ({ text, reads: x.reads })), firstSeenMs: t.firstSeenMs }];
  }
}
