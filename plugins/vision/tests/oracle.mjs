#!/usr/bin/env node
/**
 * "Given the best frame, can the engine read the number?" Every hand-marked plate in footage/truth/ is cut out of
 * its best frame and run through each model's detector + recognizer, with no tracking and no frame selection.
 * Needs the frames (tests/footage.mjs --frames) and ffmpeg. Crops and the report stay in git-ignored folders.
 *
 *   node tests/oracle.mjs [--side 960]
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "@playwright/test";
import { root, startHarness } from "./harnessServer.mjs";

const i = process.argv.indexOf("--side");
const side = i < 0 ? 960 : Number(process.argv[i + 1]);
const base = join(root, "footage"), out = join(root, "reports/oracle"), crops = join(out, "crops");
mkdirSync(crops, { recursive: true });

const riders = [];
for (const file of readdirSync(join(base, "truth")).filter((f) => f.endsWith(".json")).sort()) {
  const truth = JSON.parse(readFileSync(join(base, "truth", file), "utf8"));
  const [W, H] = truth.size;
  for (const r of truth.riders) {
    // A quarter of the plate as margin: the text detector needs some surroundings.
    const [bx, by, bw, bh] = r.box;
    const x = Math.max(0, Math.round(bx - bw / 4)), y = Math.max(0, Math.round(by - bh / 4));
    const w = Math.min(W - x, Math.round(bw * 1.5)), h = Math.min(H - y, Math.round(bh * 1.5));
    const jpg = join(crops, `${truth.video}-${r.id}.jpg`);
    execFileSync("ffmpeg", ["-nostdin", "-loglevel", "error", "-y", "-i", join(base, truth.video, "ocr", `${String(r.file).padStart(5, "0")}.jpg`), "-vf", `crop=${w}:${h}:${x}:${y}`, "-q:v", "2", jpg]);
    riders.push({ video: truth.video, id: r.id, bib: r.bib, sure: r.sure, plate: `${bw}x${bh}`, data: readFileSync(jpg).toString("base64") });
  }
}

const harness = await startHarness();
const browser = await chromium.launch();
const results = [];
try {
  for (const model of ["v6-tiny", "v5-mobile-en", "digits-crnn"]) {
    const page = await browser.newPage();
    page.on("pageerror", (e) => console.error(e.message));
    await page.goto(`${harness.url}footage.html`);
    await page.waitForFunction(() => document.body.dataset.ready === "true");
    await page.evaluate(([m, s]) => window.openOcr(m, s), [model, side]);
    const frames = [];
    for (const r of riders) frames.push(await page.evaluate((jpeg) => window.readFrame(jpeg), r.data));
    await page.close();
    for (const [name, key, conf] of model === "digits-crnn" ? [[model, "text", "confidence"]] : [[model, "text", "confidence"], [`${model} numeric-only`, "digits", "digitsConfidence"]]) {
      results.push({
        name,
        rows: riders.map((r, k) => {
          // The most confident thing on the plate that looks like a number.
          const best = frames[k].reads.map((x) => ({ text: x[key], confidence: x[conf] })).filter((x) => /^[1-9]\d{0,3}$/.test(x.text)).sort((a, b) => b.confidence - a.confidence)[0];
          return { video: r.video, id: r.id, bib: r.bib, sure: r.sure, plate: r.plate, read: best?.text ?? "", confidence: best ? Math.round(best.confidence * 100) / 100 : 0 };
        }),
      });
    }
    console.log(`done: ${model}`);
  }
} finally {
  await browser.close();
  harness.stop();
}

const sure = riders.filter((r) => r.sure).length;
const table = (head, body) => [head, head.map(() => "---"), ...body].map((r) => `| ${r.join(" | ")} |`).join("\n");
const lines = [
  "# Best frame given by hand: can the engine read it?", "",
  `Detector + recognizer on each marked plate (long side ${side}). ${sure} crops with a certain number; a read counts at confidence >= 0.8.`, "",
  table(["engine", "correct", "correct below 0.8", "WRONG number", "no read"], results.map((e) => {
    const rows = e.rows.filter((r) => r.sure);
    const right = rows.filter((r) => r.read === r.bib && r.confidence >= 0.8).length;
    const low = rows.filter((r) => r.read === r.bib && r.confidence < 0.8).length;
    const wrong = rows.filter((r) => r.read && r.read !== r.bib && r.confidence >= 0.8).length;
    return [e.name, `${right}/${sure}`, low, wrong, sure - right - low - wrong];
  })),
  "", "## Per plate (read @ confidence; uncertain riders are for review, not scored)", "",
  table(["video", "rider", "number", "plate px", ...results.map((e) => e.name)], riders.map((r, k) => [r.video, r.id, r.sure ? r.bib : `${r.bib} (review)`, r.plate, ...results.map((e) => (e.rows[k].read ? `${e.rows[k].read} @ ${e.rows[k].confidence}` : "-"))])),
];
writeFileSync(join(out, "results.md"), lines.join("\n") + "\n");
console.log(lines.join("\n"));
