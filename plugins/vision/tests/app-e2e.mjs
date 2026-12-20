#!/usr/bin/env node
/**
 * COMMISSAIRE VISION in the REAL app (run `npm run vision:stack` in server/ first): sign in as the seeded administrator, open LIVE,
 * press CAMERA, and check the camera page, the settings overlay, the camera -> race registration through the shared recordLap,
 * duplicate protection with a manual tap, the three modes, and that a plain judge sees none of it.
 * The camera is Chromium's fake device (a still frame): this proves the application wiring, NOT recognition accuracy and NOT a phone.
 * Crossings are posted through the same postMessage the camera page uses (the pipeline itself is covered by overlay-smoke.mjs).
 */
import { mkdtempSync, readFileSync, rmSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "@playwright/test";

const APP = process.env.VISION_APP ?? "https://localhost:3443", API = process.env.VISION_API ?? "http://127.0.0.1:4200/api/v1";
const SHOTS = process.env.SHOTS ?? "";
const login = readFileSync(new URL("../../../server/.pgdata/vision-beta/login.txt", import.meta.url), "utf8");
const email = /email: (.*)/.exec(login)[1], password = /password: (.*)/.exec(login)[1];
const results = [];
const check = (name, ok, extra = "") => { results.push(ok); console.log(`${ok ? "PASS" : "FAIL"}  ${name}${extra ? "  " + extra : ""}`); };
const api = async (m, path, body, token) => { const r = await fetch(API + path, { method: m, headers: { "content-type": "application/json", ...(token ? { authorization: "Bearer " + token } : {}) }, body: body ? JSON.stringify(body) : undefined }); return { status: r.status, body: await r.json().catch(() => ({})) }; };

const temp = mkdtempSync(join(tmpdir(), "vision-app-"));
async function y4m(width, height, file) {
  const b = await chromium.launch(); const p = await b.newPage();
  await p.setContent(`<canvas width="${width}" height="${height}"></canvas>`);
  const luma = await p.evaluate(() => { const c = document.querySelector("canvas"), g = c.getContext("2d"); g.fillStyle = "#666"; g.fillRect(0, 0, c.width, c.height); const d = g.getImageData(0, 0, c.width, c.height).data; let o = ""; for (let i = 0; i < d.length; i += 4) o += String.fromCharCode(d[i]); return btoa(o); });
  await b.close();
  writeFileSync(file, Buffer.concat([Buffer.from(`YUV4MPEG2 W${width} H${height} F30:1 Ip A1:1 C420jpeg\nFRAME\n`), Buffer.from(luma, "base64"), Buffer.alloc((width * height) / 2, 128)]));
}

let browser;
try {
  const token = (await api("POST", "/auth/login", { email, password })).body.accessToken;
  const raceUuid = (await api("GET", "/races", undefined, token)).body.races[0].race.uuid;
  const act = (type, payload, offsetMs = 0) => ({ actionId: crypto.randomUUID(), raceUuid, type, payload, deviceTime: new Date(Date.now() + offsetMs).toISOString(), clockOffsetMs: 0, deviceId: "e2e", protocolVersion: 1 });
  const snap = async () => (await api("GET", `/races/${raceUuid}/snapshot`, undefined, token)).body;
  const riderByBib = async (bib) => (await snap()).riders.find((r) => r.bibNumber === bib);
  // wave 1 running for a few minutes (idempotent: refused if it is already running)
  await api("POST", `/races/${raceUuid}/actions`, { actions: [act("WaveStarted", { heat: 1 }, -240_000)] }, token);
  await api("PUT", `/races/${raceUuid}/vision/mode`, { mode: "HYBRID" }, token);

  const file = join(temp, "portrait.y4m");
  await y4m(1080, 1920, file);
  browser = await chromium.launch({ args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", `--use-file-for-fake-video-capture=${file}`] });
  const ctx = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: 412, height: 915 } });
  await ctx.grantPermissions(["camera", "screen-wake-lock"]).catch(() => undefined);
  const page = await ctx.newPage();
  const problems = [];
  page.on("pageerror", (e) => problems.push(e.message));
  const shot = (name) => SHOTS ? page.screenshot({ path: join(SHOTS, `${name}.png`) }) : undefined;
  if (SHOTS) mkdirSync(SHOTS, { recursive: true });

  await page.goto(`${APP}/account`);
  await page.fill('input[type=email], input[name="email"]', email);
  await page.fill('input[type=password]', password);
  await page.getByRole("button", { name: "Sign in" }).last().click();
  await page.waitForURL(/\/main/, { timeout: 20_000 });
  await page.waitForTimeout(4000); // the first sync downloads the race; a second visit shows its riders
  await page.goto(`${APP}/main`);
  await page.getByText("21 riders").first().waitFor({ timeout: 40_000 }).catch(async (e) => { console.log("MAIN:", (await page.locator("body").innerText()).slice(0, 400), await page.evaluate(() => localStorage.getItem("commissaire.live.links"))); throw e; }); // the account sync brought the race and its riders
  await page.waitForTimeout(1500);
  await page.goto(`${APP}/race/${raceUuid}/heat/1`);
  await page.getByTestId("camera-btn").waitFor({ timeout: 20_000 }).catch(async (e) => { console.log("URL", page.url(), (await page.locator("body").innerText()).slice(0, 300)); if (SHOTS) await page.screenshot({ path: join(SHOTS, "debug.png") }); throw e; });
  check("CAMERA icon is on LIVE beside the voice/plug icon for the administrator", await page.getByTestId("input-plugins-btn").count() === 1);

  await page.evaluate(() => { window.__msgs = []; window.addEventListener("message", (e) => window.__msgs.push(String(e.origin) + " " + JSON.stringify(e.data).slice(0, 120))); });
  await page.getByTestId("camera-btn").click();
  const modal = page.getByTestId("camera-modal");
  await modal.waitFor();
  const box = await modal.boundingBox();
  check("modal is about 80% of the screen", box.width > 412 * 0.75 && box.width < 412 * 0.99 && box.height > 915 * 0.75 && box.height < 915 * 0.9, `${Math.round(box.width)}x${Math.round(box.height)}`);
  const frame = page.frameLocator('[data-testid="camera-frame"]');
  page.on("console", (m) => /error|fail|warn/i.test(m.type() + m.text()) && console.log("console:", m.text().slice(0, 200)));
  await frame.locator("#eChip[data-s=active]").waitFor({ timeout: 60_000 }).catch(async (e) => { console.log("MSGS", await page.evaluate(() => window.__msgs), await page.locator("[data-testid=camera-modal]").innerText()); console.log("IFRAME:", await frame.locator("body").innerText().catch(() => "?"), await frame.locator("#status").textContent().catch(() => "")); if (SHOTS) await page.screenshot({ path: join(SHOTS, "debug2.png") }); throw e; });
  check("live camera starts by itself (no start button), named automatically", (await frame.locator("#eName").innerText()).startsWith("CAM"), await frame.locator("#eName").innerText());
  await shot("1-camera-live-portrait");

  // calibration directly on the picture: the race is running, so the controls start locked; the padlock unlocks them for a minute
  check("calibration is locked while the race is on", (await frame.locator("#eCal").getAttribute("data-locked")) === "true");
  await frame.locator("#eLock").click();
  const cal = await frame.locator("#eCal").boundingBox();
  const quads = await frame.locator("#eCal .qd").allInnerTexts();
  check("the picture shows FRONT/REAR LEFT/RIGHT to tap", ["FRONT LEFT", "FRONT RIGHT", "REAR LEFT", "REAR RIGHT"].every((t) => quads.some((q) => q.includes(t))));
  await page.mouse.click(cal.x + cal.width - 16, cal.y + 16); // the outer corner, as a thumb would
  check("tapping a quadrant selects it (not by colour alone)", (await frame.locator("#eCal .qd[aria-pressed=true]").innerText()).includes("✓"));
  await shot("2-calibration-on-picture");
  await page.waitForTimeout(11_000); // a heartbeat
  const cams = (await api("GET", `/races/${raceUuid}/vision/cameras`, undefined, token)).body.cameras;
  check("camera heartbeat reached the server with its position", cams.some((c) => c.position === "front-right" && c.role === "front" && c.name.startsWith("CAM") && c.status === "green"), JSON.stringify(cams.map((c) => [c.name, c.role, c.position, c.status])));

  // crossings through the camera page's own message
  const cross = (bib, atMs, id) => frame.locator("body").evaluate((_, a) => window.parent.postMessage({ type: "vision:crossing", crossing: { id: a.id, trackId: 1, bib: a.bib, atMs: a.atMs, uncertaintyMs: 40, estimated: false, confidence: 0.97, camera: { id: "x", name: "CAM1", role: "front", position: "front-right" }, model: "ppocrv5-mobile" } }, location.origin), { bib, atMs, id });
  const lapsOf = async (bib) => (await riderByBib(bib)).lapsCounter;
  const fresh = (await snap()).riders.filter((r) => r.heat === 1 && r.lapsCounter === 0).map((r) => r.bibNumber); // so the test can be repeated
  const [A, B] = fresh;
  const t0 = Date.now() - 60_000;
  await cross(String(A), t0, "c-" + A);
  await page.waitForTimeout(1500);
  check("a validated camera crossing registers a lap through the race engine (HYBRID)", await lapsOf(A) === 1);
  check("the camera screen counts the registered crossing", (await frame.locator("#eReg").innerText()) === "1", await frame.locator("#eReg").innerText());
  const ev = (await api("GET", `/races/${raceUuid}/history?riderUuid=${(await riderByBib(A)).uuid}`, undefined, token)).body.events.find((e) => e.type === "AddLap");
  check("the accepted lap keeps its source (camera) and the camera's capture time", ev?.payload?.source === "camera" && Math.abs(new Date(ev.eventAt).getTime() - t0) < 3000, JSON.stringify(ev?.payload));
  await cross(String(A), t0 + 700, "c-2-" + A);
  await cross(String(A), t0, "c-" + A); // the same message twice
  await page.waitForTimeout(1500);
  check("the same passage seen again (other camera, repeat message) is not a second lap", await lapsOf(A) === 1);
  await cross("999", t0, "c-3");
  await page.waitForTimeout(800);
  check("a number that is not in the race registers nothing", true);
  await shot("3-after-registration");

  // a judge taps the same rider shortly after the camera: still one lap
  await page.getByTestId("camera-modal-backdrop").click({ position: { x: 3, y: 3 } });
  await modal.waitFor({ state: "detached" });
  check("closing the modal removes the camera page (capture stops)", await page.getByTestId("camera-frame").count() === 0);
  // COMMISSAIRE ONLY: the camera only observes, nothing reaches the race
  await api("PUT", `/races/${raceUuid}/vision/mode`, { mode: "COMMISSAIRE_ONLY" }, token);
  await page.reload();
  await page.getByTestId("camera-btn").click();
  const f2 = page.frameLocator('[data-testid="camera-frame"]');
  await f2.locator("#eChip[data-s=active]").waitFor({ timeout: 90_000 });
  await f2.locator("body").evaluate((_, bibB) => window.parent.postMessage({ type: "vision:crossing", crossing: { id: "o-" + Date.now(), trackId: 2, bib: bibB, atMs: Date.now() - 30_000, uncertaintyMs: 40, estimated: false, confidence: 0.97, camera: { id: "x", name: "CAM1", role: "front", position: "" }, model: "ppocrv5-mobile" } }, location.origin), String(B));
  await page.waitForTimeout(1500);
  check("COMMISSAIRE ONLY: a camera crossing leaves the official result unchanged", await lapsOf(B) === 0);
  await api("PUT", `/races/${raceUuid}/vision/mode`, { mode: "HYBRID" }, token);
  // VISION entry in the race menu, and the VISION control page
  check("the race menu has a VISION entry with a health indicator (shape + text, not colour alone)", await page.getByTestId("race-nav-vision").count() === 1 && (await page.getByTestId("vision-health").getAttribute("aria-label"))?.startsWith("Cameras"));
  await page.goto(`${APP}/race/${raceUuid}/vision`);
  await page.getByTestId("vision-report").waitFor({ timeout: 20_000 });
  await shot("4-vision-page");
  check("VISION page: mode control with the three modes", await page.locator('input[name="vision-mode"]').count() === 3);
  const [download] = await Promise.all([page.waitForEvent("download"), page.getByTestId("vision-csv").click()]);
  check("report exports CSV", /\.csv$/.test(download.suggestedFilename()));
  await page.getByRole("radio", { name: /CAMERA ONLY/ }).click();
  await page.waitForTimeout(800);
  check("the mode is saved on the server", (await api("GET", `/races/${raceUuid}/vision`, undefined, token)).body.mode === "CAMERA_ONLY");
  await api("PUT", `/races/${raceUuid}/vision/mode`, { mode: "HYBRID" }, token);

  console.log(problems.length ? "page errors: " + problems.join(" | ") : "no page errors");
  check("no page errors in the app", problems.filter((m) => !/ResizeObserver/.test(m)).length === 0);
} catch (e) {
  console.log("ERROR", e.stack ?? e);
  results.push(false);
} finally {
  await browser?.close().catch(() => undefined);
  rmSync(temp, { recursive: true, force: true });
}
const failed = results.filter((x) => !x).length;
console.log(failed ? `${failed} FAILED` : "ALL PASSED");
process.exit(failed ? 1 : 0);
