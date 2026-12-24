/**
 * The collector: rolling buffer, association with judge crossings, and upload. No DOM and no React: the page calls `capture`,
 * `poll`, `heartbeat`, `maintain` and `upload` on timers. It only READS race events; nothing here can create or change one.
 *
 * Holdover: frames are pruned relative to the last time the event feed was actually read, so while the phone is offline nothing
 * newer than that is discarded (bounded by the storage limit, and every discard is recorded as a gap).
 */
import type { CameraPosition, CameraStats, CrossingEvent, Feed, GapReason, ObservationUpload, RaceState } from "../../../src/shared/collect/dataset";
import { bestClock, clockSample, raceActivity, selectWindow, settleMs, type Activity, type ClockSample, type CollectConfig } from "./logic";
import type { CollectStore, CrossingRecord, FrameRecord, GapRecord } from "./store";

export interface Session {
  cameraId: string;
  raceUuid: string; // the server's race
  position: CameraPosition | null;
  name: string;
  /** First GO, server clock. Null = not collecting. Crossings before it are not this camera's. */
  goAt: number | null;
  /** Every GO..Stop interval (server clock; open while collecting). A crossing read late still belongs to the camera. */
  windows: [number, number | null][];
  cursor: number;
  lastFeedAt: number | null;
  lastFrameAt: number | null;
  race: RaceState | null;
  clock: ClockSample | null;
  images: number;
  framesCaptured: number;
  framesExpected: number;
  /** When the last capture was due: ticks that never ran (slow, hidden, locked) still count as expected. */
  expectedAt: number | null;
  uploadedBytes: number;
  /** Last frame number given out by this camera in this race. */
  frameSeq: number;
}

export const newSession = (cameraId: string, raceUuid: string): Session => ({
  cameraId, raceUuid, position: null, name: "", goAt: null, windows: [], cursor: 0, lastFeedAt: null, lastFrameAt: null, race: null, clock: null,
  images: 0, framesCaptured: 0, framesExpected: 0, expectedAt: null, uploadedBytes: 0, frameSeq: 0,
});

export interface Shot { blob: Blob; w: number; h: number }

export interface CollectApi {
  feed(raceUuid: string, after: number): Promise<Feed>;
  heartbeat(raceUuid: string, body: { cameraId: string; name: string; position: CameraPosition; stats: CameraStats }): Promise<{ serverTime: number }>;
  frame(f: FrameRecord, blob: Blob): Promise<void>;
  observations(raceUuid: string, cameraId: string, observations: ObservationUpload[]): Promise<void>;
  gaps(raceUuid: string, cameraId: string, gaps: GapRecord[]): Promise<void>;
}

export interface Deps {
  now(): number;
  store: CollectStore;
  api: CollectApi;
  shoot(): Promise<Shot | null>;
  sha256(blob: Blob): Promise<string>;
  uuid(): string;
  freeMb(): Promise<number | null>;
  config(): CollectConfig;
  save(session: Session): void;
}

/** Why the collector cannot work at all (nothing to retry without the user). */
export type Blocked = "not_allowed" | "camera_limit" | null;

const MB = 1024 * 1024;
const MIN_FREE_MB = 300;
const BUSY_MS = 8_000;
const BUSY_BACKLOG = 300;
/** Uploading stops waiting for a quiet moment once the oldest picture has waited this long. */
const MAX_HOLD_MS = 60_000;
/** The newest pictures are never evicted: the judge's tap for them may not have arrived yet. */
const KEEP_MS = 30_000;
const DAY_MS = 86_400_000;
/** A retry cannot help: the content itself is refused. */
const BAD_CONTENT = [400, 413, 422];
const refusedByServer = (e: unknown) => { const s = status(e); return s >= 400 && s < 500 && s !== 401 && s !== 429; };
const status = (e: unknown): number => (e as { status?: number })?.status ?? 0;
const code = (e: unknown): string => (e as { code?: string })?.code ?? "";

export class Collector {
  private frames = new Map<string, FrameRecord>();
  /** This camera's frames of this race, oldest first. */
  private order: FrameRecord[] = [];
  private crossings = new Map<string, CrossingRecord>();
  private gaps = new Map<string, GapRecord>();
  private samples: ClockSample[] = [];
  private attempts = new Map<string, number>();
  private problem: GapReason | null = null;
  private busy = { poll: false, capture: false, upload: false, maintain: false };
  private uploadAfter = 0;
  private backoffMs = 0;
  private lastCrossingAt = 0;
  private retryAt = 0;
  private recordsAfter = 0;

  offline = false;
  blocked: Blocked = null;
  storageFull = false;
  storageWarning = false;
  /** The last picture could not be written to the phone. */
  storeFailed = false;
  /** Bytes already evicted in the current low-storage episode: browsers report freed space late. */
  private freed = 0;
  /** Device times of the pictures stored in the last few seconds. */
  private recent: number[] = [];
  /** The server has not yet been told that everything arrived. */
  private unsent = false;
  serverFull = false;
  lastStoredAt = 0;

  constructor(private deps: Deps, readonly session: Session) {
    if (session.clock) this.samples = [session.clock];
  }

  async init(): Promise<void> {
    const all = await this.deps.store.load();
    for (const f of all.frames) this.frames.set(f.id, f);
    this.order = all.frames.filter((f) => this.mine(f)).sort((a, b) => a.t - b.t);
    for (const c of all.crossings) this.crossings.set(c.key, c);
    for (const g of all.gaps) this.gaps.set(g.id, g);
    this.unsent = this.session.windows.length > 0 && !this.drained();
  }

  private mine(x: { raceUuid: string; cameraId: string }) {
    return x.raceUuid === this.session.raceUuid && x.cameraId === this.session.cameraId;
  }
  private save() { this.deps.save(this.session); }
  get clock(): ClockSample { return bestClock(this.samples); }
  serverNow(): number { return this.deps.now() + this.clock.offsetMs; }

  go(position: CameraPosition, name: string): void {
    this.session.position = position;
    this.session.name = name;
    if (this.session.goAt === null) {
      this.session.goAt = this.serverNow();
      this.session.windows = [...this.session.windows, [this.session.goAt, null]];
    }
    this.blocked = null;
    this.retryAt = 0;
    this.save();
  }

  stop(): void {
    const end = this.serverNow();
    void this.endStretch();
    this.unsent = true;
    this.session.windows = this.session.windows.map(([a, b]) => [a, b ?? end]);
    this.session.goAt = null;
    this.save();
  }

  activity(): Activity {
    return raceActivity(this.session.race, this.serverNow(), this.deps.config(), this.offline);
  }

  /** Something the next gap should be explained by (app hidden, camera lost). */
  noteProblem(reason: GapReason): void { this.problem = reason; }

  // ---- capture -------------------------------------------------------------------------------------------------
  async capture(): Promise<void> {
    if (this.busy.capture) return;
    // Refused after the server had accepted this camera (module switched off, an old release): keep the pictures, as offline.
    const refused = this.blocked === "camera_limit" || (this.blocked === "not_allowed" && this.session.lastFeedAt === null);
    if (this.session.goAt === null || refused || this.activity() !== "collecting") {
      await this.endStretch();
      return;
    }
    this.busy.capture = true;
    try {
      const config = this.deps.config();
      const due = this.deps.now();
      this.session.framesExpected += this.session.expectedAt === null ? 1 : Math.max(1, Math.round((due - this.session.expectedAt) / config.intervalMs));
      this.session.expectedAt = due;
      if (this.storageFull) { this.problem = "storage_full"; return; }
      const offsetMs = this.clock.offsetMs;
      const t = this.deps.now() + offsetMs;
      const shot = await this.deps.shoot();
      if (!shot) { this.problem ??= "camera_lost"; return; }
      const f: FrameRecord = {
        id: this.deps.uuid(), raceUuid: this.session.raceUuid, cameraId: this.session.cameraId, t, clockOffsetMs: offsetMs,
        seq: ++this.session.frameSeq, intervalMs: config.intervalMs, clockRttMs: Math.min(this.clock.rttMs, 600_000),
        w: shot.w, h: shot.h, size: shot.blob.size, sha256: await this.deps.sha256(shot.blob), refs: [], uploaded: false,
      };
      try {
        await this.deps.store.addFrame(f, shot.blob);
      } catch {
        this.storeFailed = true;
        this.problem = "storage_full";
        return;
      }
      this.storeFailed = false;
      const last = this.session.lastFrameAt;
      if (last !== null && t - last > Math.max(3 * config.intervalMs, 3000)) await this.addGap(last, t, this.problem ?? "interrupted");
      this.problem = null;
      this.frames.set(f.id, f);
      this.order.push(f);
      this.session.lastFrameAt = t;
      this.session.framesCaptured++;
      this.lastStoredAt = this.deps.now();
      this.recent = [...this.recent.filter((x) => this.lastStoredAt - x <= 5000), this.lastStoredAt];
      this.save();
    } finally {
      this.busy.capture = false;
    }
  }

  /**
   * No more pictures are expected (between waves, race over, Stop): the next one does not close a "gap". If something had
   * already stopped the pictures, say so now.
   */
  private async endStretch(): Promise<void> {
    const last = this.session.lastFrameAt, problem = this.problem;
    this.problem = null;
    if (last === null && this.session.expectedAt === null) return;
    this.session.lastFrameAt = null;
    this.session.expectedAt = null;
    this.save();
    const finished = Math.max(0, ...(this.session.race?.waves.map((w) => w.finishedAt ?? 0) ?? []));
    const end = finished > (last ?? 0) ? finished : this.serverNow();
    if (last !== null && problem && end - last > Math.max(3 * this.deps.config().intervalMs, 3000)) await this.addGap(last, end, problem);
  }

  private async addGap(from: number, to: number, reason: GapReason, of: { raceUuid: string; cameraId: string } = this.session): Promise<void> {
    const g: GapRecord = { id: this.deps.uuid(), raceUuid: of.raceUuid, cameraId: of.cameraId, from: Math.round(from), to: Math.round(to), reason, sent: false };
    this.gaps.set(g.id, g);
    await this.deps.store.putGap(g);
  }

  // ---- judge events (read only) ----------------------------------------------------------------------------------
  async poll(): Promise<void> {
    if (this.busy.poll || (this.blocked === "not_allowed" && this.deps.now() < this.retryAt)) return;
    this.busy.poll = true;
    try {
      for (let page = 0; page < 20; page++) {
        const sentAt = this.deps.now();
        const feed = await this.deps.api.feed(this.session.raceUuid, this.session.cursor);
        this.samples = [...this.samples, clockSample(sentAt, this.deps.now(), feed.serverTime)].slice(-12);
        this.session.clock = this.clock;
        this.session.race = feed.race;
        this.offline = false;
        if (this.blocked === "not_allowed") this.blocked = null;
        for (const c of feed.crossings) await this.addCrossing(c);
        for (const id of feed.cancelled) await this.cancel(id);
        this.session.cursor = feed.lastSeq;
        if (!feed.more) {
          // Only a fully read feed moves the pruning horizon.
          this.session.lastFeedAt = feed.serverTime;
          break;
        }
      }
      this.save();
    } catch (e) {
      if (status(e) === 404) { this.blocked = "not_allowed"; this.retryAt = this.deps.now() + 60_000; }
      else this.offline = true;
    } finally {
      this.busy.poll = false;
    }
  }

  private async addCrossing(c: CrossingEvent): Promise<void> {
    const { windows, raceUuid, cameraId } = this.session;
    if (!windows.some(([from, to]) => c.at >= from && (to === null || c.at <= to))) return;
    const key = `${raceUuid}:${cameraId}:${c.crossingId}`;
    if (this.crossings.has(key)) return; // the same notification again
    const record: CrossingRecord = { key, crossingId: c.crossingId, raceUuid, cameraId, at: c.at, done: false, sent: false, observation: null, cancelled: c.cancelled };
    this.crossings.set(key, record);
    this.lastCrossingAt = this.deps.now();
    await this.deps.store.putCrossing(record);
    await this.associate(record); // pin its frames at once
  }

  private async cancel(crossingId: string): Promise<void> {
    const c = this.crossings.get(`${this.session.raceUuid}:${this.session.cameraId}:${crossingId}`);
    if (!c || c.cancelled) return;
    c.cancelled = true;
    await this.deps.store.putCrossing(c);
  }

  private async associate(c: CrossingRecord): Promise<void> {
    const config = this.deps.config();
    const selection = selectWindow(this.order, c.at, config);
    for (const ref of selection.frames) {
      const f = this.frames.get(ref.frameId); // may have been evicted while an earlier one was being saved
      if (!f || f.refs.includes(c.crossingId)) continue;
      if (!f.refs.length) this.session.images++;
      f.refs = [...f.refs, c.crossingId];
      await this.deps.store.putFrame(f);
    }
    if (this.serverNow() < c.at + settleMs(config)) return;
    const frames = this.order.filter((f) => f.refs.includes(c.crossingId)).map((f) => ({ frameId: f.id, offsetMs: Math.round(f.t - c.at) }));
    const expired = !this.order.length || this.order[0]!.t > c.at;
    c.observation = {
      crossingId: c.crossingId,
      frames,
      missingBefore: selection.missingBefore,
      missingAfter: selection.missingAfter,
      reason: !frames.length ? (expired && this.serverNow() - c.at > config.bufferSec * 1000 ? "expired" : "not_capturing")
        : selection.missingBefore || selection.missingAfter ? "partial" : null,
      clockOffsetMs: this.clock.offsetMs,
      clockRttMs: Math.min(this.clock.rttMs, 600_000),
    };
    c.done = true;
    await this.deps.store.putCrossing(c);
  }

  // ---- windows, pruning, storage ---------------------------------------------------------------------------------
  async maintain(): Promise<void> {
    if (this.busy.maintain) return;
    this.busy.maintain = true;
    try {
      // Each step on its own: a failing write must not stop the next step, or the upload that frees space.
      const attempt = async (step: () => Promise<void>) => { try { await step(); } catch { this.storageWarning = true; } };
      for (const c of this.crossings.values()) if (!c.done && this.mine(c)) await attempt(() => this.associate(c));
      await attempt(() => this.prune());
      await attempt(() => this.limitStorage());
    } finally {
      this.busy.maintain = false;
    }
  }

  private isDone(f: FrameRecord, crossingId: string) {
    return this.crossings.get(`${f.raceUuid}:${f.cameraId}:${crossingId}`)?.done === true;
  }

  private async forget(ids: string[]): Promise<void> {
    if (!ids.length) return;
    const gone = new Set(ids);
    for (const id of ids) this.frames.delete(id);
    this.order = this.order.filter((f) => !gone.has(f.id));
    await this.deps.store.deleteFrames(ids);
  }

  private async prune(): Promise<void> {
    const horizon = Math.min(this.serverNow(), this.session.lastFeedAt ?? this.session.windows[0]?.[0] ?? this.serverNow());
    const cutoff = horizon - this.deps.config().bufferSec * 1000;
    const old = this.serverNow() - DAY_MS;
    // Unreferenced frames past the buffer go; referenced ones only after the server has them. Another race's frames are not
    // judged by this race's feed: they stay a day.
    await this.forget([...this.frames.values()].filter((f) => this.mine(f)
      ? f.t < cutoff && (!f.refs.length || (f.uploaded && f.refs.every((r) => this.isDone(f, r))))
      : f.t < old && (!f.refs.length || f.uploaded)).map((f) => f.id));
  }

  private localBytes(): number {
    let n = 0;
    for (const f of this.frames.values()) if (!f.uploaded) n += f.size;
    return n;
  }

  private async limitStorage(): Promise<void> {
    const limit = this.deps.config().storageLimitMb * MB;
    const free = await this.deps.freeMb();
    let used = this.localBytes();
    const low = free !== null && free < MIN_FREE_MB;
    if (!low) this.freed = 0;
    // Over the limit: back to just under it. Low phone storage: only what is missing, less what was already given back.
    const need = Math.max(used > limit ? used - limit * 0.95 : 0, low ? (MIN_FREE_MB - free) * MB - this.freed : 0);
    if (need > 0) {
      const newest = this.serverNow() - KEEP_MS;
      const evict: FrameRecord[] = [];
      let bytes = 0;
      for (const f of [...this.frames.values()].filter((f) => !f.refs.length && f.t < newest).sort((a, b) => a.t - b.t)) {
        if (bytes >= need) break;
        evict.push(f);
        bytes += f.size;
      }
      if (evict.length) {
        used -= bytes;
        if (low) this.freed += bytes;
        await this.forget(evict.map((f) => f.id)); // first: writing may be what no longer works
        await this.recordEvicted(evict);
      }
    }
    this.storageFull = used > limit || (free !== null && free < MIN_FREE_MB / 3);
    this.storageWarning = this.storageFull || low || used > limit * 0.8;
  }

  /** Frames still inside the rolling buffer's horizon were needed: say that they are gone, one gap per stretch. */
  private async recordEvicted(evicted: FrameRecord[]): Promise<void> {
    for (const group of groupByCamera(evicted)) {
      const from = group[0]!.t, to = group[group.length - 1]!.t;
      const last = [...this.gaps.values()].find((g) => g.reason === "evicted" && g.raceUuid === group[0]!.raceUuid && g.cameraId === group[0]!.cameraId && from >= g.from && from - g.to < 10_000);
      if (!last) { await this.addGap(from, to, "evicted", group[0]!); continue; }
      last.to = Math.max(last.to, Math.round(to));
      last.sent = false;
      await this.deps.store.putGap(last);
    }
  }

  // ---- heartbeat and upload --------------------------------------------------------------------------------------
  private stats(): CameraStats {
    const s = this.session, c = this.deps.config();
    return {
      framesCaptured: s.framesCaptured, framesExpected: s.framesExpected, localMb: Math.round(this.localBytes() / MB),
      pendingUploads: this.pendingUploads(), failed: this.failedCount(), uploadedBytes: s.uploadedBytes, crossings: this.crossingCount(), clockRttMs: Math.min(this.clock.rttMs, 600_000),
      phase: s.goAt === null ? "stopped" : this.activity(),
      intervalMs: c.intervalMs, maxWidth: c.maxWidth, quality: c.quality, preMs: c.preMs, postMs: c.postMs, bufferSec: c.bufferSec,
    };
  }

  private async register(raceUuid: string, extra: Partial<CameraStats> = {}): Promise<void> {
    const { cameraId, name, position } = this.session;
    if (!position) return;
    await this.deps.api.heartbeat(raceUuid, { cameraId, name: name || "Camera", position, stats: { ...this.stats(), ...extra } });
  }

  async heartbeat(extra: Partial<CameraStats> = {}): Promise<void> {
    // After Stop the phone keeps reporting until everything has arrived, so the dataset page does not show it waiting for ever.
    if ((this.session.goAt === null && !this.unsent) || this.blocked === "not_allowed") return;
    try {
      const drained = this.drained();
      await this.register(this.session.raceUuid, { freeMb: await this.deps.freeMb(), ...extra });
      this.blocked = null;
      this.unsent = !drained;
    } catch (e) {
      if (code(e) === "camera_limit") this.blocked = "camera_limit";
      else if (status(e) === 404) this.blocked = "not_allowed";
    }
  }

  private queue(): FrameRecord[] {
    return [...this.frames.values()].filter((f) => f.refs.length && !f.uploaded && !f.failed).sort((a, b) => a.t - b.t);
  }
  pendingUploads(): number { return this.queue().length; }
  /** Labelled pictures and records the server refused: kept on the phone, shown, retried on request. */
  failedCount(): number {
    let n = 0;
    for (const f of this.frames.values()) if (f.failed && f.refs.length && !f.uploaded) n++;
    for (const c of this.crossings.values()) if (c.refused) n++;
    for (const g of this.gaps.values()) if (g.refused) n++;
    return n;
  }
  async retryFailed(): Promise<void> {
    const again = new Set<string>();
    for (const f of this.frames.values()) {
      if (!f.failed || f.uploaded) continue;
      f.failed = false;
      this.attempts.delete(f.id);
      for (const r of f.refs) again.add(`${f.raceUuid}:${f.cameraId}:${r}`);
      await this.deps.store.putFrame(f);
    }
    for (const c of this.crossings.values()) if (c.refused || again.has(c.key)) { c.refused = false; c.sent = false; await this.deps.store.putCrossing(c); }
    for (const g of this.gaps.values()) if (g.refused) { g.refused = false; await this.deps.store.putGap(g); }
    this.uploadAfter = 0;
    this.recordsAfter = 0;
  }
  crossingCount(): number {
    let n = 0;
    for (const c of this.crossings.values()) if (this.mine(c) && !c.cancelled) n++;
    return n;
  }

  /**
   * One upload step. One request at a time; while collecting it is held to `uploadKBps` and waits out the seconds after a
   * crossing (unless the backlog is large), so it never competes with capture or with judges on the same network.
   */
  async upload(): Promise<void> {
    if (this.busy.upload || this.blocked === "not_allowed" || this.offline) return;
    const now = this.deps.now();
    if (now < this.uploadAfter) return;
    const collecting = this.session.goAt !== null && this.activity() === "collecting";
    const queue = this.queue();
    if (collecting && now - this.lastCrossingAt < BUSY_MS && queue.length < BUSY_BACKLOG && queue[0] && queue[0].t > this.serverNow() - MAX_HOLD_MS) return;
    this.busy.upload = true;
    try {
      let sent = 0, tried = 0, refusal: unknown = null;
      const skipped = new Set<string>(); // races that refused a picture in this step
      // While collecting, one second's worth of the upload limit per step; otherwise up to 20 pictures.
      const budget = collecting ? this.deps.config().uploadKBps * 1024 : Infinity;
      for (const f of queue) {
        if (sent >= budget || tried >= 20) break;
        if (skipped.has(f.raceUuid)) continue;
        tried++;
        const blob = await this.deps.store.blob(f.id);
        if (!blob) { f.failed = true; await this.deps.store.putFrame(f); continue; }
        try {
          await this.deps.api.frame(f, blob);
        } catch (e) {
          if (status(e) === 410) { await this.forget([f.id]); continue; } // the owner deleted this dataset
          if (!refusedByServer(e)) throw e;
          if (code(e) === "unknown_camera") await this.register(f.raceUuid);
          else if (BAD_CONTENT.includes(status(e)) || code(e) === "frame_conflict") {
            const n = (this.attempts.get(f.id) ?? 0) + 1;
            this.attempts.set(f.id, n);
            if (n >= 3) { f.failed = true; await this.deps.store.putFrame(f); }
          }
          refusal = e;
          skipped.add(f.raceUuid);
          continue;
        }
        // The server answered that it stored exactly these bytes: the local copy may go.
        f.uploaded = true;
        await this.deps.store.putFrame(f);
        await this.deps.store.dropBlob(f.id);
        this.session.uploadedBytes += f.size;
        sent += f.size;
      }
      if (now >= this.recordsAfter) await this.sendRecords();
      if (refusal && !sent) throw refusal;
      this.serverFull = false;
      this.backoffMs = 0;
      this.uploadAfter = collecting ? now + (sent / budget) * 1000 : 0;
      this.save();
    } catch (e) {
      this.serverFull = status(e) === 507;
      this.backoffMs = Math.min(this.serverFull ? 300_000 : 60_000, Math.max(2000, this.backoffMs * 2));
      this.uploadAfter = this.deps.now() + this.backoffMs;
    } finally {
      this.busy.upload = false;
    }
  }

  private async sendRecords(): Promise<void> {
    const ready = [...this.crossings.values()].filter((c) =>
      c.done && !c.sent && !c.refused && c.observation!.frames.every(({ frameId }) => { const f = this.frames.get(frameId); return !f || f.uploaded || f.failed; }));
    await this.sendGroups(ready, 50,
      (batch) => this.deps.api.observations(batch[0]!.raceUuid, batch[0]!.cameraId,
        batch.map((c) => this.report(c))),
      (c) => this.deps.store.putCrossing(c));
    await this.sendGroups([...this.gaps.values()].filter((g) => !g.sent && !g.refused), 100,
      (batch) => this.deps.api.gaps(batch[0]!.raceUuid, batch[0]!.cameraId, batch),
      (g) => this.deps.store.putGap(g));
  }

  /** The observation as sent: pictures the server refused are missing from it, and it says so. */
  private report(c: CrossingRecord): ObservationUpload {
    const o = c.observation!;
    const lost = o.frames.filter((r) => this.frames.get(r.frameId)?.failed);
    if (!lost.length) return o;
    const before = lost.filter((r) => r.offsetMs < 0).length;
    return { ...o, frames: o.frames.filter((r) => !lost.includes(r)), missingBefore: o.missingBefore + before, missingAfter: o.missingAfter + lost.length - before, reason: "partial" };
  }

  /** Pictures stored per second, measured over the last five seconds; 0 when they have stopped. */
  fps(): number {
    const now = this.deps.now(), r = this.recent.filter((x) => now - x <= 5000);
    if (r.length < 2 || now - r[r.length - 1]! > Math.max(2000, 2 * this.deps.config().intervalMs)) return 0;
    return ((r.length - 1) * 1000) / (r[r.length - 1]! - r[0]!);
  }

  /** Captures that were due and produced no stored picture. */
  missedFrames(): number {
    return Math.max(0, this.session.framesExpected - this.session.framesCaptured);
  }

  /** Judged crossings for which this phone has no picture. */
  missedCount(): number {
    let n = 0;
    for (const c of this.crossings.values()) if (this.mine(c) && !c.cancelled && c.observation && !c.observation.frames.length) n++;
    return n;
  }

  /** Per race and camera. A batch refused for its content is sent one by one, so only the bad record is set aside. */
  private async sendGroups<T extends { raceUuid: string; cameraId: string; sent: boolean; refused?: boolean }>(
    list: T[], size: number, send: (batch: T[]) => Promise<void>, keep: (x: T) => Promise<void>,
  ): Promise<void> {
    const attempt = async (batch: T[]) => {
      try {
        await this.sendRegistered(batch[0]!.raceUuid, () => send(batch));
      } catch (e) {
        if (!refusedByServer(e)) throw e;
        return e;
      }
      for (const x of batch) { x.sent = true; await keep(x); }
      return null;
    };
    for (const group of groupByCamera(list)) {
      const batch = group.slice(0, size);
      const refusal = await attempt(batch);
      if (!refusal) continue;
      if (BAD_CONTENT.includes(status(refusal))) {
        for (const x of batch) {
          const e = await attempt([x]);
          if (e && BAD_CONTENT.includes(status(e))) { x.refused = true; await keep(x); }
        }
      } else this.recordsAfter = this.deps.now() + 30_000; // the race refuses us for now: try later, do the others
    }
  }

  private async sendRegistered(raceUuid: string, send: () => Promise<void>): Promise<void> {
    try { await send(); } catch (e) {
      if (code(e) !== "unknown_camera") throw e;
      await this.register(raceUuid);
      await send();
    }
  }

  /** Everything this camera holds is on the server. */
  drained(): boolean {
    return !this.queue().length && ![...this.crossings.values()].some((c) => !c.sent && !c.refused && (c.done || this.mine(c))) && ![...this.gaps.values()].some((g) => !g.sent && !g.refused);
  }
}

function groupByCamera<T extends { raceUuid: string; cameraId: string }>(list: T[]): T[][] {
  const groups = new Map<string, T[]>();
  for (const x of list) {
    const key = `${x.raceUuid}:${x.cameraId}`;
    groups.set(key, [...(groups.get(key) ?? []), x]);
  }
  return [...groups.values()];
}
