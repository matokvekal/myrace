#!/usr/bin/env node
/**
 * Strategy F, step 1: does better plate localisation / preprocessing beat replacing the recogniser?
 * Every variant gets the hand-chosen best frame of every marked plate (the whole OCR band, no crop) and must find
 * the plate itself. Scored per verified plate: right (read the number, confidence >= 0.8, centre on the plate),
 * wrong (a different number there), none. "Stray" = confident numbers away from every marked plate.
 *
 *   node tests/strategyF.mjs [--set quick|full]
 * Output: reports/strategyF/results.md (git-ignored).
 */
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "@playwright/test";
import { root, startHarness } from "./harnessServer.mjs";

const base = join(root, "footage"), out = join(root, "reports/strategyF");
mkdirSync(out, { recursive: true });
const truths = readdirSync(join(base, "truth")).filter((f) => f.endsWith(".json")).sort().map((f) => JSON.parse(readFileSync(join(base, "truth", f), "utf8")));
const LOOSE = { thresh: 0.15, boxThresh: 0.3, unclipRatio: 1.6 };
const none = { tiles: 1, angles: [], contrast: 1, secondBelow: 0 };
// name, recogniser, detector side, detector thresholds, alternative recogniser, options
const variants = [
  ["A  v5 baseline", "v5-mobile-en", 1536, null, null, none],
  ["A' v6 tiny (replace OCR)", "v6-tiny", 1536, null, null, none],
  ["A'' numeric model (replace OCR)", "digits-crnn", 1536, null, null, none],
  ["F1 v5 + looser detector", "v5-mobile-en", 1536, LOOSE, null, none],
  ["F2 v5 + contrast 1.5", "v5-mobile-en", 1536, null, null, { ...none, contrast: 1.5 }],
  ["F3 v5 + 2 tiles", "v5-mobile-en", 1536, null, null, { ...none, tiles: 2 }],
  ["F4 v5 + tilt views +-20", "v5-mobile-en", 1536, null, null, { ...none, angles: [-20, 20] }],
  ["F5 v5 + tilt views +-12, +-25", "v5-mobile-en", 1536, null, null, { ...none, angles: [-25, -12, 12, 25] }],
  ["F6 v5 + loose + tiles + tilt +-20", "v5-mobile-en", 1536, LOOSE, null, { ...none, tiles: 2, angles: [-20, 20] }],
  ["F7 F6 + contrast 1.5", "v5-mobile-en", 1536, LOOSE, null, { ...none, tiles: 2, angles: [-20, 20], contrast: 1.5 }],
  ["F8 F6 + numeric model for uncertain", "v5-mobile-en", 1536, LOOSE, "digits-crnn", { ...none, tiles: 2, angles: [-20, 20], secondBelow: 0.8 }],
  ["F9 F6 + v6 tiny for uncertain", "v5-mobile-en", 1536, LOOSE, "v6-tiny", { ...none, tiles: 2, angles: [-20, 20], secondBelow: 0.8 }],
];
const quick = process.argv.includes("--quick");
// --hires: the fair control for tiles. Two tiles run the detector on twice the pixels, so a SINGLE pass at about twice the side
// (3072) has the same detector pixels. Same recogniser, thresholds and frames. Writes hires.md, never results.md.
const hires = process.argv.includes("--hires");
const hiresSet = [
  ["A  single pass 1536", "v5-mobile-en", 1536, null, null, none],
  ["H1 single pass 2048", "v5-mobile-en", 2048, null, null, none],
  ["H2 single pass 2560", "v5-mobile-en", 2560, null, null, none],
  ["H3 single pass 3072", "v5-mobile-en", 3072, null, null, none],
  ["F3 two tiles at 1536", "v5-mobile-en", 1536, null, null, { ...none, tiles: 2 }],
  ["F3b two tiles at 2048", "v5-mobile-en", 2048, null, null, { ...none, tiles: 2 }],
];
const use = hires ? hiresSet : quick ? variants.filter((v) => /^(A  |F1|F4|F6)/.test(v[0])) : variants;

// One (video, file) pair per marked frame.
const frames = new Map();
for (const t of truths) for (const r of t.riders) {
  const key = `${t.video}/${r.file}`;
  if (!frames.has(key)) frames.set(key, { video: t.video, file: r.file, size: t.size, riders: [] });
  frames.get(key).riders.push(r);
}
const jpeg = (f) => readFileSync(join(base, f.video, "ocr", `${String(f.file).padStart(5, "0")}.jpg`)).toString("base64");
const onPlate = (read, rider, size) => {
  const x = (read.box.x + read.box.w / 2) * size[0], y = (read.box.y + read.box.h / 2) * size[1];
  const [bx, by, bw, bh] = rider.box;
  return x >= bx - bw * 0.15 && x <= bx + bw * 1.15 && y >= by - bh * 0.15 && y <= by + bh * 1.15;
};

const harness = await startHarness();
const browser = await chromium.launch();
const rows = [];
try {
  for (const [name, model, side, db, alt, options] of use) {
    const page = await browser.newPage();
    page.on("pageerror", (e) => console.error(e.message));
    await page.goto(`${harness.url}footage.html`);
    await page.waitForFunction(() => document.body.dataset.ready === "true");
    await page.evaluate(([m, s, d, a]) => window.openOcrF(m, s, d, a), [model, side, db, alt]);
    let strict = 0, right = 0, wrong = 0, none_ = 0, stray = 0, ms = 0, rescued = 0, passes = 0, sure = 0;
    const perPlate = [];
    for (const f of frames.values()) {
      const res = await page.evaluate(([j, o]) => window.readFrameF(j, o), [jpeg(f), options]);
      ms += res.detMs + res.recMs; rescued += res.rescued; passes += res.passes;
      const numbers = res.reads.filter((r) => /^[1-9]\d{0,3}$/.test(r.text) && r.confidence >= 0.8);
      for (const r of f.riders) {
        const here = numbers.filter((n) => onPlate(n, r, f.size));
        const hit = here.some((n) => n.text === r.bib), bad = here.some((n) => n.text !== r.bib);
        if (r.sure) { sure++; if (hit && !bad) strict++; if (hit) right++; else if (bad) wrong++; else none_++; }
        perPlate.push(`${f.video}:${r.id}:${r.sure ? (hit ? "ok" : bad ? "WRONG" : "-") : "review"}`);
      }
      stray += numbers.filter((n) => !f.riders.some((r) => onPlate(n, r, f.size))).length;
    }
    await page.close();
    const n = frames.size;
    rows.push({ name, strict, right, wrong, none: none_, sure, stray, msPerFrame: Math.round(ms / n), passes: Math.round((passes / n) * 10) / 10, rescued, perPlate });
    console.log(`${name}: right ${right}/${sure}, wrong ${wrong}, stray ${stray}, ${Math.round(ms / n)} ms/frame`);
  }
} finally { await browser.close(); harness.stop(); }

const table = (head, body) => [head, head.map(() => "---"), ...body].map((r) => `| ${r.join(" | ")} |`).join("\n");
writeFileSync(join(out, hires ? "hires.md" : "results.md"), [
  "# Strategy F: localisation and preprocessing against replacing the recogniser", "",
  `${frames.size} hand-chosen frames (whole OCR band, no crop), ${rows[0].sure} verified plates. Counts, not percentages. Timing: this PC, WASM.`, "",
  table(["variant", "right (a wrong read on the plate may also exist)", "right and no wrong read there", "wrong number", "no read", "stray confident numbers", "ms per frame", "detector passes", "rescued by 2nd recogniser"],
    rows.map((r) => [r.name, `${r.right}/${r.sure}`, `${r.strict}/${r.sure}`, r.wrong, r.none, r.stray, r.msPerFrame, r.passes, r.rescued])), "",
  "## Per plate", "", table(["variant", ...rows[0].perPlate.map((p) => p.split(":").slice(0, 2).join(":"))], rows.map((r) => [r.name, ...r.perPlate.map((p) => p.split(":")[2])])),
].join("\n") + "\n");
