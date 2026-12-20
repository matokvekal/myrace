#!/usr/bin/env node
/** Reads the plain and perspective-rectified plate crops of tests/perspective.py with the same engine. Private output. */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "@playwright/test";
import { root, startHarness } from "./harnessServer.mjs";

const out = join(root, "reports/perspective");
const quads = JSON.parse(readFileSync(join(out, "quads.json"), "utf8"));
const harness = await startHarness();
const browser = await chromium.launch();
const rows = [];
try {
  for (const model of ["v5-mobile-en", "v6-tiny"]) {
    const page = await browser.newPage();
    page.on("pageerror", (e) => console.error(e.message));
    await page.goto(`${harness.url}footage.html`);
    await page.waitForFunction(() => document.body.dataset.ready === "true");
    await page.evaluate(([m, s]) => window.openOcr(m, s), [model, 960]);
    for (const q of quads) {
      const name = String(q.n).padStart(3, "0") + ".jpg";
      for (const kind of ["plain", "rect"]) {
        const file = join(out, kind, name);
        if (!existsSync(file)) { rows.push({ model, n: q.n, kind, read: "", confidence: 0, bib: q.bib, skipped: true }); continue; }
        const f = await page.evaluate((j) => window.readFrame(j), readFileSync(file).toString("base64"));
        const best = f.reads.map((x) => ({ text: x.text, confidence: x.confidence })).filter((x) => /^[1-9]\d{0,3}$/.test(x.text)).sort((a, b) => b.confidence - a.confidence)[0];
        rows.push({ model, n: q.n, kind, bib: q.bib, read: best?.text ?? "", confidence: best ? Math.round(best.confidence * 100) / 100 : 0 });
      }
    }
    await page.close();
  }
} finally { await browser.close(); harness.stop(); }
writeFileSync(join(out, "ocr.json"), JSON.stringify(rows, null, 1));
const sc = (model, pick) => {
  let right = 0, wrong = 0, none = 0;
  for (const q of quads) { const r = pick(model, q.n); if (!r || !r.read || r.confidence < 0.8) none++; else r.read === r.bib ? right++ : wrong++; }
  return `${right} right / ${wrong} wrong / ${none} none`;
};
const get = (kind) => (m, n) => rows.find((r) => r.model === m && r.n === n && r.kind === kind && !r.skipped);
const rectOrPlain = (m, n) => get("rect")(m, n) ?? get("plain")(m, n);
const withQuad = quads.filter((q) => q.quad).map((q) => q.n);
const sub = (model, pick) => { let right = 0, wrong = 0; for (const n of withQuad) { const r = pick(model, n); if (r?.read && r.confidence >= 0.8) r.read === r.bib ? right++ : wrong++; } return `${right} right / ${wrong} wrong of ${withQuad.length}`; };
const lines = ["# Perspective correction (upper bound: hand box locates the plate, corners found automatically)", "", `${quads.filter((q) => q.quad).length}/${quads.length} plates got a usable quadrilateral.`, "",
  "| engine | plain crop (21) | rectified where a quad exists, else plain (21) | plain, only the plates with a quad | rectified, same plates |", "| --- | --- | --- | --- | --- |",
  ...["v5-mobile-en", "v6-tiny"].map((m) => `| ${m} | ${sc(m, get("plain"))} | ${sc(m, rectOrPlain)} | ${sub(m, get("plain"))} | ${sub(m, get("rect"))} |`)];
writeFileSync(join(out, "results.md"), lines.join("\n") + "\n");
console.log(lines.join("\n"));
