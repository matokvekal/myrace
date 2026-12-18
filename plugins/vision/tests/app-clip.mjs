#!/usr/bin/env node
/** Real footage as the fake camera, in the real app (npm run vision:stack running): what does the whole pipeline do in a minute?
 *  CLIP=<file.mjpeg>. The footage itself is never committed; only counts are printed. */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "@playwright/test";
const APP = process.env.VISION_APP ?? "https://localhost:3443", API = "http://127.0.0.1:4200/api/v1", CLIP = process.env.CLIP, SHOTS = process.env.SHOTS ?? "";
const login = readFileSync(new URL("../../../server/.pgdata/vision-beta/login.txt", import.meta.url), "utf8");
const email = /email: (.*)/.exec(login)[1], password = /password: (.*)/.exec(login)[1];
const api = async (m, p, b, t) => { const r = await fetch(API + p, { method: m, headers: { "content-type": "application/json", ...(t ? { authorization: "Bearer " + t } : {}) }, body: b ? JSON.stringify(b) : undefined }); return r.json().catch(() => ({})); };
const token = (await api("POST", "/auth/login", { email, password })).accessToken;
const raceUuid = (await api("GET", "/races", undefined, token)).races[0].race.uuid;
const browser = await chromium.launch({ args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", `--use-file-for-fake-video-capture=${CLIP}`] });
const ctx = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: 412, height: 915 } });
await ctx.addInitScript((o) => { for (const [k, v] of Object.entries(o)) localStorage.setItem(k, v); }, JSON.parse(process.env.PREFS ?? "{}"));
const page = await ctx.newPage();
const errors = []; page.on("pageerror", (e) => errors.push(e.message));
await page.goto(`${APP}/account`); await page.fill('input[type=email], input[name="email"]', email); await page.fill('input[type=password]', password);
await page.getByRole("button", { name: "Sign in" }).last().click(); await page.waitForURL(/\/main/); await page.waitForTimeout(4000); await page.goto(`${APP}/main`);
await page.getByText("14 riders").first().waitFor({ timeout: 40_000 }); await page.waitForTimeout(1500);
await page.goto(`${APP}/race/${raceUuid}/heat/1`);
await page.getByTestId("camera-btn").click();
const f = page.frameLocator('[data-testid="camera-frame"]');
await f.locator("#eState[data-s=live]").waitFor({ timeout: 120_000 });
console.log("live");
for (let i = 0; i < 6; i++) { await page.waitForTimeout(10_000); console.log(i * 10 + 10, "s  detected", await f.locator("#eDet").innerText(), "registered", await f.locator("#eReg").innerText(), "last", await f.locator("#eLast").innerText(), "|", (await f.locator("#hud").textContent())?.replace(/\n/g, " ")); if (SHOTS && i === 2) await page.screenshot({ path: join(SHOTS, "5-real-clip.png") }); }
const riders = (await api("GET", `/races/${raceUuid}/snapshot`, undefined, token)).riders.filter((r) => r.lapsCounter > 0).map((r) => `${r.bibNumber}:${r.lapsCounter}`);
console.log("riders with laps:", riders.join(" ") || "none", errors.length ? "| page errors: " + errors.join(" | ") : "| no page errors");
await browser.close();
