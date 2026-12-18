#!/usr/bin/env node
/**
 * The PRODUCTION packaging, end to end in a browser: the built app (dist/, from `npm run build`), a second API process with
 * VISION_ASSETS_DIR pointing at the unpacked vision-assets archive, and the beta stack's database (`npm run vision:stack` must be up).
 * Proves: the camera page loads from dist/vision-camera, its models come only through a ticket path of the API, a regular user (no
 * administrator) gets no ticket and no files, nothing VISION loads before the camera is opened, and the engine starts from those files.
 *
 *   node plugins/vision/tests/prod-package.mjs <vision-assets-*.tar.gz>
 */
import { spawn, execFileSync } from "node:child_process";
import { createReadStream, existsSync, mkdtempSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { createServer, request } from "node:http";
import { tmpdir } from "node:os";
import { extname, join, resolve } from "node:path";
import { chromium } from "@playwright/test";

const archive = resolve(process.argv[2] ?? "");
if (!existsSync(archive)) { console.error("usage: prod-package.mjs <vision-assets archive>"); process.exit(1); }
const repo = resolve(import.meta.dirname, "../../..");
const dist = join(repo, "dist");
const login = readFileSync(join(repo, "server/.pgdata/vision-beta/login.txt"), "utf8");
const email = /email: (.*)/.exec(login)[1], password = /password: (.*)/.exec(login)[1];
const API_PORT = 4201, WEB_PORT = 4310;
const results = [];
const check = (name, ok, extra = "") => { results.push(ok); console.log(`${ok ? "PASS" : "FAIL"}  ${name}${extra ? "  " + extra : ""}`); };

const work = mkdtempSync(join(tmpdir(), "vision-prod-"));
execFileSync("tar", ["-C", work, "-xzf", "-"], { input: readFileSync(archive) });
const assetsDir = join(work, "vision-assets");

const apiProc = spawn(process.execPath, ["dist/server.js"], { cwd: join(repo, "server"), stdio: "ignore", env: { ...process.env, NODE_ENV: "test", COMMISSAIRE_SKIP_DOTENV: "1", DATABASE_URL: "postgresql://commissaire_test@127.0.0.1:55441/commissaire_vision_beta_test", JWT_ACCESS_SECRET: "p".repeat(40), MAIL_TRANSPORT: "log", SMS_ENABLED: "false", AUTH_RATE_LIMIT: "100000", PORT: String(API_PORT), HOST: "127.0.0.1", VISION_ENABLED: "1", VISION_ASSETS_DIR: assetsDir } });
const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png", ".ico": "image/x-icon", ".woff2": "font/woff2", ".webmanifest": "application/manifest+json" };
const web = createServer((req, res) => {
  const url = new URL(req.url, "http://x");
  if (url.pathname.startsWith("/api/")) {
    const p = request({ host: "127.0.0.1", port: API_PORT, path: req.url, method: req.method, headers: req.headers }, (r) => { res.writeHead(r.statusCode, r.headers); r.pipe(res); });
    req.pipe(p); p.on("error", () => { res.writeHead(502); res.end(); }); return;
  }
  let f = join(dist, decodeURIComponent(url.pathname));
  if (!f.startsWith(dist)) { res.writeHead(403); res.end(); return; }
  if (existsSync(f) && statSync(f).isDirectory()) f = join(f, "index.html");
  if (!existsSync(f)) f = join(dist, "index.html"); // single-page fallback, like nginx
  res.writeHead(200, { "content-type": types[extname(f)] ?? "application/octet-stream" });
  createReadStream(f).pipe(res);
}).listen(WEB_PORT, "127.0.0.1");

const API = `http://127.0.0.1:${API_PORT}/api/v1`;
const call = async (m, path, body, token) => { const r = await fetch(API + path, { method: m, headers: { "content-type": "application/json", ...(token ? { authorization: "Bearer " + token } : {}) }, body: body ? JSON.stringify(body) : undefined }); return { status: r.status, body: await r.json().catch(() => ({})) }; };
let browser;
try {
  for (let i = 0; i < 60; i++) { try { if ((await fetch(`${API}/health`)).ok) break; } catch { /* starting */ } await new Promise((r) => setTimeout(r, 1000)); }
  const s = (await call("POST", "/auth/login", { email, password })).body;
  check("owner signs in against the packaged API", !!s.accessToken);
  const ticket = await call("POST", "/vision/assets/ticket", undefined, s.accessToken);
  check("administrator gets a ticket", ticket.status === 200 && /^\/api\/v1\/vision\/assets\//.test(ticket.body.base ?? ""), ticket.body.version);
  const regular = (await call("POST", "/auth/register", { email: `regular${Date.now()}@example.test`, password: "Regular-pass-123", name: "Regular User", deviceId: "prod-package" })).body;
  if (regular.accessToken) {
    check("a regular signed-in user gets 404 for a ticket", (await call("POST", "/vision/assets/ticket", undefined, regular.accessToken)).status === 404);
  } else console.log("note: could not create a regular user:", JSON.stringify(regular).slice(0, 120));
  check("no ticket, no file: 404 without a session ticket", (await fetch(`http://127.0.0.1:${API_PORT}/api/v1/vision/assets/x/models/yolox-nano/inference.onnx`)).status === 404);

  browser = await chromium.launch({ args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream"] });
  const ctx = await browser.newContext({ viewport: { width: 412, height: 915 } });
  await ctx.grantPermissions(["camera"]).catch(() => undefined);
  const page = await ctx.newPage();
  const seen = [];
  page.on("request", (r) => seen.push(r.url()));
  const problems = [];
  page.on("pageerror", (e) => problems.push(e.message));
  await page.goto(`http://localhost:${WEB_PORT}/account`);
  await page.fill('input[type=email], input[name="email"]', email);
  await page.fill('input[type=password]', password);
  await page.getByRole("button", { name: "Sign in" }).last().click();
  await page.waitForURL(/\/main/, { timeout: 20_000 });
  await page.waitForTimeout(4000);
  await page.goto(`http://localhost:${WEB_PORT}/main`);
  await page.getByText("21 riders").first().waitFor({ timeout: 40_000 });
  const raceUuid = (await call("GET", "/races", undefined, s.accessToken)).body.races[0].race.uuid;
  await call("POST", `/races/${raceUuid}/actions`, { actions: [{ actionId: crypto.randomUUID(), raceUuid, type: "WaveStarted", payload: { heat: 1 }, deviceTime: new Date(Date.now() - 240_000).toISOString(), clockOffsetMs: 0, deviceId: "prod-package", protocolVersion: 1 }] }, s.accessToken);
  await page.goto(`http://localhost:${WEB_PORT}/race/${raceUuid}/heat/1`);
  await page.getByTestId("camera-btn").waitFor({ timeout: 20_000 });
  check("before CAMERA is pressed nothing of the camera page or the models was requested", !seen.some((u) => /vision-camera\/|\/vision\/assets\//.test(u)));
  await page.getByTestId("camera-btn").click();
  const frameEl = await page.getByTestId("camera-frame").waitFor({ timeout: 20_000 }).then(() => page.getByTestId("camera-frame"));
  const src = await frameEl.getAttribute("src");
  check("the camera page is the packaged one and carries a ticket path", /vision-camera\/index\.html\?embed=1&assets=%2Fapi%2Fv1%2Fvision%2Fassets%2F/.test(src ?? ""), (src ?? "").slice(0, 70));
  const frame = page.frameLocator('[data-testid="camera-frame"]');
  await frame.locator("body.embed").waitFor({ timeout: 30_000 });
  await page.waitForFunction(() => true);
  // the engine downloads detector + recognizer through the ticket path
  const deadline = Date.now() + 120_000;
  const modelHits = () => seen.filter((u) => /\/vision\/assets\/[^/]+\/models\/.+\.onnx$/.test(u));
  while (Date.now() < deadline && modelHits().length < 2) await new Promise((r) => setTimeout(r, 1000));
  check("models are fetched through the ticket path", modelHits().length >= 2, `${modelHits().length} model files`);
  check("no model or WASM is requested from anywhere else", !seen.some((u) => /\.onnx$/.test(u) && !/\/api\/v1\/vision\/assets\//.test(u)) && !seen.some((u) => /\.wasm$/.test(u) && !/\/api\/v1\/vision\/assets\//.test(u)));
  const bad = [];
  page.on("response", (r) => { if (/vision/.test(r.url()) && r.status() >= 400) bad.push(r.status() + " " + r.url()); });
  await new Promise((r) => setTimeout(r, 15_000));
  check("no VISION request failed", bad.length === 0, bad.slice(0, 3).join(" | "));
  check("no page error", problems.length === 0, problems.slice(0, 2).join(" | "));
} catch (e) {
  console.log("ERROR", e.message);
  results.push(false);
} finally {
  await browser?.close().catch(() => undefined);
  web.close();
  apiProc.kill();
  writeFileSync(join(work, "done"), "1");
}
console.log(results.every(Boolean) && results.length ? "ALL PASSED" : "SOME FAILED");
process.exit(results.every(Boolean) ? 0 : 1);
