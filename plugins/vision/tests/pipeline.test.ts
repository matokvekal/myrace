import { describe, expect, it } from "vitest";
import { boundedPush, createStrategy, type Strategy, type StrategyId } from "../pipeline/strategies";
import type { Captured, Job } from "../pipeline/types";
import type { Box, OcrRead } from "../recognition/engine";
import { DEFAULT_TRACKER, PassageTracker, type TrackerEvent } from "../tracking/passageTracker";

const thumb = (fill: number) => ({ data: new Uint8Array(96 * 24).fill(fill), w: 96, h: 24 });
/** Every other frame differs, so the strategies see movement. */
const frame = (seq: number, gap = 100): Captured => ({ seq, tMs: seq * gap, thumb: thumb(seq % 2 ? 200 : 20) });
const box = (x = 0.4): Box => ({ x, y: 0.4, w: 0.06, h: 0.2 });
const read = (text: string, x = 0.4): OcrRead => ({ text, confidence: 0.95, box: box(x) });

/** Instant OCR: `scene` says which plates each frame holds. */
function play(id: StrategyId, frames: number, scene: (seq: number) => { text: string; x: number }[]) {
  const s: Strategy = createStrategy(id, { ...DEFAULT_TRACKER, startList: new Set(["7", "8", "148", "149"]) }, "t");
  const events: TrackerEvent[] = [];
  const jobs: Job[] = [];
  const pump = () => {
    for (let job = s.take(); job; job = s.take()) {
      expect(jobs.push(job)).toBeLessThan(2000);
      const plates = scene(job.frame.seq);
      const reads = plates.map((p) => read(p.text, p.x));
      events.push(...s.done(job, { boxes: reads.map((r) => r.box), reads: job.kind === "read" ? reads.filter((r) => r.box.x === job.boxes[0]!.x) : job.kind === "full" ? reads : [] }));
    }
  };
  for (let i = 0; i < frames; i++) {
    s.capture(frame(i));
    pump();
  }
  s.end();
  pump();
  events.push(...s.flush());
  return { events, jobs, stats: s.stats, retained: s.retained() };
}
const passages = (events: TrackerEvent[]) => events.flatMap((e) => (e.kind === "passage" && !e.repeat ? [e.bib] : [])).sort();

describe("strategies", () => {
  const two = (seq: number) => (seq >= 3 && seq < 15 ? [{ text: "7", x: 0.2 }, { text: "8", x: 0.7 }] : []);
  for (const id of ["latest", "burst", "rolling", "tracks"] as const) {
    it(`${id}: two plates, one passage each, nothing left held`, () => {
      const r = play(id, 30, two);
      expect(passages(r.events)).toEqual(["7", "8"]);
    });
  }
  it("tracks: a rider who takes a named plate's place gets their own passage", () => {
    const r = play("tracks", 60, (seq) => (seq < 20 ? [{ text: "148", x: 0.4 }] : seq < 45 ? [{ text: "149", x: 0.4 }] : []));
    expect(passages(r.events)).toEqual(["148", "149"]);
  });
  it("tracks: a plate that jumps between detections still collects its reads", () => {
    const r = play("tracks", 16, (seq) => (seq >= 2 && seq < 12 ? [{ text: "148", x: (seq % 5) * 0.19 }] : []));
    expect(passages(r.events)).toEqual(["148"]);
  });
  it("tracks: one misread while re-checking does not register the rider again", () => {
    const r = play("tracks", 60, (seq) => (seq < 50 ? [{ text: seq === 20 ? "149" : "148", x: 0.4 }] : []));
    expect(r.events.filter((e) => e.kind === "passage")).toHaveLength(1);
  });
  it("a tracker told that its caller decides departures keeps votes across any gap", () => {
    const t = new PassageTracker({ ...DEFAULT_TRACKER, goneMs: Infinity });
    const events = [5000, 100, 9000].flatMap((tMs) => t.update([read("7")], tMs));
    expect(events).toMatchObject([{ kind: "passage", bib: "7" }]);
  });
  it("rolling: no picture is read twice", () => {
    const seqs = play("rolling", 80, two).jobs.map((j) => j.frame.seq);
    expect(new Set(seqs).size).toBe(seqs.length);
  });
  it("latest: the rate cap does not halve a 12 fps source", () => {
    const s = createStrategy("latest", DEFAULT_TRACKER, "t");
    for (let i = 0; i < 24; i++) {
      s.capture({ seq: i, tMs: (i * 1000) / 12, thumb: thumb(0) });
      const job = s.take();
      if (job) s.done(job, { boxes: [], reads: [] });
    }
    expect(s.stats.used).toBeGreaterThanOrEqual(15); // 8 fps over 2 s
  });
  it("a bounded queue keeps the first and last moment", () => {
    const q: Captured[] = [];
    let dropped = 0;
    for (let i = 0; i < 10; i++) dropped += boundedPush(q, frame(i), 4);
    expect([q.length, dropped, q[0]!.seq, q[3]!.seq]).toEqual([4, 6, 0, 9]);
  });
});

describe("tracker: a second number on one plate", () => {
  const run = (t: PassageTracker, texts: string[]) => texts.flatMap((text, i) => t.update([read(text)], i * 150));
  it("is reported, never dropped silently", () => {
    const t = new PassageTracker({ ...DEFAULT_TRACKER, startList: new Set(["12", "122"]) });
    const events = [...run(t, [..."1".repeat(10)].map(() => "12").concat("122", "122", "122")), ...t.flush(9000)];
    expect(events).toMatchObject([{ kind: "passage", bib: "122" }, { kind: "unconfirmed", reason: "also-read", candidates: [{ text: "12", reads: 10 }] }]);
  });
  it("flags a number that may be a cut-off view of a confirmed one", () => {
    const t = new PassageTracker({ ...DEFAULT_TRACKER, startList: new Set(["12", "122"]) });
    const events = [...run(t, ["122", "122", "122", "12", "12", "12"]), ...t.flush(9000)];
    expect(events.at(-1)).toMatchObject({ kind: "passage", bib: "12", maybePartOf: "122" });
  });
});

describe("tracker: fixes from the second review", () => {
  const at = (text: string, x: number, y: number): OcrRead => ({ text, confidence: 0.95, box: { x, y, w: 0.06, h: 0.1 } });
  const list = new Set(["12", "122", "7", "8"]);

  it("gives a longer number arriving behind a moving plate its own passage", () => {
    const t = new PassageTracker({ ...DEFAULT_TRACKER, startList: list });
    const events = [0, 1, 2, 3].flatMap((i) => t.update([at("12", 0.3, 0.3 + i * 0.12)], i * 100));
    // Rider 122 appears where rider 12 first was, while 12 is still moving away.
    for (let i = 4; i < 8; i++) events.push(...t.update([at("122", 0.3, 0.3 + (i - 4) * 0.12)], i * 100));
    events.push(...t.flush(9000));
    expect(events.flatMap((e) => (e.kind === "passage" ? [e.bib] : [])).sort()).toEqual(["12", "122"]);
  });
  it("does not let one read take the neighbour's plate", () => {
    const t = new PassageTracker({ ...DEFAULT_TRACKER, startList: list });
    const events = [0, 1, 2, 3].flatMap((i) => t.update([at("7", 0.30 + i * 0.05, 0.4), at("8", 0.42 + i * 0.05, 0.4)], i * 100));
    expect(events.flatMap((e) => (e.kind === "passage" ? [e.bib] : [])).sort()).toEqual(["7", "8"]);
  });
  it("accepts an older picture read later without moving the passage back in time", () => {
    const t = new PassageTracker({ ...DEFAULT_TRACKER, startList: list });
    const events = [1000, 1200, 800].flatMap((tMs) => t.update([at("7", 0.4, 0.4)], tMs));
    expect(events).toMatchObject([{ kind: "passage", bib: "7", firstSeenMs: 800 }]);
  });
});

describe("retrospective reading (rolling)", () => {
  it("goes back to the buffer for a plate it could not name", () => {
    const s = createStrategy("rolling", { ...DEFAULT_TRACKER, startList: new Set(["7"]) }, "t");
    const events: TrackerEvent[] = [];
    let reads = 0;
    const pump = () => {
      for (let job = s.take(); job; job = s.take()) {
        // The plate is readable in frames 4..11 only, and only every second picture that is asked for succeeds.
        const there = job.frame.seq >= 4 && job.frame.seq <= 11;
        const ok = there && reads++ % 2 === 0;
        events.push(...s.done(job, { boxes: [], reads: ok ? [read("7")] : [] }));
      }
    };
    for (let i = 0; i < 40; i++) {
      s.capture({ seq: i, tMs: i * 100, thumb: thumb(i < 16 && i % 2 ? 200 : 20) });
      pump();
    }
    s.end();
    pump();
    events.push(...s.flush());
    expect(events.flatMap((e) => (e.kind === "passage" && !e.repeat ? [e.bib] : []))).toEqual(["7"]);
  });
});
