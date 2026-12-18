#!/usr/bin/env node
/**
 * Drives the harness in a real Chromium: the real models, worker and pipeline.
 *   node tests/browser-smoke.mjs                      synthetic plates, both model sets (pass/fail)
 *   node tests/browser-smoke.mjs --video clip.webm [--manifest m.json] [--models v6-tiny] [--side 1536]
 *                                [--backend wasm] [--channel chrome] [--realtime] [--out report.json]
 * Synthetic plates prove the plumbing only. They say nothing about accuracy on a course.
 */
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { chromium } from "@playwright/test";
import { startHarness } from "./harnessServer.mjs";

const arg = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`);
  return i < 0 ? fallback : process.argv[i + 1];
};
const video = arg("video");
const harness = await startHarness();
const url = harness.url;
const temp = mkdtempSync(join(tmpdir(), "vision-"));
let browser;
let failed = false;

try {
  browser = await chromium.launch({ channel: arg("channel"), args: arg("channel") ? ["--enable-unsafe-webgpu"] : [] });
  const page = await browser.newPage({ viewport: { width: 1000, height: 900 } });
  const problems = [];
  page.on("pageerror", (e) => problems.push(e.message));
  page.on("console", (m) => m.type() === "error" && problems.push(m.text()));

  const open = async (models) => {
    await page.goto(url);
    await page.selectOption("#objects", "off"); // rider detector off: these runs measure number reading only
    await page.selectOption("#models", models);
    await page.selectOption("#side", arg("side", "1536"));
    await page.selectOption("#backend", arg("backend", "wasm"));
  };
  const done = async () => {
    await page.waitForFunction(() => document.body.dataset.done === "true" || /^Error:/.test(document.getElementById("status").textContent), null, { timeout: 600_000 });
    const status = await page.textContent("#status");
    if (status.startsWith("Error:")) throw new Error(status);
    return { status, report: await page.evaluate(() => window.visionReport()) };
  };

  if (video) {
    await open(arg("models", "v6-tiny"));
    if (arg("manifest")) await page.setInputFiles("#manifest", resolve(arg("manifest")));
    await page.setChecked("#stepped", !process.argv.includes("--realtime"));
    if (arg("startlist")) await page.fill("#startList", arg("startlist"));
    if (arg("reads")) await page.fill("#reads", arg("reads"));
    await page.setInputFiles("#file", resolve(video));
    const { status, report } = await done();
    console.log(status);
    console.log(await page.textContent("#stats"));
    console.log(await page.textContent("#compare"));
    console.log((await page.locator("#log li").allTextContents()).reverse().join("\n"));
    if (arg("out")) writeFileSync(resolve(arg("out")), JSON.stringify(report, null, 2));
  } else {
    // A 1920x1080 frame with four plates inside the zone and one number outside it (must be ignored).
    await page.setContent('<canvas width="1920" height="1080"></canvas>');
    const png = await page.evaluate(() => {
      const c = document.querySelector("canvas");
      const g = c.getContext("2d");
      g.fillStyle = "#56704a";
      g.fillRect(0, 0, 1920, 1080);
      g.font = "bold 90px Arial";
      g.textAlign = "center";
      g.textBaseline = "middle";
      for (const [text, x, y] of [["3", 420, 540], ["12", 760, 540], ["122", 1120, 540], ["1021", 1500, 540], ["777", 960, 130]]) {
        g.fillStyle = "#fff";
        g.fillRect(x - 120, y - 65, 240, 130);
        g.fillStyle = "#000";
        g.fillText(text, x, y + 4);
      }
      return c.toDataURL("image/png").split(",")[1];
    });
    const file = join(temp, "plates.png");
    writeFileSync(file, Buffer.from(png, "base64"));
    for (const models of ["v6-tiny", "v5-mobile-en"]) {
      await open(models);
      await page.setInputFiles("#file", file);
      const { status, report } = await done();
      const got = (report.reads[0]?.reads ?? []).map((r) => r.text).sort();
      const want = ["1021", "12", "122", "3"].sort();
      const ok = JSON.stringify(got) === JSON.stringify(want);
      failed ||= !ok;
      console.log(`${ok ? "PASS" : "FAIL"} ${models} [${report.backend}] read ${JSON.stringify(got)}, frame ${report.frameMsMedian} ms`);
      console.log(status.split("\n")[0]);
    }
  }
  if (problems.length) console.log("Browser errors:\n" + problems.join("\n"));
} catch (e) {
  failed = true;
  console.error(e.message);
} finally {
  await browser?.close();
  harness.stop();
  rmSync(temp, { recursive: true, force: true });
}
process.exit(failed ? 1 : 0);
