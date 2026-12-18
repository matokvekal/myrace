#!/usr/bin/env node
/**
 * The live-camera path in a real Chromium, with its fake camera playing a frame of known plates:
 * getUserMedia -> zone crop -> worker -> tracker -> evidence. Landscape, then portrait.
 * Proves the plumbing, not accuracy, and not a real phone (no wake lock, zoom or thermal behaviour).
 */
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "@playwright/test";
import { startHarness } from "./harnessServer.mjs";

const harness = await startHarness();
const temp = mkdtempSync(join(tmpdir(), "vision-cam-"));
let failed = false;

/** One black-on-white frame as y4m (grey only: luma from the canvas, neutral chroma). Chromium loops it. */
async function y4m(width, height, file) {
  const browser = await chromium.launch();
  const page = await browser.newPage();
  await page.setContent(`<canvas width="${width}" height="${height}"></canvas>`);
  const luma = await page.evaluate(() => {
    const c = document.querySelector("canvas");
    const g = c.getContext("2d");
    g.fillStyle = "#666";
    g.fillRect(0, 0, c.width, c.height);
    g.font = "bold 80px Arial";
    g.textAlign = "center";
    g.textBaseline = "middle";
    ["12", "122", "1021"].forEach((text, i) => {
      const x = c.width / 2 + (i - 1) * c.width * 0.26;
      g.fillStyle = "#fff";
      g.fillRect(x - 100, c.height / 2 - 55, 200, 110);
      g.fillStyle = "#000";
      g.fillText(text, x, c.height / 2 + 4);
    });
    const d = g.getImageData(0, 0, c.width, c.height).data;
    let out = "";
    for (let i = 0; i < d.length; i += 4) out += String.fromCharCode(d[i]);
    return btoa(out);
  });
  await browser.close();
  writeFileSync(file, Buffer.concat([Buffer.from(`YUV4MPEG2 W${width} H${height} F30:1 Ip A1:1 C420jpeg\nFRAME\n`), Buffer.from(luma, "base64"), Buffer.alloc((width * height) / 2, 128)]));
}

try {
  for (const [name, width, height, viewport] of [
    ["landscape", 1920, 1080, { width: 900, height: 450 }],
    ["portrait", 1080, 1920, { width: 412, height: 915 }],
  ]) {
    const file = join(temp, `${name}.y4m`);
    await y4m(width, height, file);
    const browser = await chromium.launch({ args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", `--use-file-for-fake-video-capture=${file}`] });
    const context = await browser.newContext({ viewport });
    await context.grantPermissions(["screen-wake-lock"]).catch(() => undefined); // headless refuses it otherwise
    const page = await context.newPage();
    const problems = [];
    page.on("pageerror", (e) => problems.push(e.message));
    await page.goto(harness.url);
    await page.selectOption("#objects", "off"); // this test is about the camera path and number reading
    await page.click("#camera");
    await page.waitForFunction(() => document.querySelectorAll("#log li.passage").length >= 3, null, { timeout: 60_000 }).catch(() => problems.push("no three passages in 60 s"));
    await page.waitForTimeout(2000);
    const report = await page.evaluate(() => window.visionReport());
    const bibs = report.events.filter((e) => e.kind === "passage").map((e) => e.bib).sort();
    const thumbs = await page.locator("#log img").count();
    const status = await page.textContent("#status");
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
    await page.click("#stop");
    const stopped = (await page.locator("#stage video").count()) === 0;
    const ok = JSON.stringify(bibs) === JSON.stringify(["1021", "12", "122"]) && thumbs === 3 && stopped && !overflow && !problems.length;
    failed ||= !ok;
    console.log(`${ok ? "PASS" : "FAIL"} camera ${name}: passages ${JSON.stringify(bibs)}, evidence ${thumbs}, stopped ${stopped}, sideways scroll ${overflow}, OCR ${report.ocrFps} fps, frame median ${report.frameMsMedian} ms, dropped ${report.dropped}`);
    console.log("  " + status.split("\n").join(" | "));
    if (problems.length) console.log(problems.join("\n"));
    await browser.close();
  }
} catch (e) {
  failed = true;
  console.error(e.message);
} finally {
  harness.stop();
  rmSync(temp, { recursive: true, force: true });
}
process.exit(failed ? 1 : 0);
