#!/usr/bin/env node
/**
 * Real race footage, step 1: frames out of the videos (originals are only read), then the models over them.
 * Everything lands under footage/ (git-ignored). Step 2 is bench/real.ts.
 *
 *   node tests/footage.mjs --frames                       # extract frames for every video in footage/videos.json
 *   node tests/footage.mjs --ocr v6-tiny:1536 [--only id]  # text boxes and reads
 *   node tests/footage.mjs --objects yolox-tiny            # riders and bicycles, every frame
 *
 * footage/videos.json: [{ "id", "file", "roi": [x, y, w, h] (0..1), "ocrEvery": 3,
 *   "line": { "a": [x, y], "b": [x, y], "behind": [x, y] } (0..1 of the frame, or null) }]
 */
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { chromium } from "@playwright/test";
import { root, startHarness } from "./harnessServer.mjs";

const arg = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`);
  return i < 0 ? fallback : process.argv[i + 1];
};
const base = join(root, "footage");
const only = arg("only", "").split(",").filter(Boolean);
const videos = JSON.parse(readFileSync(join(base, "videos.json"), "utf8")).filter((v) => !only.length || only.includes(v.id));
const jpgs = (dir) => readdirSync(dir).filter((f) => f.endsWith(".jpg")).sort();

if (process.argv.includes("--frames")) {
  for (const v of videos) {
    const source = resolve(base, v.file), dir = join(base, v.id);
    rmSync(dir, { recursive: true, force: true });
    mkdirSync(join(dir, "all"), { recursive: true });
    mkdirSync(join(dir, "ocr"), { recursive: true });
    // Presentation times of every frame, exactly as recorded.
    const times = execFileSync("ffprobe", ["-v", "error", "-select_streams", "v:0", "-show_entries", "frame=best_effort_timestamp_time", "-of", "csv=p=0", source], { encoding: "utf8", maxBuffer: 1 << 26 })
      .split(/\r?\n/).map((l) => parseFloat(l)).filter(Number.isFinite);
    const [x, y, w, h] = v.roi;
    execFileSync("ffmpeg", ["-nostdin", "-loglevel", "error", "-threads", "2", "-i", source,
      "-vf", "scale=w='if(gt(iw,ih),1280,-2)':h='if(gt(iw,ih),-2,1280)'", "-fps_mode", "passthrough", "-q:v", "3", join(dir, "all/%05d.jpg")]);
    execFileSync("ffmpeg", ["-nostdin", "-loglevel", "error", "-threads", "2", "-i", source,
      "-vf", `select='not(mod(n\\,${v.ocrEvery}))',crop=iw*${w}:ih*${h}:iw*${x}:ih*${y}`, "-fps_mode", "passthrough", "-q:v", "2", join(dir, "ocr/%05d.jpg")]);
    writeFileSync(join(dir, "times.json"), JSON.stringify(times));
    console.log(`${v.id}: ${jpgs(join(dir, "all")).length} frames, ${jpgs(join(dir, "ocr")).length} for OCR, ${times.length} timestamps`);
  }
}

// Strategy F recordings: the model name picks a variant (tests/strategyF.mjs measured them on the best frames).
const F = { "F-tiles": { modelSet: "v5-mobile-en", db: null, alt: null, options: { tiles: 2 } } };
const ocr = arg("ocr", ""), objects = arg("objects", "");
if (ocr || objects) {
  const harness = await startHarness();
  const browser = await chromium.launch();
  try {
    for (const v of videos) {
      const dir = join(base, v.id);
      const times = JSON.parse(readFileSync(join(dir, "times.json"), "utf8"));
      const [model, side = "1536"] = (ocr || objects).split(":");
      const out = join(dir, ocr ? `ocr-${model}-${side}.json` : `objects-${model}.json`);
      if (existsSync(out) && !process.argv.includes("--fresh")) continue;
      // A new page per video gives the models' memory back.
      const page = await browser.newPage();
      page.on("pageerror", (e) => console.error(e.message));
      await page.goto(`${harness.url}footage.html`);
      await page.waitForFunction(() => document.body.dataset.ready === "true");
      const f = F[model];
      if (f) await page.evaluate(([m, s, d, a]) => window.openOcrF(m, s, d, a), [f.modelSet, Number(side), f.db, f.alt]);
      else if (ocr) await page.evaluate(([m, s]) => window.openOcr(m, s), [model, Number(side)]);
      else await page.evaluate((m) => window.openObjects(m), model);
      const folder = join(dir, ocr ? "ocr" : "all");
      const frames = [];
      for (const [i, file] of jpgs(folder).entries()) {
        const data = readFileSync(join(folder, file)).toString("base64");
        const r = await page.evaluate(([isOcr, jpeg, fo]) => (isOcr ? window.readFrame(jpeg, fo) : window.findObjects(jpeg)), [!!ocr, data, f?.options]);
        const index = ocr ? i * v.ocrEvery : i;
        frames.push({ index, tMs: Math.round((times[index] - times[0]) * 1000 * 1000) / 1000, ...r });
      }
      writeFileSync(out, JSON.stringify({ video: v.id, model, side: Number(side), roi: v.roi, frames }));
      console.log(`${v.id}: ${model} done, ${frames.length} frames`);
      await page.close();
    }
  } finally {
    await browser.close();
    harness.stop();
  }
}
