/**
 * Live scene for the harness overlay: real detector boxes -> tracks -> crossing the line, and the plates the
 * recogniser read -> which rider they sit on -> which number was validated. No drawing, no DOM, no model here.
 *
 * Rules that matter:
 *  - a rider is a detected BICYCLE (the front wheel is what crosses) joined with the best-overlapping detected person;
 *    people without a bicycle (spectators) are not riders and are not drawn;
 *  - a crossing time and a position come from capture times and the track only. A number arriving late fills in
 *    the row; it never moves it. Rows are ordered by crossing time, never by when OCR finished;
 *  - "recognised" (the tracker validated a number) and "crossed" (the front reached the line) are separate facts.
 *    A rider is REGISTERED only when both are true; the beep fires once, at that moment.
 */
import { isBibText, type Box, type OcrRead } from "../recognition/engine";
import { DEFAULT_CROSSING, findCrossing, findLateCrossing, finishOrder, type Crossing, type CrossingOptions, type Line } from "./crossing";
import { BoxTracker, iou, type Track } from "./tracks";

export interface Det { box: Box; score: number }
export type RowState = "registered" | "crossed" | "recognised";

export interface Row {
  key: string;
  trackId: number | null;
  bib: string | null;
  /** Capture time the front reached the line (ms, capture clock), or null. */
  crossedMs: number | null;
  uncertaintyMs: number | null;
  /** The crossing time was extrapolated (first seen at or past the line). */
  estimated: boolean;
  /** Crossing position by time (1 = first); null until it crossed. */
  position: number | null;
  /** Cannot be told apart from another crossing (time intervals overlap). */
  tied: boolean;
  /** Capture time of the read that validated the number. */
  recognisedMs: number | null;
  state: RowState;
  note: string | null;
}

export interface DrawnRider {
  id: number;
  box: Box;
  bib: string | null;
  /** Most read number before it is validated. */
  tentative: string | null;
  crossed: boolean;
  plate: { box: Box; text: string; confidence: number } | null;
}
export interface DrawnPlate { box: Box; text: string; confidence: number; ageMs: number; trackId: number | null }

interface TrackInfo {
  history: { tMs: number; box: Box }[];
  votes: Map<string, number>;
  bib: string | null;
  plate: { box: Box; text: string; confidence: number; tMs: number } | null;
  /** The most confident read of a number on this rider, whenever it was taken (before, at or after the line). */
  best: { box: Box; text: string; confidence: number; tMs: number } | null;
  entry: Entry | null;
  lastMs: number;
}
interface Entry {
  /** Rider box when the crossing was found: a later track that sits on top of it is the same rider, not a second crossing. */
  box?: Box;
  key: string; trackId: number | null; bib: string | null; crossing: Crossing | null; recognisedMs: number | null; fired: boolean; note: string | null;
}
interface PlateSeen { tMs: number; box: Box; text: string; confidence: number; trackId: number | null }

export interface SceneOptions {
  crossing: CrossingOptions;
  /** Reads under this are not counted as votes. */
  voteConfidence: number;
  /** How long a rider box stays on screen after its last detection. */
  visibleMs: number;
  plateMs: number;
}
export const DEFAULT_SCENE: SceneOptions = { crossing: { ...DEFAULT_CROSSING, point: "corner" }, voteConfidence: 0.6, visibleMs: 700, plateMs: 1500 };

const union = (a: Box, b: Box): Box => {
  const x = Math.min(a.x, b.x), y = Math.min(a.y, b.y);
  return { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y };
};
const inter = (a: Box, b: Box) => Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));

export class LiveScene {
  private tracker = new BoxTracker();
  private byId = new Map<number, Track>();
  /** Capture time of the last line change: older sightings were not made against this line and are not judged by it. */
  private lineSince = -Infinity;
  private info = new Map<number, TrackInfo>();
  private entries: Entry[] = [];
  private plates: PlateSeen[] = [];
  private seq = 0;
  /** Newest capture time seen (detections or reads). Drawing ages things against this clock. */
  clock = 0;
  /** Called once when a rider becomes registered (crossed AND number validated), never for duplicates. */
  onRegistered: ((row: Row) => void) | null = null;
  /** Called once per detected crossing, the moment it is found, whatever happens to the number later (even none). */
  onCrossed: ((c: { trackId: number; crossing: Crossing; box: Box }) => void) | null = null;

  constructor(public line: Line, private readonly o: SceneOptions = DEFAULT_SCENE) {}

  setLine(line: Line): void { this.line = line; this.lineSince = this.clock; }

  /** Frames must arrive in capture order. `riders` are people, `bikes` bicycles, as the detector returned them. */
  detections(tMs: number, riders: Det[], bikes: Det[]): void {
    this.clock = Math.max(this.clock, tMs);
    const ids = this.tracker.update(tMs, bikes.map((b) => ({ box: b.box, score: b.score })));
    for (const id of ids) if (!this.byId.has(id)) { const t = [...this.tracker.all].reverse().find((x) => x.id === id); if (t) this.byId.set(id, t); }
    bikes.forEach((bike, i) => {
      const id = ids[i]!;
      let info = this.info.get(id);
      if (!info) this.info.set(id, (info = { history: [], votes: new Map(), bib: null, plate: null, best: null, entry: null, lastMs: tMs }));
      let best: Det | null = null, area = 0;
      for (const p of riders) {
        const a = inter(p.box, bike.box);
        // Mostly inside the bicycle's box or covering a good part of it: the person riding it.
        if (a > area && a >= 0.25 * Math.min(p.box.w * p.box.h, bike.box.w * bike.box.h)) { best = p; area = a; }
      }
      info.history.push({ tMs, box: best ? union(bike.box, best.box) : bike.box });
      if (info.history.length > 160) info.history.shift();
      info.lastMs = tMs;
    });
    // Closed tracks are forgotten after a minute; their rows stay.
    for (const t of this.tracker.all) if (this.info.has(t.id) && t.seen.length > 240) t.seen.splice(0, t.seen.length - 240);
    for (const id of [...this.info.keys()]) if (tMs - this.info.get(id)!.lastMs > 60_000) { this.info.delete(id); this.byId.delete(id); }
    for (const id of new Set(ids)) {
      const info = this.info.get(id)!;
      if (info.entry?.crossing) continue;
      const whole = this.byId.get(id);
      if (!whole) continue;
      // Only sightings made since the line was last moved are judged against it (moving the line must not create past crossings).
      const track: Track = { id, seen: whole.seen.filter((o) => o.tMs >= this.lineSince) };
      const last = info.history[info.history.length - 1]!.box;
      // Strategy G: no view of the approach is assumed. A rider first seen at or just past the line is still a crossing (estimated).
      let crossing = findCrossing(track, this.line, this.o.crossing);
      if (!crossing) {
        const late = findLateCrossing(track, this.line, this.o.crossing);
        // A track lost and found again just past the line is the same rider: not a second crossing.
        if (late && !this.entries.some((e) => e.crossing && e.box && Math.abs(e.crossing.tMs - late.tMs) < 1500 && iou(e.box, last) > 0.3)) crossing = late;
      }
      if (!crossing) continue;
      info.entry ??= this.newEntry(id);
      info.entry.crossing = crossing;
      info.entry.box = last;
      info.entry.bib ??= info.bib;
      // A failing listener (evidence, sound) must never cost a crossing or a registration.
      try { this.onCrossed?.({ trackId: id, crossing, box: last }); } catch { /* ignored */ }
      this.maybeRegister(info.entry);
    }
    // keep the tracker's own list short on long runs
    while (this.tracker.all.length > 400) this.tracker.all.shift();
  }

  /** Reads of one OCR job. `zone` is the scanned zone in picture coordinates (0..1); `tMs` the capture time of that picture. */
  plate(tMs: number, zone: Box, reads: OcrRead[]): void {
    this.clock = Math.max(this.clock, tMs);
    for (const read of reads) {
      if (!isBibText(read.text)) continue;
      const box = { x: zone.x + read.box.x * zone.w, y: zone.y + read.box.y * zone.h, w: read.box.w * zone.w, h: read.box.h * zone.h };
      const owner = this.ownerAt(tMs, box);
      this.plates.push({ tMs, box, text: read.text, confidence: read.confidence, trackId: owner });
      if (!owner) continue;
      const info = this.info.get(owner)!;
      if (read.confidence >= this.o.voteConfidence) info.votes.set(read.text, (info.votes.get(read.text) ?? 0) + 1);
      if (!info.plate || tMs >= info.plate.tMs) info.plate = { box, text: read.text, confidence: read.confidence, tMs };
      if (!info.best || read.confidence > info.best.confidence) info.best = { box, text: read.text, confidence: read.confidence, tMs };
    }
    this.plates = this.plates.filter((p) => this.clock - p.tMs < 10_000).slice(-200);
  }

  /** The tracker confirmed `bib` (capture time `atMs` of the deciding read). Joins it to the rider that carried that plate. */
  validate(bib: string, atMs: number): number | null {
    let owner: number | null = null, top = 0;
    for (const [id, info] of this.info) {
      const n = info.votes.get(bib) ?? 0;
      if (n > top && (!info.bib || info.bib === bib)) { top = n; owner = id; }
    }
    if (owner === null) {
      // The number was read on a plate no rider box held: listed, honestly, as recognised only.
      const again = this.entries.find((e) => e.trackId === null && e.bib === bib);
      if (again) again.recognisedMs = Math.max(again.recognisedMs ?? atMs, atMs); // the same number again: not a second row
      else { this.entries.push({ key: `u${++this.seq}`, trackId: null, bib, crossing: null, recognisedMs: atMs, fired: false, note: "no rider box held this plate" }); while (this.entries.length > 500) this.entries.shift(); }
      return null;
    }
    const info = this.info.get(owner)!;
    info.bib = bib;
    info.entry ??= this.newEntry(owner);
    info.entry.bib = bib;
    info.entry.recognisedMs = atMs;
    this.maybeRegister(info.entry);
    return owner;
  }

  /** Votes and best read of one rider, for evidence and per-model records. */
  detail(trackId: number): { bib: string | null; votes: [string, number][]; best: { box: Box; text: string; confidence: number; tMs: number } | null } | null {
    const info = this.info.get(trackId);
    return info ? { bib: info.bib, votes: [...info.votes].sort((a, b) => b[1] - a[1]), best: info.best } : null;
  }

  private newEntry(trackId: number): Entry {
    const e: Entry = { key: `t${trackId}`, trackId, bib: null, crossing: null, recognisedMs: null, fired: false, note: null };
    this.entries.push(e);
    if (this.entries.length > 500) this.entries.shift();
    return e;
  }

  private maybeRegister(e: Entry): void {
    if (!e.crossing || !e.bib || e.fired) return;
    const twin = this.entries.find((o) => o !== e && o.fired && o.bib === e.bib);
    e.fired = true;
    if (twin) { e.note = "same number already registered on another rider: check"; return; }
    try { this.onRegistered?.(this.row(e, null)); } catch { /* ignored */ }
  }

  /** Track whose (rider + bicycle) box held the plate centre at the captured time. The lowest one hides the others. */
  private ownerAt(tMs: number, plate: Box): number | null {
    const cx = plate.x + plate.w / 2, cy = plate.y + plate.h / 2;
    let owner: number | null = null, lowest = -Infinity;
    for (const [id, info] of this.info) {
      let at: { tMs: number; box: Box } | null = null;
      for (const h of info.history) if (Math.abs(h.tMs - tMs) < 400 && (!at || Math.abs(h.tMs - tMs) < Math.abs(at.tMs - tMs))) at = h;
      if (!at) continue;
      const b = at.box;
      if (cx < b.x || cx > b.x + b.w || cy < b.y - b.h * 0.1 || cy > b.y + b.h) continue;
      if (b.y + b.h > lowest) { lowest = b.y + b.h; owner = id; }
    }
    return owner;
  }

  private row(e: Entry, placed: { position: number; tied: boolean } | null): Row {
    const state: RowState = e.crossing && e.bib ? "registered" : e.crossing ? "crossed" : "recognised";
    return { key: e.key, trackId: e.trackId, bib: e.bib, crossedMs: e.crossing?.tMs ?? null, uncertaintyMs: e.crossing?.uncertaintyMs ?? null, estimated: !!e.crossing?.estimated, position: placed?.position ?? null, tied: placed ? placed.tied : false, recognisedMs: e.recognisedMs, state, note: e.note };
  }

  /** Crossed riders in crossing order (time only), then riders recognised but not yet across. */
  rows(): Row[] {
    const crossed = this.entries.filter((e) => e.crossing);
    const placed = new Map(finishOrder(crossed.map((e) => e.crossing!)).map((p) => [p.trackId, p]));
    const rows = crossed.map((e) => { const p = placed.get(e.trackId!)!; return this.row(e, { position: p.position, tied: p.tiedWith.length > 0 }); });
    rows.sort((a, b) => a.position! - b.position!);
    return [...rows, ...this.entries.filter((e) => !e.crossing).map((e) => this.row(e, null))];
  }

  /** What to draw now: riders seen recently and every recent plate read. */
  drawn(): { riders: DrawnRider[]; plates: DrawnPlate[] } {
    const riders: DrawnRider[] = [];
    for (const [id, info] of this.info) {
      if (this.clock - info.lastMs > this.o.visibleMs) continue;
      const last = info.history[info.history.length - 1]!;
      let tentative: string | null = null, top = 0;
      for (const [text, n] of info.votes) if (n > top) { top = n; tentative = text; }
      const plate = info.plate && this.clock - info.plate.tMs < this.o.plateMs ? info.plate : null;
      riders.push({ id, box: last.box, bib: info.bib, tentative: info.bib ? null : tentative, crossed: !!info.entry?.crossing, plate: plate && { box: plate.box, text: plate.text, confidence: plate.confidence } });
    }
    const plates = this.plates.filter((p) => this.clock - p.tMs < this.o.plateMs).map((p) => ({ box: p.box, text: p.text, confidence: p.confidence, ageMs: this.clock - p.tMs, trackId: p.trackId }));
    return { riders, plates };
  }

  reset(): void {
    this.tracker = new BoxTracker();
    this.byId.clear(); this.lineSince = -Infinity;
    this.info.clear(); this.entries = []; this.plates = []; this.clock = 0;
  }
}
