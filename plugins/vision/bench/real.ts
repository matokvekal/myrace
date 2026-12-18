/**
 * Real footage, step 2: replays the recorded model output (tests/footage.mjs) against the hand-made ground truth
 * in footage/truth/. Numbers and crossing order are scored separately. Everything read and written is private
 * (git-ignored) except the summary tables, which hold no pictures.
 *
 *   vite-node bench/real.ts
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { associate, type TimedRead } from "../crossing/associate";
import { DEFAULT_CROSSING, findCrossing, finishOrder, type FrontPoint, type Line } from "../crossing/crossing";
import { BoxTracker, type Detection } from "../crossing/tracks";
import { STRATEGIES, TUNING, type StrategyId } from "../pipeline/strategies";
import { isBibText, type Box, type OcrRead } from "../recognition/engine";
import { DEFAULT_TRACKER, PassageTracker, type TrackerEvent } from "../tracking/passageTracker";
import { simulate, type CachedFrame, type RunId } from "./simulate";

interface Rider { id: string; bib: string; sure: boolean; from: number; to: number; file: number; box: number[] }
interface Truth {
  video: string; size: [number, number]; riders: Rider[];
  crossings: { rider: string; frame: number; uncertaintyFrames: number; at: [number, number] }[];
}
interface Read extends OcrRead { digits: string; digitsConfidence: number }
interface OcrFrame { index: number; tMs: number; thumb: string; thumbH: number; detMs: number; recMs: number; reads: Read[] }
interface Recording { video: string; model: string; side: number; roi: [number, number, number, number]; frames: OcrFrame[] }
interface Video { id: string; ocrEvery: number; roi: [number, number, number, number]; line: { behind: [number, number]; keys: { t: number; a: [number, number]; b: [number, number] }[] } | null }

const load = <T>(path: string): T => JSON.parse(readFileSync(path, "utf8")) as T;
const videos = load<Video[]>("footage/videos.json");
const truths = new Map(videos.map((v) => [v.id, load<Truth>(`footage/truth/${v.id}.json`)]));
const median = (list: number[]) => (list.length ? [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)]! : 0);
const pct = (a: number, b: number) => (b ? `${Math.round((100 * a) / b)}%` : "-");
const table = (head: string[], rows: (string | number)[][]) => [head, head.map(() => "---"), ...rows].map((r) => `| ${r.join(" | ")} |`).join("\n");

const engines = [...new Set(videos.flatMap((v) => readdirSync(`footage/${v.id}`).flatMap((f) => (f.startsWith("ocr-") ? [f.slice(4, -5)] : []))))]
  .filter((e) => videos.every((v) => existsSync(`footage/${v.id}/ocr-${e}.json`)));

/** Could this number be an uncertain rider's ("6?", "1??", "?")? Then it is neither right nor wrong until reviewed. */
const maybe = (truth: Truth, bib: string) => truth.riders.some((r) => !r.sure && (r.bib === "?" || bib === r.bib || new RegExp(`^${r.bib.replace(/\?+/g, "\\d+")}$`).test(bib)));
const sureBibs = (truth: Truth) => [...new Set(truth.riders.filter((r) => r.sure).map((r) => r.bib))];
/** The read's box centre lies on the hand-drawn plate. */
const onPlate = (read: Box, rider: Rider, size: [number, number]) => {
  const x = (read.x + read.w / 2) * size[0], y = (read.y + read.h / 2) * size[1];
  const [bx, by, bw, bh] = rider.box as [number, number, number, number];
  return x >= bx && x <= bx + bw && y >= by && y <= by + bh;
};

interface Run { found: Set<string>; wrong: string[]; unreviewed: string[]; repeats: number; looked: Set<number>; delays: number[]; dropped: number; backlogMs: number }

/** "offline": every recorded frame is read, nothing waits. Otherwise a strategy on a clock at `slow` x this PC. */
function run(recording: Recording, truth: Truth, strategy: RunId | "offline", slow: number, digitsOnly: boolean, ocrEvery: number, useList = true): Run {
  const bibs = sureBibs(truth);
  const startList = useList ? new Set(bibs) : undefined;
  // A registration is right only for the rider who wore the number AND while that rider was on screen (1 s slack).
  const windows = new Map(bibs.map((bib) => { const mine = truth.riders.filter((r) => r.bib === bib); return [bib, [Math.min(...mine.map((r) => r.from)) - 1, Math.max(...mine.map((r) => r.to)) + 1] as const]; }));
  const inWindow = (bib: string, atSec: number) => { const w = windows.get(bib); return !!w && atSec >= w[0] && atSec <= w[1]; };
  const looked = new Set<number>();
  const pick = (r: Read): OcrRead => (digitsOnly ? { box: r.box, text: r.digits, confidence: r.digitsConfidence } : r);
  let passages: { bib: string; atSec: number }[] = [], repeats = 0, delays: number[] = [], dropped = 0, backlogMs = 0;
  if (strategy === "offline") {
    const tracker = new PassageTracker({ ...DEFAULT_TRACKER, startList }, "off");
    const events: TrackerEvent[] = [];
    recording.frames.forEach((f, i) => { looked.add(i); events.push(...tracker.update(f.reads.map(pick), f.tMs)); });
    events.push(...tracker.flush(recording.frames.at(-1)!.tMs));
    for (const e of events) if (e.kind === "passage") e.repeat ? repeats++ : passages.push({ bib: e.bib, atSec: e.lineMs / 1000 });
  } else {
    const frames: CachedFrame[] = recording.frames.map((f) => ({ thumb: new Uint8Array(Buffer.from(f.thumb, "base64")), reads: f.reads }));
    const profile = { detMs: median(recording.frames.map((f) => f.detMs)) * slow, recMs: (median(recording.frames.flatMap((f) => (f.reads.length ? [f.recMs / f.reads.length] : [])))) * slow };
    const scenario = { plates: bibs.map((bib) => ({ bib, enter: windows.get(bib)![0], leave: windows.get(bib)![1] })) } as never;
    const out = simulate(scenario, frames, { strategy, profile, fps: 30 / ocrEvery, thumb: { w: 384, h: recording.frames[0]!.thumbH }, digitsOnly, tracker: { startList }, onJob: (j) => looked.add(j.frame.seq) });
    passages = [...out.comparison.matched, ...out.comparison.unexpected];
    repeats = out.suppressedRepeats; delays = out.delays; dropped = out.droppedFrames; backlogMs = out.backlogMs;
  }
  const found = new Set<string>(), wrong: string[] = [], unreviewed: string[] = [];
  for (const { bib, atSec } of passages) {
    if (bibs.includes(bib) && !found.has(bib) && inWindow(bib, atSec)) found.add(bib);
    else if (!bibs.includes(bib) && maybe(truth, bib)) unreviewed.push(bib);
    else wrong.push(bib); // a number nobody wore, a second registration of a rider, or a right number outside that rider's time on screen
  }
  return { found, wrong, unreviewed, repeats, looked, delays, dropped, backlogMs };
}

const report: string[] = ["# Real footage: results", "", "Made by `bench/real.ts` from recorded model output. Small sample: read the counts, not the percentages.", "", "**The tracker is given the verified numbers as its start list** (except in rows marked NO start list). A number counts as found only for the rider who wore it and inside that rider's time on screen (1 s slack); the same number elsewhere is wrong. Number attachment to crossings uses 2 reads (the tracker uses 3) and matches object and OCR frames by identical capture time."];
const detail: unknown[] = [];

// ---- 1. Can the engine read the plate on the best frame, and does the pipeline find that frame by itself?
const totalSure = videos.reduce((s, v) => s + sureBibs(truths.get(v.id)!).length, 0);
const attribution: (string | number)[][] = [];
const misses: (string | number)[][] = [];
for (const engine of engines) {
  for (const digitsOnly of engine.startsWith("digits") || engine.startsWith("F-") ? [false] : [false, true]) {
    const name = `${engine}${digitsOnly ? " numeric-only" : ""}`;
    let onBest = 0, anywhere = 0, enough = 0;
    for (const v of videos) {
      const truth = truths.get(v.id)!;
      const rec = load<Recording>(`footage/${v.id}/ocr-${engine}.json`);
      const automatic = run(rec, truth, "offline", 1, digitsOnly, v.ocrEvery);
      for (const bib of sureBibs(truth)) {
        const views = truth.riders.filter((r) => r.sure && r.bib === bib);
        const good = (r: Read) => (digitsOnly ? r.digits === bib && r.digitsConfidence >= 0.8 : r.text === bib && r.confidence >= 0.8);
        const best = views.some((r) => rec.frames[r.file - 1]!.reads.some((read) => onPlate(read.box, r, truth.size) && good(read)));
        const located = views.some((r) => rec.frames[r.file - 1]!.reads.some((read) => onPlate(read.box, r, truth.size)));
        const goodFrames = rec.frames.filter((f) => f.reads.some(good)).length;
        if (best) onBest++;
        if (goodFrames) anywhere++;
        if (goodFrames >= DEFAULT_TRACKER.minReads) enough++;
        if (!automatic.found.has(bib)) {
          const why = goodFrames >= DEFAULT_TRACKER.minReads ? "read often enough, lost in tracking / confirmation"
            : goodFrames ? `read on only ${goodFrames} frame(s), ${DEFAULT_TRACKER.minReads} are needed`
            : located ? "plate located on the best frame, number not read" : "plate not located even on the best frame";
          misses.push([name, v.id, bib, why]);
        }
      }
    }
    attribution.push([name, `${onBest}/${totalSure}`, `${anywhere}/${totalSure}`, `${enough}/${totalSure}`]);
  }
}
report.push("", "## Recognition: best frame against automatic pipeline", "", `${totalSure} riders whose number was verified by eye. "Best frame" is the frame and plate box chosen by hand.`, "",
  table(["engine", "read on the best frame", "read on any frame", "read on 3+ frames"], attribution),
  "", "### Why riders are missed (every frame read, no time limit)", "", table(["engine", "video", "number", "cause"], misses));

// ---- 2. Strategies: unrestricted against real time.
const rows: (string | number)[][] = [];
for (const engine of engines) {
  const recordings = videos.map((v) => load<Recording>(`footage/${v.id}/ocr-${engine}.json`));
  const det = median(recordings.flatMap((r) => r.frames.map((f) => f.detMs)));
  const cases: [string, RunId | "offline", number, boolean][] = [["every frame, no time limit", "offline", 1, true], ["every frame, no time limit, NO start list", "offline", 1, false]];
  for (const slow of [1, 3]) for (const s of ["baseline", ...Object.keys(STRATEGIES)] as (StrategyId | "baseline")[]) cases.push([`${s}, ${slow === 1 ? "this PC" : "3x slower"}`, s, slow, true]);
  for (const [label, strategy, slow, list] of cases) {
    const runs = videos.map((v, i) => ({ v, r: run(recordings[i]!, truths.get(v.id)!, strategy, slow, false, v.ocrEvery, list) }));
    const found = runs.reduce((s, x) => s + x.r.found.size, 0);
    const wrong = runs.flatMap((x) => x.r.wrong);
    const looked = runs.reduce((s, x) => s + x.r.looked.size, 0);
    const total = recordings.reduce((s, r) => s + r.frames.length, 0);
    const delays = runs.flatMap((x) => x.r.delays);
    rows.push([engine, label, `${found}/${totalSure}`, wrong.length, runs.reduce((s, x) => s + x.r.unreviewed.length, 0), runs.reduce((s, x) => s + x.r.repeats, 0), pct(looked, total), strategy === "offline" ? "-" : `${Math.round(median(delays) / 100) / 10} s`, strategy === "offline" ? "-" : `${Math.round(Math.max(...runs.map((x) => x.r.backlogMs)) / 100) / 10} s`]);
    detail.push({ engine, label, detMs: det, videos: runs.map((x) => ({ video: x.v.id, found: [...x.r.found], wrong: x.r.wrong, unreviewed: x.r.unreviewed })) });
  }
}
report.push("", "## Strategies on the same recordings", "",
  `Real time = OCR takes the measured time of this PC (or 3x, a guess for a phone) while frames keep arriving at 10 to 15 per second. Buffer sizes: burst ${TUNING.burstQueue}, rolling ${TUNING.rollingFrames}.`, "",
  table(["engine", "run", "found", "wrong", "to review", "repeats held back", "frames looked at", "decision delay (median)", "OCR still busy after the end (max)"], rows));

// ---- 3. Crossing order and time, without using any number.
const orderRows: (string | number)[][] = [];
const attachRows: (string | number)[][] = [];
const lineAt = (line: NonNullable<Video["line"]>, tMs: number): Line => {
  const k = line.keys, t = tMs / 1000;
  const i = Math.max(1, k.findIndex((x) => x.t >= t) === -1 ? k.length - 1 : k.findIndex((x) => x.t >= t));
  const from = k[i - 1]!, to = k[i]!, f = Math.max(0, Math.min(1, (t - from.t) / (to.t - from.t)));
  const mix = (a: [number, number], b: [number, number]) => ({ x: a[0] + (b[0] - a[0]) * f, y: a[1] + (b[1] - a[1]) * f });
  return { a: mix(from.a, to.a), b: mix(from.b, to.b), behind: { x: line.behind[0], y: line.behind[1] } };
};
for (const v of videos) {
  const truth = truths.get(v.id)!;
  if (!truth.crossings.length || !v.line) continue;
  for (const file of readdirSync(`footage/${v.id}`).filter((f) => f.startsWith("objects-"))) {
    const objects = load<{ model: string; frames: { index: number; tMs: number; ms: number; bikes: (Box & Omit<Detection, "box">)[] }[] }>(`footage/${v.id}/${file}`);
    const tracker = new BoxTracker();
    for (const f of objects.frames) tracker.update(f.tMs, f.bikes.map(({ x, y, w, h, ...rest }) => ({ ...rest, box: { x, y, w, h } })));
    const tMsOf = (frame: number) => objects.frames[frame]!.tMs;
    for (const point of ["centre", "corner", "tyre"] as FrontPoint[]) {
      const line = v.line;
      const options = { ...DEFAULT_CROSSING, point };
      const order = finishOrder(tracker.all.flatMap((t) => findCrossing(t, (tMs) => lineAt(line, tMs), options) ?? []));
      const open = new Set(order);
      const matched = truth.crossings.flatMap((c) => {
        const at = tMsOf(c.frame);
        let best: (typeof order)[number] | null = null, gap = 1000;
        for (const x of open) {
          const seen = tracker.all.find((t) => t.id === x.trackId)!.seen.reduce((a, b) => (Math.abs(b.tMs - at) < Math.abs(a.tMs - at) ? b : a));
          // Same rider: the box holds the marked tyre point, and the time is within a second.
          const inside = c.at[0] >= seen.box.x - 0.03 && c.at[0] <= seen.box.x + seen.box.w + 0.03 && c.at[1] >= seen.box.y && c.at[1] <= seen.box.y + seen.box.h + 0.05;
          if (inside && Math.abs(x.tMs - at) < gap) { gap = Math.abs(x.tMs - at); best = x; }
        }
        if (best) open.delete(best);
        return best ? [{ rider: c.rider, truthMs: at, seen: best }] : [];
      });
      let pairs = 0, right = 0, tied = 0;
      matched.forEach((a, i) => matched.slice(i + 1).forEach((b) => {
        pairs++;
        if (a.seen.tiedWith.includes(b.seen.trackId)) tied++;
        else if (Math.sign(a.seen.tMs - b.seen.tMs) === Math.sign(a.truthMs - b.truthMs)) right++;
      }));
      const errors = matched.map((m) => Math.abs(m.seen.tMs - m.truthMs));
      const verified = matched.filter((m) => truth.riders.find((r) => r.id === m.rider)!.sure);
      const namedBy = engines.map((engine) => {
        const reads: TimedRead[] = [];
        const rec = load<Recording>(`footage/${v.id}/ocr-${engine}.json`);
        const [rx, ry, rw, rh] = rec.roi;
        for (const f of rec.frames) for (const r of f.reads) reads.push({ tMs: f.tMs, read: { ...r, box: { x: rx + r.box.x * rw, y: ry + r.box.y * rh, w: r.box.w * rw, h: r.box.h * rh } } });
        const named = associate(order, tracker.all, reads);
        const got = verified.map((m) => ({ rider: m.rider, truth: truth.riders.find((r) => r.id === m.rider)!.bib, ...named.find((n) => n.trackId === m.seen.trackId)! }));
        for (const g of got) attachRows.push([v.id, objects.model, point, engine, g.truth, g.bib ?? "-", g.reads, g.note ?? "", g.seen]);
        return { engine, named, right: got.filter((g) => g.bib === g.truth).length, wrong: got.filter((g) => g.bib && g.bib !== g.truth).length };
      });
      orderRows.push([v.id, objects.model, point, `${matched.length}/${truth.crossings.length}`, open.size, errors.length ? `${Math.round(median(errors))} / ${Math.round(Math.max(...errors))}` : "-", `${right}/${pairs}`, tied, namedBy.map((n) => `${n.right}${n.wrong ? ` (+${n.wrong} wrong)` : ""}`).join(" / ") + ` of ${verified.length}`]);
      detail.push({ video: v.id, model: objects.model, point, crossings: namedBy[0]!.named.map((n) => ({ t: Math.round(n.tMs) / 1000, u: Math.round(n.uncertaintyMs), bib: n.bib, note: n.note })), matched: matched.map((m) => ({ rider: m.rider, errorMs: Math.round(m.seen.tMs - m.truthMs) })) });
    }
  }
}
report.push("", "## Crossing order and time (numbers not used)", "",
  "Truth: frames judged by eye (front tyre reaching the tape, ±1 to 3 frames). \"Other\" = crossings reported that match no judged one; some happen where the truth cannot be judged.", "",
  table(["video", "detector", "front point", "judged crossings found", "other", "time error ms median / max", "pairs in right order", "pairs called tied", `number attached: ${engines.join(" / ")}`], orderRows));

report.push("", "### Attaching the number to the crossing (front point = corner)", "", table(["video", "detector", "engine", "true number", "attached", "reads used", "why none", "numbers read on that bike"], attachRows.filter((r) => r[2] === "corner").map(([video, model, , ...rest]) => [video!, model!, ...rest])));

mkdirSync("reports/real", { recursive: true });
writeFileSync("reports/real/detail.json", JSON.stringify(detail, null, 1));
writeFileSync("reports/real/results.md", report.join("\n") + "\n");
console.log(report.join("\n"));
