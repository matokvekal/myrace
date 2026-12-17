/**
 * Start-list context and confidence rules, replayed offline on recorded OCR (no new OCR, nothing trained).
 * Nothing here guesses a number: a rule may only confirm a number that was READ, never replace one.
 *
 *   vite-node bench/context.ts [engine ...]
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { isBibText, type Box, type OcrRead } from "../recognition/engine";
import { DEFAULT_TRACKER, PassageTracker, type TrackerOptions } from "../tracking/passageTracker";

interface Rider { id: string; bib: string; sure: boolean; from: number; to: number; box: number[] }
interface Truth { size: [number, number]; riders: Rider[] }
interface Frame { tMs: number; reads: OcrRead[] }
const load = <T>(p: string): T => JSON.parse(readFileSync(p, "utf8")) as T;
const videos = load<{ id: string }[]>("footage/videos.json").map((v) => v.id);
const engines = process.argv.slice(2).length ? process.argv.slice(2) : ["F-tiles-1536", "v5-mobile-en-1536", "v6-tiny-1536"];
const maybe = (t: Truth, bib: string) => t.riders.some((r) => !r.sure && (r.bib === "?" || bib === r.bib || new RegExp(`^${r.bib.replace(/\?+/g, "\\d+")}$`).test(bib)));
const onPlate = (b: Box, r: Rider, size: [number, number]) => {
  const x = (b.x + b.w / 2) * size[0], y = (b.y + b.h / 2) * size[1];
  const [bx, by, bw, bh] = r.box as [number, number, number, number];
  return x >= bx && x <= bx + bw && y >= by && y <= by + bh;
};

const variants: [string, Partial<TrackerOptions>, boolean][] = [
  ["current (3 reads, list)", {}, true],
  ["no start list", {}, false],
  ["list + 2 sure reads (≥0.90) when nothing else read", { quickConfidence: 0.9 }, true],
  ["list + 2 sure reads (≥0.95)", { quickConfidence: 0.95 }, true],
  ["2 reads", { minReads: 2 }, true],
  ["2 reads, list, confidence ≥0.9", { minReads: 2, minConfidence: 0.9 }, true],
];
const out: string[] = ["# Start-list context and confidence rules (offline replay)", "", "found = verified numbers registered (strict = inside the hand-marked window ±1 s; any time = the number was registered for its listed rider whenever the rider was on screen: these clips are start grids, riders stay 10-20 s). Wrong = a registered number that no verified rider wore and that is not an uncertain plate. Duplicates = the same verified number registered twice (not flagged repeat).", ""];
for (const engine of engines) {
  const rows: (string | number)[][] = [];
  for (const [name, opt, useList] of variants) {
    let strict = 0, any = 0, wrong = 0, dup = 0, unrev = 0, total = 0;
    for (const v of videos) {
      const t = load<Truth>(`footage/truth/${v}.json`);
      let rec: { frames: Frame[] };
      try { rec = load(`footage/${v}/ocr-${engine}.json`); } catch { continue; }
      const bibs = [...new Set(t.riders.filter((r) => r.sure).map((r) => r.bib))];
      total += bibs.length;
      const win = new Map(bibs.map((b) => { const m = t.riders.filter((r) => r.bib === b); return [b, [Math.min(...m.map((r) => r.from)) - 1, Math.max(...m.map((r) => r.to)) + 1]] as const; }));
      const tr = new PassageTracker({ ...DEFAULT_TRACKER, ...opt, startList: useList ? new Set(bibs) : undefined }, "x");
      const ev = [] as ReturnType<PassageTracker["update"]>;
      for (const f of rec.frames) ev.push(...tr.update(f.reads, f.tMs));
      ev.push(...tr.flush(rec.frames.at(-1)!.tMs));
      const gotStrict = new Set<string>(), gotAny = new Set<string>(), seen = new Set<string>();
      for (const e of ev) {
        if (e.kind !== "passage" || e.repeat) continue;
        if (bibs.includes(e.bib)) {
          if (seen.has(e.bib)) dup++;
          seen.add(e.bib); gotAny.add(e.bib);
          const w = win.get(e.bib)!;
          if (e.lineMs / 1000 >= w[0] && e.lineMs / 1000 <= w[1]) gotStrict.add(e.bib);
        } else if (maybe(t, e.bib)) unrev++;
        else wrong++;
      }
      strict += gotStrict.size; any += gotAny.size;
    }
    rows.push([name, `${strict}/${total}`, `${any}/${total}`, wrong, dup, unrev]);
  }
  out.push(`## ${engine}`, "", "| rule | found (strict) | found (any time) | wrong | duplicates | to review |", "| --- | --- | --- | --- | --- | --- |", ...rows.map((r) => `| ${r.join(" | ")} |`), "");
}

// Not computed: a read's owner cannot be judged from the truth, which holds ONE hand-drawn plate box per rider (best frame).
mkdirSync("reports/riders", { recursive: true });
writeFileSync("reports/riders/context.md", out.join("\n") + "\n");
console.log(out.join("\n"));
