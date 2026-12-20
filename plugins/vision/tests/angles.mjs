#!/usr/bin/env node
/**
 * Angled plates, SYNTHETIC: flat plates drawn with perspective. No blur, glare, shadow, bending or riders,
 * so the results are an upper bound, not course accuracy.
 *   1. Stills: yaw 0..70 degrees at three digit heights.
 *   2. Moving clips front-left, front-right, rear-left, rear-right (kept in reports/angles/ with their
 *      expected manifests, so they can also be played on a monitor in front of the phone).
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "@playwright/test";
import { root, startHarness } from "./harnessServer.mjs";

const out = join(root, "reports/angles");
mkdirSync(out, { recursive: true });
const models = process.argv.includes("--v5") ? "v5-mobile-en" : "v6-tiny";

/** Runs in the page. `digit` is the digit height in pixels of a 1920x1080 frame seen head-on. */
const drawing = () => {
  window.plate = (g, bib, cx, cy, digit, yawDeg) => {
    const h = Math.round(digit * 2), w = Math.round(digit * 3.3);
    const flat = new OffscreenCanvas(w, h);
    const f = flat.getContext("2d");
    f.fillStyle = "#fff";
    f.fillRect(0, 0, w, h);
    f.fillStyle = "#c1121f";
    f.fillRect(0, 0, w, h * 0.16);
    f.fillStyle = "#000";
    f.textAlign = "center";
    f.textBaseline = "middle";
    f.font = `bold ${Math.round(digit * 1.38)}px Arial`; // cap height is about 0.72 of the font size
    f.fillText(bib, w / 2, h * 0.6, w * 0.92);
    const yaw = (yawDeg * Math.PI) / 180, focal = w * 2.2;
    const project = (x) => {
      const u = x - w / 2, s = focal / (focal + u * Math.sin(yaw));
      return { x: cx + u * Math.cos(yaw) * s, s };
    };
    for (let x = 0; x < w; x++) {
      const a = project(x), b = project(x + 1);
      g.drawImage(flat, x, 0, 1, h, a.x, cy - (h * a.s) / 2, b.x - a.x + 1, h * a.s);
    }
  };
  window.road = (g) => {
    g.fillStyle = "#5b6b52";
    g.fillRect(0, 0, 1920, 1080);
    g.fillStyle = "#4a4a4e";
    g.fillRect(0, 300, 1920, 500);
  };
};

const BIBS = ["9", "27", "148", "1305"];
const harness = await startHarness();
const browser = await chromium.launch();
try {
  const painter = await browser.newPage();
  await painter.setContent('<canvas width="1920" height="1080"></canvas>');
  await painter.evaluate(drawing);
  const page = await browser.newPage({ viewport: { width: 1000, height: 900 } });
  const open = async () => {
    await page.goto(harness.url);
    await page.selectOption("#models", models);
    await page.selectOption("#backend", "wasm");
  };
  const run = async (file) => {
    await page.setInputFiles("#file", file);
    await page.waitForFunction(() => document.body.dataset.done === "true" || /^Error:/.test(document.getElementById("status").textContent), null, { timeout: 600_000 });
    const status = await page.textContent("#status");
    if (status.startsWith("Error:")) throw new Error(status);
    return page.evaluate(() => window.visionReport());
  };
  const results = { models, stills: [], clips: [] };

  console.log(`Stills (${models}): plates read correctly out of 4 / wrong numbers`);
  for (const digit of [90, 40, 24]) {
    const cells = [];
    for (const yaw of [0, 30, 45, 60, 70]) {
      const png = await painter.evaluate(([digit, yaw, bibs]) => {
        const c = document.querySelector("canvas"), g = c.getContext("2d");
        window.road(g);
        bibs.forEach((b, i) => window.plate(g, b, 420 + i * 360, 540, digit, i % 2 ? -yaw : yaw));
        return c.toDataURL("image/png").split(",")[1];
      }, [digit, yaw, BIBS]);
      const file = join(out, "still.png");
      writeFileSync(file, Buffer.from(png, "base64"));
      await open();
      const read = ((await run(file)).reads[0]?.reads ?? []).filter((r) => r.confidence >= 0.8 && /^[1-9]\d{0,3}$/.test(r.text)).map((r) => r.text);
      const correct = BIBS.filter((b) => read.includes(b)).length;
      const wrong = read.filter((r) => !BIBS.includes(r));
      results.stills.push({ digit, yaw, correct, wrong });
      cells.push(`${yaw}deg ${correct}/4${wrong.length ? ` wrong ${wrong.join(",")}` : ""}`);
    }
    console.log(`  digits ${digit} px: ${cells.join(" | ")}`);
  }

  console.log(`Moving clips (${models}), yaw 45 degrees, digits 40-80 px, two plates at a time`);
  const views = { "front-left": [45, 1, -1], "front-right": [-45, 1, 1], "rear-left": [-45, -1, -1], "rear-right": [45, -1, 1] };
  for (const [name, [yaw, direction, side]] of Object.entries(views)) {
    const clip = join(out, `${name}.webm`);
    const data = await painter.evaluate(async ([yaw, direction, side, bibs]) => {
      const c = document.querySelector("canvas"), g = c.getContext("2d");
      const recorder = new MediaRecorder(c.captureStream(30), { mimeType: "video/webm", videoBitsPerSecond: 6_000_000 });
      const chunks = [];
      recorder.ondataavailable = (e) => chunks.push(e.data);
      const stopped = new Promise((r) => (recorder.onstop = r));
      window.road(g);
      recorder.start();
      const start = performance.now();
      await new Promise((resolve) => {
        const tick = () => {
          const t = (performance.now() - start) / 1000;
          window.road(g);
          [[bibs[0], bibs[1], 0.5], [bibs[2], bibs[3], 4]].forEach(([a, b, from]) => {
            const p = (t - from) / 2.5;
            if (p < 0 || p > 1) return;
            const q = direction > 0 ? p : 1 - p; // approaching: grows and moves down; receding: the reverse
            [a, b].forEach((bib, i) => window.plate(g, bib, 660 + i * 600 + side * 120 * p, 430 + 220 * q, 40 + 40 * q, yaw));
          });
          if (t < 7.5) requestAnimationFrame(tick);
          else resolve();
        };
        tick();
      });
      recorder.stop();
      await stopped;
      const bytes = new Uint8Array(await new Blob(chunks).arrayBuffer());
      let s = "";
      for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
      return btoa(s);
    }, [yaw, direction, side, BIBS]);
    writeFileSync(clip, Buffer.from(data, "base64"));
    const manifest = { clip: `${name}.webm (synthetic)`, passages: BIBS.map((bib, i) => ({ bib, fromSec: i < 2 ? 0.5 : 4, toSec: i < 2 ? 3 : 6.5 })) };
    writeFileSync(join(out, `${name}.manifest.json`), JSON.stringify(manifest, null, 2));
    await open();
    await page.setInputFiles("#manifest", join(out, `${name}.manifest.json`));
    await page.setChecked("#stepped", true);
    const report = await run(clip);
    const compare = await page.textContent("#compare");
    results.clips.push({ name, compare, passages: report.passages, repeats: report.suppressedRepeats, unconfirmed: report.unconfirmed, confirmMsMedian: report.confirmMsMedian, frameMsMedian: report.frameMsMedian });
    console.log(`  ${name}: ${compare.replace(/\n/g, " | ")} | repeats held back ${report.suppressedRepeats} | unconfirmed ${report.unconfirmed} | confirm ${report.confirmMsMedian} ms`);
  }
  writeFileSync(join(out, `results-${models}.json`), JSON.stringify(results, null, 2));
} catch (e) {
  console.error(e.message);
  process.exitCode = 1;
} finally {
  await browser.close();
  harness.stop();
}
