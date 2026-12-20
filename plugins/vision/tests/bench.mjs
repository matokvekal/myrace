#!/usr/bin/env node
/**
 * Speed and accuracy benchmark, SYNTHETIC: it compares engine variants, it does not measure course accuracy.
 *   node tests/bench.mjs --variants "baseline;det960:side=960" [--runs 3] [--skip stills,stepped,realtime]
 *                        [--channel chrome] [--label name] [--fresh]
 * A variant is "name" or "name:control=value,control=value", where control is an id on the harness page.
 * Sets (made once into reports/bench/, then reused so every variant sees the same pixels):
 *   stills    plates of three sizes, turned and blurred, beside lettering that is not a number.
 *   crossings eight riders, two each visible for 2.5, 1.5, 1.0 and 0.7 s. Real time measures what speed costs.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "@playwright/test";
import { root, startHarness } from "./harnessServer.mjs";

const arg = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`);
  return i < 0 ? fallback : process.argv[i + 1];
};
const variants = arg("variants", "baseline").split(";").map((v) => {
  const [name, settings = ""] = v.split(":");
  return { name, settings: settings.split(",").filter(Boolean).map((s) => s.split("=")) };
});
const runs = Number(arg("runs", "3"));
const skip = arg("skip", "").split(",");
const out = join(root, "reports/bench");
mkdirSync(out, { recursive: true });

const PASSES = [["9", 2.5], ["27", 2.5], ["148", 1.5], ["1305", 1.5], ["61", 1.0], ["502", 1.0], ["73", 0.7], ["2048", 0.7]];
const STILLS = [
  // [digit height, yaw, blur px]
  [60, 0, 0], [40, 0, 0], [24, 0, 0], [60, 45, 0], [40, 45, 0], [24, 45, 0], [60, 0, 2], [40, 0, 1.5], [24, 0, 1], [40, 60, 0], [20, 0, 0], [30, 30, 1],
];
const STILL_BIBS = [["7", "34", "256", "1870"], ["11", "88", "403", "9001"], ["5", "60", "712", "3344"]];

/** Runs in the page: a road, lettering that must never become a number, and plates in perspective. */
const drawing = () => {
  window.road = (g) => {
    g.fillStyle = "#5b6b52";
    g.fillRect(0, 0, 1920, 1080);
    g.fillStyle = "#4a4a4e";
    g.fillRect(0, 300, 1920, 500);
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillStyle = "#fff";
    g.font = "bold 46px Arial";
    ["SHIMANO", "BOSS SOLO", "IZO", "GOBI SIZE"].forEach((t, i) => g.fillText(t, 420 + i * 360, 420));
  };
  window.plate = (g, bib, cx, cy, digit, yawDeg, blur = 0) => {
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
    f.font = `bold ${Math.round(digit * 1.38)}px Arial`;
    f.fillText(bib, w / 2, h * 0.6, w * 0.92);
    const yaw = (yawDeg * Math.PI) / 180, focal = w * 2.2;
    const project = (x) => {
      const u = x - w / 2, s = focal / (focal + u * Math.sin(yaw));
      return { x: cx + u * Math.cos(yaw) * s, s };
    };
    g.filter = blur ? `blur(${blur}px)` : "none";
    for (let x = 0; x < w; x++) {
      const a = project(x), b = project(x + 1);
      g.drawImage(flat, x, 0, 1, h, a.x, cy - (h * a.s) / 2, b.x - a.x + 1, h * a.s);
    }
    g.filter = "none";
  };
};

async function makeSets(browser) {
  const painter = await browser.newPage();
  await painter.setContent('<canvas width="1920" height="1080"></canvas>');
  await painter.evaluate(drawing);
  for (const [i, [digit, yaw, blur]] of STILLS.entries()) {
    const png = await painter.evaluate(([digit, yaw, blur, bibs]) => {
      const c = document.querySelector("canvas"), g = c.getContext("2d");
      window.road(g);
      bibs.forEach((b, k) => window.plate(g, b, 420 + k * 360, 560, digit, k % 2 ? -yaw : yaw, blur));
      return c.toDataURL("image/png").split(",")[1];
    }, [digit, yaw, blur, STILL_BIBS[i % STILL_BIBS.length]]);
    writeFileSync(join(out, `still-${i}.png`), Buffer.from(png, "base64"));
  }
  // Pairs overlap: one rider on the left half, one on the right. 1.5 s of empty road between pairs.
  const schedule = [];
  let at = 1;
  for (let i = 0; i < PASSES.length; i += 2) {
    const [[a, seconds], [b]] = [PASSES[i], PASSES[i + 1]];
    schedule.push({ bib: a, from: at, seconds, x: 620 }, { bib: b, from: at + 0.2, seconds, x: 1300 });
    at += seconds + 1.7;
  }
  const data = await painter.evaluate(async ([schedule, total]) => {
    const c = document.querySelector("canvas"), g = c.getContext("2d");
    const recorder = new MediaRecorder(c.captureStream(30), { mimeType: "video/webm", videoBitsPerSecond: 8_000_000 });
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
        for (const s of schedule) {
          const p = (t - s.from) / s.seconds;
          if (p >= 0 && p <= 1) window.plate(g, s.bib, s.x + 140 * p, 470 + 170 * p, 34 + 26 * p, s.x < 960 ? 25 : -25);
        }
        if (t < total) requestAnimationFrame(tick);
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
  }, [schedule, at]);
  writeFileSync(join(out, "crossings.webm"), Buffer.from(data, "base64"));
  const passages = schedule.map((s) => ({ bib: s.bib, fromSec: s.from, toSec: s.from + s.seconds }));
  writeFileSync(join(out, "crossings.manifest.json"), JSON.stringify({ clip: "crossings.webm (synthetic)", passages }, null, 2));
  await painter.close();
}

const median = (l) => (l.length ? [...l].sort((a, b) => a - b)[Math.floor(l.length / 2)] : 0);
const harness = await startHarness();
const browser = await chromium.launch({ channel: arg("channel"), args: arg("channel") ? ["--enable-unsafe-webgpu"] : [] });
try {
  if (process.argv.includes("--fresh") || !existsSync(join(out, "crossings.webm"))) await makeSets(browser);
  const manifest = JSON.parse(readFileSync(join(out, "crossings.manifest.json"), "utf8"));
  const page = await browser.newPage({ viewport: { width: 1000, height: 900 } });
  const open = async (variant) => {
    await page.goto(harness.url);
    await page.selectOption("#objects", "off"); // rider detector off: these runs measure number reading only
    await page.selectOption("#backend", "wasm");
    for (const [id, value] of variant.settings) {
      const tag = await page.$eval(`#${id}`, (e) => (e.tagName === "SELECT" ? "select" : e.type));
      if (tag === "select") await page.selectOption(`#${id}`, value);
      else if (tag === "checkbox") await page.setChecked(`#${id}`, value === "1");
      else await page.fill(`#${id}`, value);
    }
  };
  const run = async (file) => {
    await page.setInputFiles("#file", file);
    await page.waitForFunction(() => document.body.dataset.done === "true" || /^Error:|stopped after/.test(document.getElementById("status").textContent), null, { timeout: 600_000 });
    const status = await page.textContent("#status");
    if (/^Error:|stopped after/.test(status)) throw new Error(status);
    return page.evaluate(() => window.visionReport());
  };

  const results = variants.map((v) => ({ variant: v.name, settings: Object.fromEntries(v.settings), stills: null, stepped: null, realtime: [] }));
  if (!skip.includes("stills")) {
    for (const [n, variant] of variants.entries()) {
      let correct = 0;
      const wrong = [], ms = [];
      await open(variant);
      for (let i = 0; i < STILLS.length; i++) {
        const report = await run(join(out, `still-${i}.png`));
        const want = STILL_BIBS[i % STILL_BIBS.length];
        const read = (report.reads[0]?.reads ?? []).filter((r) => r.confidence >= 0.8 && /^[1-9]\d{0,3}$/.test(r.text)).map((r) => r.text);
        correct += want.filter((b) => read.includes(b)).length;
        wrong.push(...read.filter((r) => !want.includes(r)));
        ms.push(report.frameMsMedian);
      }
      results[n].stills = { correct, of: STILLS.length * 4, wrong, frameMs: median(ms) };
      console.log(`stills   ${variant.name}: ${correct}/${STILLS.length * 4} read, wrong [${wrong.join(" ")}], frame ${median(ms)} ms`);
    }
  }
  const clip = async (variant, stepped) => {
    await open(variant);
    await page.setInputFiles("#manifest", join(out, "crossings.manifest.json"));
    await page.setChecked("#stepped", stepped);
    const report = await run(join(out, "crossings.webm"));
    // Everything the harness registered counts: a second report of one rider is a wrong result.
    const passages = report.events.filter((e) => e.kind === "passage" && e.registered);
    const open_ = [...passages];
    const found = manifest.passages.filter((p) => {
      const i = open_.findIndex((e) => e.bib === p.bib && e.atSec >= p.fromSec - 1 && e.atSec <= p.toSec + 1);
      return i >= 0 && !!open_.splice(i, 1);
    }).map((p) => p.bib);
    return { found, wrong: open_.map((e) => e.bib), frames: report.frames, fps: report.ocrFps, frameMs: report.frameMsMedian, detMs: report.detMsMedian, recMs: report.recMsMedian, confirmMs: report.confirmMsMedian, discarded: report.dropped, peakBuffered: report.peakBuffered };
  };
  const line = (r) => `${r.found.length}/8 found, wrong [${r.wrong.join(" ")}], ${r.frames} frames, frame ${r.frameMs} ms (det ${r.detMs} rec ${r.recMs}), confirm ${r.confirmMs} ms, discarded ${r.discarded}, buffered max ${r.peakBuffered}`;
  if (!skip.includes("stepped")) {
    for (const [n, variant] of variants.entries()) {
      results[n].stepped = await clip(variant, true);
      console.log(`stepped  ${variant.name}: ${line(results[n].stepped)}`);
    }
  }
  if (!skip.includes("realtime")) {
    // Variants take turns, so a change in the PC's load falls on all of them alike.
    for (let r = 0; r < runs; r++) {
      for (const [n, variant] of variants.entries()) {
        const result = await clip(variant, false);
        results[n].realtime.push(result);
        console.log(`realtime ${variant.name} #${r + 1}: ${line(result)}`);
      }
    }
    for (const r of results) console.log(`TOTAL    ${r.variant}: real-time recall ${r.realtime.reduce((s, x) => s + x.found.length, 0)}/${8 * runs}, wrong ${r.realtime.reduce((s, x) => s + x.wrong.length, 0)}`);
  }
  writeFileSync(join(out, `${arg("label", "bench")}.json`), JSON.stringify({ at: new Date().toISOString(), runs, results }, null, 2));
} catch (e) {
  console.error(e.message);
  process.exitCode = 1;
} finally {
  await browser.close();
  harness.stop();
}
