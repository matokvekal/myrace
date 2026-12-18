#!/usr/bin/env node
/**
 * Plays a video through the harness with the debug overlay, as a phone would see it, and saves screenshots plus the
 * session report. Uses the REAL detector, tracker and recogniser. Output stays under reports/overlay (git-ignored).
 *
 *   node tests/overlay-smoke.mjs <video.webm> [--line ax,ay,bx,by] [--flip] [--start-list 1,2,3] [--wait 40]
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "@playwright/test";
import { root, startHarness } from "./harnessServer.mjs";

const arg = (n, d) => { const i = process.argv.indexOf(`--${n}`); return i < 0 ? d : process.argv[i + 1]; };
const video = process.argv[2];
if (!video) throw new Error("give a video file (webm or mp4 your Chromium can play)");
const out = join(root, "reports/overlay");
mkdirSync(out, { recursive: true });
const [ax, ay, bx, by] = arg("line", "0.5,0.08,0.5,0.92").split(",").map(Number);
const harness = await startHarness();
const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 520, height: 1100 } });
  page.on("pageerror", (e) => console.error("PAGE ERROR", e.message));
  page.on("console", (m) => m.type() === "error" && console.error("console:", m.text()));
  await page.addInitScript(([line, flip]) => localStorage.setItem("vision.line", JSON.stringify({ a: { x: line[0], y: line[1] }, b: { x: line[2], y: line[3] }, flip })), [[ax, ay, bx, by], process.argv.includes("--flip")]);
  await page.goto(harness.url);
  await page.selectOption("#models", "v5-mobile-en");
  await page.selectOption("#backend", "wasm");
  if (arg("model-b", "off") !== "off") await page.selectOption("#modelB", arg("model-b"));
  await page.selectOption("#strategy", "rolling");
  await page.fill("#startList", arg("start-list", ""));
  await page.setInputFiles("#file", video);
  const wait = Number(arg("wait", "40")) * 1000;
  let shot = 0;
  const t0 = Date.now();
  while (Date.now() - t0 < wait && (await page.evaluate(() => document.body.dataset.done)) !== "true") {
    await page.waitForTimeout(2500);
    await page.screenshot({ path: join(out, `shot-${String(++shot).padStart(2, "0")}.png`), fullPage: true });
  }
  await page.screenshot({ path: join(out, "final.png"), fullPage: true });
  await page.uncheck("#debug");
  await page.screenshot({ path: join(out, "debug-off.png"), fullPage: true });
  const report = await page.evaluate(() => window.visionReport());
  writeFileSync(join(out, "report.json"), JSON.stringify(report, null, 1));
  // Crossing evidence kept on the phone: one record per detected crossing, with its photograph.
  const evidence = await page.evaluate(() => new Promise((resolve) => {
    const r = indexedDB.open("vision-evidence-v2");
    r.onsuccess = () => { const q = r.result.transaction("crossings").objectStore("crossings").getAll(); q.onsuccess = () => resolve(q.result.map((e) => ({ role: e.cameraRole, track: e.trackId, crossingMs: Math.round(e.crossingMs), estimated: e.estimated, crossingFrame: !!e.crossingFrame, bib: e.bib, models: Object.keys(e.models) }))); };
    r.onerror = () => resolve(null);
  }));
  console.log(JSON.stringify({ evidence }, null, 1));
  console.log(JSON.stringify({ detector: report.detector, registrations: report.registrations.map((r) => ({ bib: r.bib, state: r.state, position: r.position, crossedMs: r.crossedMs && Math.round(r.crossedMs) })), passages: report.passages, status: await page.textContent("#status") }, null, 1));
} finally { await browser.close(); harness.stop(); }
