/**
 * Per-rider failure analysis, offline, on the recorded OCR output (no new OCR). Private: the report names real numbers,
 * so it is written under reports/ (git-ignored). The sanitized table uses rider labels only.
 *
 *   vite-node bench/riders.ts [engine ...]      default: F-tiles-1536 v5-mobile-en-1536
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { isBibText, type Box, type OcrRead } from "../recognition/engine";
import { DEFAULT_TRACKER, PassageTracker, type TrackerEvent } from "../tracking/passageTracker";

interface Rider { id: string; bib: string; sure: boolean; from: number; to: number; file: number; box: number[] }
interface Truth { video: string; size: [number, number]; riders: Rider[] }
interface Frame { index: number; tMs: number; reads: OcrRead[] }
interface Recording { frames: Frame[] }
const load = <T>(p: string): T => JSON.parse(readFileSync(p, "utf8")) as T;
const videos = load<{ id: string }[]>("footage/videos.json").map((v) => v.id);
const engines = process.argv.slice(2).length ? process.argv.slice(2) : ["F-tiles-1536", "v5-mobile-en-1536"];
const onPlate = (b: Box, r: Rider, size: [number, number]) => {
  const x = (b.x + b.w / 2) * size[0], y = (b.y + b.h / 2) * size[1];
  const [bx, by, bw, bh] = r.box as [number, number, number, number];
  return x >= bx && x <= bx + bw && y >= by && y <= by + bh;
};
const edit1 = (a: string, b: string) => a.length === b.length && [...a].filter((c, i) => c !== b[i]).length === 1;
const label = new Map<string, string>();
const lab = (v: string, id: string) => { const k = `${v}/${id}`; if (!label.has(k)) label.set(k, `${v.replace("clip-", "")}${[...label.keys()].filter((x) => x.startsWith(`${v}/`)).length + 1}`); return label.get(k)!; };

const priv: string[] = ["# Per-rider failure analysis (PRIVATE: real numbers)", ""];
const pub: string[] = [];
const calib = new Map<string, { right: number; wrong: number }[]>();
const suggest: Record<string, { unique: number; uniqueRight: number; ambiguous: number; none: number }> = {};

for (const engine of engines) {
  priv.push(`## ${engine}`, "", "| rider | number | frames with right number (≥0.8) | in window | misreads on the plate | events | verdict |", "| --- | --- | --- | --- | --- | --- | --- |");
  pub.push(`### ${engine}`, "", "| rider | right-number frames | in its window | plate read as something else | tracker outcome | primary cause |", "| --- | --- | --- | --- | --- | --- |");
  const bins = Array.from({ length: 5 }, () => ({ right: 0, wrong: 0 }));
  const sg = (suggest[engine] = { unique: 0, uniqueRight: 0, ambiguous: 0, none: 0 });
  let registered = 0, total = 0;
  const wrongRows: string[] = [];
  for (const v of videos) {
    const truth = load<Truth>(`footage/truth/${v}.json`);
    const rec = load<Recording>(`footage/${v}/ocr-${engine}.json`);
    const bibs = [...new Set(truth.riders.filter((r) => r.sure).map((r) => r.bib))];
    const win = new Map(bibs.map((b) => { const m = truth.riders.filter((r) => r.bib === b); return [b, [Math.min(...m.map((r) => r.from)) - 1, Math.max(...m.map((r) => r.to)) + 1]] as const; }));
    const inWin = (b: string, s: number) => { const w = win.get(b); return !!w && s >= w[0] && s <= w[1]; };
    const tracker = new PassageTracker({ ...DEFAULT_TRACKER, startList: new Set(bibs) }, "x");
    const events: (TrackerEvent & { at: number })[] = [];
    for (const f of rec.frames) for (const e of tracker.update(f.reads, f.tMs)) events.push({ ...e, at: f.tMs });
    for (const e of tracker.flush(rec.frames.at(-1)!.tMs)) events.push({ ...e, at: rec.frames.at(-1)!.tMs });
    // confidence calibration and list-suggestions over every confident-looking read that sits on a verified plate
    for (const r of truth.riders.filter((x) => x.sure)) {
      for (const f of rec.frames) {
        const s = f.tMs / 1000;
        if (s < r.from - 0.2 || s > r.to + 0.2) continue;
        for (const rd of f.reads) {
          if (!isBibText(rd.text) || !onPlate(rd.box, r, truth.size)) continue;
          const right = rd.text === r.bib;
          const b = Math.min(4, Math.floor(Math.max(0, rd.confidence - 0.6) / 0.1));
          if (rd.confidence >= 0.6) bins[b]![right ? "right" : "wrong"]++;
          if (!right && rd.confidence >= 0.8) {
            const near = bibs.filter((x) => x === rd.text || edit1(x, rd.text));
            if (near.length === 1) { sg.unique++; if (near[0] === r.bib) sg.uniqueRight++; } else if (near.length > 1) sg.ambiguous++; else sg.none++;
          }
        }
      }
    }
    for (const bib of bibs) {
      for (const r of truth.riders.filter((x) => x.sure && x.bib === bib)) {
        total++;
        const good = rec.frames.filter((f) => f.reads.some((rd) => rd.text === bib && rd.confidence >= 0.8));
        const goodIn = good.filter((f) => inWin(bib, f.tMs / 1000));
        const mis = new Map<string, number>();
        for (const f of rec.frames) if (inWin(bib, f.tMs / 1000)) for (const rd of f.reads) if (onPlate(rd.box, r, truth.size) && rd.text !== bib && isBibText(rd.text)) mis.set(rd.text, (mis.get(rd.text) ?? 0) + 1);
        const mine = events.filter((e) => e.kind === "passage" && e.bib === bib) as (Extract<TrackerEvent, { kind: "passage" }> & { at: number })[];
        const okEv = mine.filter((e) => !e.repeat && inWin(bib, e.lineMs / 1000));
        const lateEv = mine.filter((e) => !okEv.includes(e));
        const unconf = events.filter((e) => e.kind === "unconfirmed" && e.candidates.some((c) => c.text === bib)) as (Extract<TrackerEvent, { kind: "unconfirmed" }> & { at: number })[];
        let outcome: string, cause: string;
        if (okEv.length) { outcome = "registered"; cause = "-"; registered++; }
        else if (!good.length) { outcome = "no event"; cause = mis.size ? "recognition: plate located but read as another number" : "plate detection: nothing read on the plate"; }
        else if (goodIn.length < DEFAULT_TRACKER.minReads && !lateEv.length && !unconf.length) { outcome = "no event"; cause = `frame selection / reads: right number on only ${goodIn.length} frame(s) in the window (3 needed)`; }
        else if (lateEv.length) { outcome = `registered outside window or as repeat (${lateEv.map((e) => (e.repeat ? "repeat" : "off-window")).join(",")})`; cause = "tracking: right number confirmed on another plate or time"; }
        else if (unconf.length) { outcome = `unconfirmed: ${unconf.map((e) => e.reason).join(",")}`; cause = "tracking: reads split or outvoted on the track"; }
        else { outcome = "no event"; cause = "tracking: reads never formed a track that confirmed"; }
        const misTxt = [...mis].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([t, n]) => `${t}×${n}`).join(" ") || "-";
        const L = lab(v, r.id);
        priv.push(`| ${L} | ${bib} | ${good.length} | ${goodIn.length} | ${misTxt} | ${outcome} | ${cause} |`);
        pub.push(`| ${L} | ${good.length} | ${goodIn.length} | ${mis.size ? `yes (${[...mis.values()].reduce((a, b) => a + b, 0)} reads)` : "no"} | ${outcome} | ${cause} |`);
      }
    }
    // every registration that is not a right one
    for (const e of events) {
      if (e.kind !== "passage") continue;
      const sureHere = bibs.includes(e.bib);
      const rightOne = sureHere && !e.repeat && inWin(e.bib, e.lineMs / 1000);
      if (rightOne) continue;
      const who = truth.riders.filter((r) => r.sure && inWin2(r, e.lineMs / 1000));
      const near = bibs.filter((x) => edit1(x, e.bib) || x.includes(e.bib) || e.bib.includes(x));
      wrongRows.push(`| ${v.replace("clip-", "")} | ${e.bib} | ${(e.lineMs / 1000).toFixed(1)} s | ${e.repeat ? "repeat flag" : "-"} | ${sureHere ? "listed bib, wrong time (rider on screen then: " + (who.map((r) => r.bib).join(",") || "none") + ")" : "not a verified bib"} | ${near.join(",") || "-"} | ${e.reads} |`);
    }
  }
  priv.push("", `Registered right: ${registered}/${total}.`, "", "Registrations that are not a right one (what the pipeline reports as wrong):", "", "| video | number | time | flag | kind | near listed bib | reads |", "| --- | --- | --- | --- | --- | --- | --- |", ...wrongRows, "");
  calib.set(engine, bins);
  pub.push("");
}
function inWin2(r: Rider, s: number) { return s >= r.from - 1 && s <= r.to + 1; }

const cal = ["## Confidence against being right (reads on verified plates, in window)", "", "| engine | " + ["0.6-0.7", "0.7-0.8", "0.8-0.9", "0.9-1.0"].join(" | ") + " |", "| --- | --- | --- | --- | --- |"];
for (const [e, b] of calib) cal.push(`| ${e} | ${b.slice(0, 4).map((x) => `${x.right} right / ${x.wrong} wrong`).join(" | ")} |`);
const sug = ["", "## Start-list suggestion for reads that are wrong (conf ≥ 0.8)", "", "A wrong read that is exactly one character from exactly one listed bib. `right` = that bib is the rider's real one.", "", "| engine | one listed bib 1 char away | of which it was the right rider | ≥2 listed bibs near | no listed bib near |", "| --- | --- | --- | --- | --- |"];
for (const [e, s] of Object.entries(suggest)) sug.push(`| ${e} | ${s.unique} | ${s.uniqueRight} | ${s.ambiguous} | ${s.none} |`);
mkdirSync("reports/riders", { recursive: true });
writeFileSync("reports/riders/analysis-private.md", [...priv, ...cal, ...sug].join("\n") + "\n");
writeFileSync("reports/riders/analysis-public.md", [...pub, ...cal, ...sug].join("\n") + "\n");
console.log([...pub, ...cal, ...sug].join("\n"));
