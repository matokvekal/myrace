#!/usr/bin/env node
/**
 * The embedded CAMERA page in a real Chromium (fake camera, real models, real workers), driven the way the app drives it:
 * preview first, models loading beside it, cold download vs warm cache, horizontal default line, calibration by touch on the
 * picture, speaker toggle, automatic race lifecycle and the calibration lock. Proves behaviour, not recognition accuracy.
 *   node tests/embed-e2e.mjs
 */
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "@playwright/test";
import { startHarness } from "./harnessServer.mjs";

const harness = await startHarness();
const temp = mkdtempSync(join(tmpdir(), "vision-embed-"));
const results = [];
const check = (name, ok, detail = "") => { results.push(ok); console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? `: ${detail}` : ""}`); };

async function y4m(width, height, file) {
  const browser = await chromium.launch();
  const page = await browser.newPage();
  await page.setContent(`<canvas width="${width}" height="${height}"></canvas>`);
  const luma = await page.evaluate(() => {
    const c = document.querySelector("canvas"), g = c.getContext("2d");
    g.fillStyle = "#666"; g.fillRect(0, 0, c.width, c.height);
    g.font = "bold 80px Arial"; g.textAlign = "center"; g.textBaseline = "middle";
    ["12", "122", "1021"].forEach((text, i) => { const x = c.width / 2 + (i - 1) * c.width * 0.26; g.fillStyle = "#fff"; g.fillRect(x - 100, c.height / 2 - 55, 200, 110); g.fillStyle = "#000"; g.fillText(text, x, c.height / 2 + 4); });
    const d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data; let out = "";
    for (let i = 0; i < d.length; i += 4) out += String.fromCharCode(d[i]);
    return btoa(out);
  });
  await browser.close();
  writeFileSync(file, Buffer.concat([Buffer.from(`YUV4MPEG2 W${width} H${height} F30:1 Ip A1:1 C420jpeg\nFRAME\n`), Buffer.from(luma, "base64"), Buffer.alloc((width * height) / 2, 128)]));
}

/** Plays the app's part: answers vision:ready with init, and lets the test send the race state. */
const HOST = `(() => {
  window.__crossings = []; window.__fromCamera = [];
  const f = document.createElement("iframe");
  f.id = "cam"; f.allow = "camera; autoplay"; f.style.cssText = "position:fixed;inset:0;width:100%;height:100%;border:0";
  f.src = "/?embed=1&av=e2e";
  document.body.append(f);
  window.__send = (m) => f.contentWindow.postMessage(m, location.origin);
  window.addEventListener("message", (e) => {
    if (e.source !== f.contentWindow || !e.data) return;
    window.__fromCamera.push(e.data.type);
    if (e.data.type === "vision:ready") window.__send({ type: "vision:init", raceUuid: "00000000-0000-4000-8000-000000000001", bibs: ["12", "122", "1021"], link: null, mode: "HYBRID", usedNames: [] });
    if (e.data.type === "vision:crossing") window.__crossings.push(e.data.crossing);
  });
})()`;

async function open(browser, viewport, file, { fresh }) {
  const context = await browser.newContext({ viewport });
  const page = await context.newPage();
  const problems = [];
  page.on("pageerror", (e) => problems.push(e.message));
  page.on("console", (m) => m.type() === "error" && !/Failed to load resource/.test(m.text()) && problems.push(m.text()));
  await page.goto(harness.url);
  if (fresh) await page.evaluate(async () => { for (const n of await caches.keys()) await caches.delete(n); localStorage.clear(); });
  const t0 = Date.now();
  await page.evaluate(HOST);
  const frame = page.frameLocator("#cam");
  return { context, page, frame, problems, t0 };
}

try {
  const file = join(temp, "cam.y4m");
  await y4m(1920, 1080, file);
  const browser = await chromium.launch({ args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", `--use-file-for-fake-video-capture=${file}`] });
  const landscape = { width: 900, height: 520 };

  // 1. COLD START: the preview must come up before recognition is ready; download and initialization are reported separately.
  const a = await open(browser, landscape, file, { fresh: true });
  await a.frame.locator("#stage video").waitFor({ state: "attached", timeout: 30_000 });
  const previewMs = Date.now() - a.t0;
  const chipAtPreview = await a.frame.locator("#eChip").getAttribute("data-s");
  check("preview first: the camera picture is up while recognition is still loading", chipAtPreview === "loading", `chip=${chipAtPreview}, preview after ${previewMs} ms`);
  const spinnerShown = await a.frame.locator("#eSpin").isVisible();
  check("a small loading indicator is shown until recognition is ready", spinnerShown);
  await a.frame.locator("#eChip[data-s='ready']").waitFor({ timeout: 90_000 });
  const readyMs = Date.now() - a.t0;
  const cold = await a.frame.locator("body").evaluate(() => window.visionReport().loadTiming);
  console.log(`  cold: preview ${previewMs} ms, ready ${readyMs} ms, timing ${JSON.stringify(cold)}`);
  check("cold start downloads the files once and reports download and initialization separately", cold.downloadedFiles > 0 && cold.downloadMs > 0 && cold.recognizerInitMs > 0, JSON.stringify(cold));
  check("only the selected models were fetched (no tiny / digits / v6 files)", await a.page.evaluate(async () => (await Promise.all((await caches.keys()).map(async (n) => (await (await caches.open(n)).keys()).map((r) => r.url)))).flat().every((u) => !/yolox-tiny|digits-crnn|PP-OCRv6/.test(u))));
  check("no start/stop buttons on the camera", (await a.frame.locator("button:visible").allTextContents()).every((t) => !/start|stop/i.test(t)) && (await a.frame.locator("button:visible").count()) <= 4);

  // 2. default line: horizontal, ~80% wide, middle; zone yellow; before the race the chip says READY and nothing is recorded.
  const line0 = await a.frame.locator("body").evaluate(() => window.visionReport().crossingLine);
  check("the finish line is horizontal across 80% of the picture", Math.abs(line0.a.y - line0.b.y) < 1e-6 && Math.abs(line0.b.x - line0.a.x - 0.8) < 1e-6 && Math.abs(line0.a.y - 0.5) < 1e-6, JSON.stringify(line0.a) + JSON.stringify(line0.b));
  check("the detection zone is a yellow rectangle", (await a.frame.locator("[data-testid=detection-zone]").evaluate((e) => getComputedStyle(e).borderTopColor)) === "rgb(250, 204, 21)");

  // 3. calibration directly on the picture
  const cal = a.frame.locator("#eCal");
  const box = await cal.boundingBox();
  const at = (fx, fy) => [box.x + box.width * fx, box.y + box.height * fy];
  // tap rear-left quadrant: highlighted, and the line direction follows the role at once (no restart)
  await a.page.mouse.click(...at(0.15, 0.9));
  check("tapping a quadrant selects it and highlights it", (await a.frame.locator(".qd[aria-pressed=true]").count()) === 1 && /REAR LEFT/.test(await a.frame.locator(".qd[aria-pressed=true]").textContent()));
  const rear = await a.frame.locator("body").evaluate(() => window.visionReport().crossingLine);
  check("rear camera: riders come from below the line", rear.behind.y > 0.5, `behind.y=${rear.behind.y}`);
  await a.page.mouse.click(...at(0.15, 0.1));
  const front = await a.frame.locator("body").evaluate(() => window.visionReport().crossingLine);
  check("front camera: riders come from above the line", front.behind.y < 0.5, `behind.y=${front.behind.y}`);
  // drag the line down
  await a.page.mouse.move(...at(0.5, 0.5)); await a.page.mouse.down(); await a.page.mouse.move(...at(0.5, 0.65), { steps: 6 }); await a.page.mouse.up();
  const moved = await a.frame.locator("body").evaluate(() => window.visionReport().crossingLine);
  check("dragging the line moves it up or down and the detection engine uses it at once", Math.abs(moved.a.y - 0.65) < 0.03 && Math.abs(moved.a.y - moved.b.y) < 1e-6, `y=${moved.a.y.toFixed(3)}`);
  // resize the zone from its bottom-right corner
  const z0 = await a.frame.locator("[data-testid=detection-zone]").boundingBox();
  await a.page.mouse.move(z0.x + z0.width, z0.y + z0.height); await a.page.mouse.down(); await a.page.mouse.move(z0.x + z0.width - 120, z0.y + z0.height - 20, { steps: 6 }); await a.page.mouse.up();
  const z1 = await a.frame.locator("[data-testid=detection-zone]").boundingBox();
  check("dragging a zone corner resizes the yellow zone", z1.width < z0.width - 80, `${Math.round(z0.width)} -> ${Math.round(z1.width)} px`);
  // sound
  check("sound defaults to ON", (await a.frame.locator("#eSound").getAttribute("aria-pressed")) === "true");
  await a.frame.locator("#eSound").click();
  check("one tap turns sound off, and it is remembered on this device", (await a.frame.locator("#eSound").getAttribute("aria-pressed")) === "false" && (await a.frame.locator("body").evaluate(() => localStorage.getItem("vision.beep"))) === "0");
  await a.frame.locator("#eSound").click();

  // 4. race lifecycle
  check("before the race the status is READY and the lock is hidden", (await a.frame.locator("#eChipText").textContent()) === "READY" && !(await a.frame.locator("#eLock").isVisible()));
  await a.page.evaluate(() => window.__send({ type: "vision:raceState", state: "active" }));
  await a.frame.locator("#eChip[data-s='active']").waitFor({ timeout: 5000 });
  check("during the race the status is ACTIVE and calibration is locked", (await a.frame.locator("#eCal").getAttribute("data-locked")) === "true" && (await a.frame.locator("#eLock").isVisible()));
  const before = await a.frame.locator("body").evaluate(() => window.visionReport().crossingLine.a.y);
  await a.page.mouse.move(...at(0.5, 0.65)); await a.page.mouse.down(); await a.page.mouse.move(...at(0.5, 0.3), { steps: 5 }); await a.page.mouse.up();
  check("a locked line cannot be dragged by accident", Math.abs((await a.frame.locator("body").evaluate(() => window.visionReport().crossingLine.a.y)) - before) < 1e-6);
  await a.page.evaluate(() => window.__send({ type: "vision:raceState", state: "finished" }));
  await a.frame.locator("#eChip[data-s='finished']").waitFor({ timeout: 5000 });
  check("at the end the status is FINISHED", (await a.frame.locator("#eChipText").textContent()) === "FINISHED");
  check("nothing was reported to the app outside the active race", await a.page.evaluate(() => window.__crossings.length === 0));
  check("no page errors (cold)", a.problems.length === 0, a.problems.join(" | "));
  const savedLine = await a.frame.locator("body").evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith("vision.line.v2.") || k.startsWith("vision.zone.v1.")).length);
  check("line and zone are saved for this camera", savedLine === 2, `${savedLine} keys`);
  // 5. WARM START (same device, a later visit): the files come from the cache, nothing is downloaded, the saved calibration returns.
  await a.page.reload();
  await a.page.evaluate(HOST);
  const t1 = Date.now();
  await a.frame.locator("#stage video").waitFor({ state: "attached", timeout: 30_000 });
  const warmPreview = Date.now() - t1;
  await a.frame.locator("#eChip[data-s='ready']").waitFor({ timeout: 90_000 });
  const warmReady = Date.now() - t1;
  const warm = await a.frame.locator("body").evaluate(() => window.visionReport().loadTiming);
  console.log(`  warm: preview ${warmPreview} ms, ready ${warmReady} ms, timing ${JSON.stringify(warm)}`);
  check("warm start downloads nothing: the model files come from this device", warm.downloadedFiles === 0 && warm.downloadMs === 0 && warm.cachedFiles > 0, JSON.stringify(warm));
  check("warm start is faster to ready than the cold start", warmReady < readyMs, `${warmReady} ms vs ${readyMs} ms`);
  const lineAgain = await a.frame.locator("body").evaluate(() => window.visionReport().crossingLine);
  check("the saved line position comes back for this camera", Math.abs(lineAgain.a.y - 0.65) < 0.03, `y=${lineAgain.a.y.toFixed(3)}`);
  const zoneAgain = await a.frame.locator("[data-testid=detection-zone]").boundingBox();
  check("the saved zone comes back", Math.abs(zoneAgain.width - z1.width) < 6, `${Math.round(zoneAgain.width)} px`);
  check("no page errors (warm)", a.problems.length === 0, a.problems.join(" | "));
  await a.page.close();

  // 6. PORTRAIT: a portrait picture (as a phone held upright delivers): the same line, stored as shares of the picture, is still
  // horizontal across 80%; the zone and the line need no separate setup.
  await a.context.close();
  await browser.close();
  const portraitFile = join(temp, "portrait.y4m");
  await y4m(1080, 1920, portraitFile);
  const pb = await chromium.launch({ args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", `--use-file-for-fake-video-capture=${portraitFile}`] });
  const p2 = await open(pb, { width: 412, height: 915 }, portraitFile, { fresh: true });
  await p2.frame.locator("#eChip[data-s='ready']").waitFor({ timeout: 90_000 });
  const pl = await p2.frame.locator("body").evaluate(() => window.visionReport().crossingLine);
  const vb = await p2.frame.locator("#stage").boundingBox();
  const src = await p2.frame.locator("body").evaluate(() => window.visionReport().source);
  // The picture's own shape decides the box; whatever the device delivers, the line is the same shares of it.
  check("portrait: the line is horizontal across 80% of the picture width", Math.abs(pl.a.y - pl.b.y) < 1e-6 && Math.abs(pl.b.x - pl.a.x - 0.8) < 1e-6 && Math.abs(vb.width / vb.height - src.width / src.height) < 0.02, `picture ${src.width}x${src.height}, box ${Math.round(vb.width)}x${Math.round(vb.height)}`);
  const cb = await p2.frame.locator("#eCal").boundingBox();
  await p2.page.mouse.move(cb.x + cb.width / 2, cb.y + cb.height * 0.5); await p2.page.mouse.down(); await p2.page.mouse.move(cb.x + cb.width / 2, cb.y + cb.height * 0.7, { steps: 6 }); await p2.page.mouse.up();
  const pm = await p2.frame.locator("body").evaluate(() => window.visionReport().crossingLine);
  check("portrait: the line can be dragged up and down", Math.abs(pm.a.y - 0.7) < 0.03, `y=${pm.a.y.toFixed(3)}`);
  check("portrait: no page errors", p2.problems.length === 0, p2.problems.join(" | "));
  await pb.close();
} catch (e) {
  results.push(false);
  console.error(e.stack || e.message);
} finally {
  harness.stop();
  rmSync(temp, { recursive: true, force: true });
}
process.exit(results.every(Boolean) ? 0 : 1);
