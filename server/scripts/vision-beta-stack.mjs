#!/usr/bin/env node
/**
 * VISION private beta: the COMPLETE local environment for the owner's field test. Never production, never Docker.
 *
 *   cd server && npm run vision:stack              # PostgreSQL + API + the app over https on the LAN, Ctrl+C stops what this started
 *   npm run vision:stack -- --reset                # empty database, schema rebuilt, test race seeded again
 *   npm run vision:stack -- --no-build             # reuse server/dist
 *
 * 1. Its OWN local PostgreSQL cluster in server/.pgdata/vision-beta (127.0.0.1:55441, trust auth, loopback only). Binaries from
 *    VISION_PG_BIN or a PostgreSQL install found on this machine. The database name ends in _test: nothing here can reach production.
 * 2. The API on 127.0.0.1:4200 with VISION_ENABLED=1 (NODE_ENV=test, server/.env is never read, mail is logged, not sent).
 * 3. Seeds (once): the administrator mictavim@gmail.com (verified, platform administrator, random password written to
 *    server/.pgdata/vision-beta/login.txt), VISION switched on for that customer (3 cameras), and a test race with riders in 2 waves.
 * 4. The web app (Vite) on https://<this PC's LAN address>:3443 with the plugin's local certificate, /api proxied to the API.
 *    A phone must trust that certificate once (plugins/vision/docs/PHONE-TEST.md).
 */
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, openSync, readFileSync, readdirSync, unlinkSync, writeFileSync, createWriteStream } from "node:fs";
import net from "node:net";
import { networkInterfaces } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { randomBytes, randomUUID } from "node:crypto";
import pg from "pg";

const serverDir = join(dirname(fileURLToPath(import.meta.url)), "..");
const rootDir = join(serverDir, "..");
const args = new Set(process.argv.slice(2));
const home = join(serverDir, ".pgdata", "vision-beta");
const dataDir = join(home, "data");
const logDir = join(home, "logs");
mkdirSync(logDir, { recursive: true });
const DB_PORT = 55441, API_PORT = 4200, APP_PORT = 3443;
const DB = "commissaire_vision_beta_test";
const OWNER = "mictavim@gmail.com";
const exe = process.platform === "win32" ? ".exe" : "";

function pgBin() {
  const candidates = [process.env.VISION_PG_BIN, "E:/Program Files/postgress/bin", ...["18", "17", "16", "15"].map((v) => `C:/Program Files/PostgreSQL/${v}/bin`), "/usr/lib/postgresql/16/bin", "/usr/bin"].filter(Boolean);
  const found = candidates.find((d) => existsSync(join(d, `initdb${exe}`)));
  if (!found) { console.error("PostgreSQL binaries not found. Set VISION_PG_BIN to the folder holding initdb and pg_ctl."); process.exit(1); }
  return found;
}
const bin = pgBin();
const tool = (n) => join(bin, n + exe);
const sh = process.platform === "win32";
const children = [];
let startedDb = false, stopping = false;

// ---- 1. database cluster ----
if (args.has("--reset")) { spawnSync(tool("pg_ctl"), ["-D", dataDir, "stop", "-m", "fast"], { stdio: "ignore" }); spawnSync(process.platform === "win32" ? "cmd" : "rm", process.platform === "win32" ? ["/c", "rmdir", "/s", "/q", dataDir] : ["-rf", dataDir], { stdio: "ignore" }); }
if (!existsSync(join(dataDir, "PG_VERSION"))) {
  const r = spawnSync(tool("initdb"), ["-D", dataDir, "-U", "commissaire_test", "--auth=trust", "-E", "UTF8"], { stdio: "ignore" });
  if (r.status !== 0) { console.error("initdb failed"); process.exit(1); }
}
const url = (db) => `postgresql://commissaire_test@127.0.0.1:${DB_PORT}/${db}`;
const canConnect = async () => { const c = new pg.Client({ connectionString: url("postgres") }); try { await c.connect(); await c.end(); return true; } catch { return false; } };
if (!(await canConnect())) {
  // The server process itself, detached, its output in a log file: pg_ctl would wait on the server's own pipes.
  const out = openSync(join(logDir, "postgres.log"), "a");
  spawn(tool("postgres"), ["-D", dataDir, "-p", String(DB_PORT), "-c", "listen_addresses=127.0.0.1", "-c", "shared_buffers=64MB", "-c", "max_connections=60"], { stdio: ["ignore", out, out], detached: true, windowsHide: true }).unref();
  startedDb = true;
  for (let i = 0; i < 60 && !(await canConnect()); i++) await new Promise((r) => setTimeout(r, 500));
  if (!(await canConnect())) { console.error("PostgreSQL did not start, see " + join(logDir, "postgres.log")); process.exit(1); }
}
const u = new URL(url(DB));
if (!/_test$/.test(u.pathname.slice(1)) || u.hostname !== "127.0.0.1") throw new Error("refusing: not a local *_test database");
const adminClient = new pg.Client({ connectionString: url("postgres") });
await adminClient.connect();
if (!(await adminClient.query("SELECT 1 FROM pg_database WHERE datname = $1", [DB])).rowCount) await adminClient.query(`CREATE DATABASE ${DB}`);
await adminClient.end();
const db = new pg.Client({ connectionString: url(DB) });
await db.connect();
const hasSchema = (await db.query("SELECT to_regclass('public.races') AS t")).rows[0].t !== null;
if (!hasSchema) {
  for (const f of readdirSync(join(serverDir, "sql")).filter((f) => /^\d{3}-.+\.sql$/.test(f) && !f.startsWith("000-")).sort()) await db.query(readFileSync(join(serverDir, "sql", f), "utf8"));
  console.log("schema created");
}
await db.end();

// ---- 2. API ----
if (!args.has("--no-build") && spawnSync("npm", ["run", "build"], { cwd: serverDir, stdio: "inherit", shell: sh, windowsHide: true }).status !== 0) process.exit(1);
const start = (label, cmd, a, cwd, env) => {
  const log = createWriteStream(join(logDir, `${label}.log`));
  const p = spawn(cmd, a, { cwd, env: { ...process.env, ...env }, shell: sh, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
  p.stdout.pipe(log); p.stderr.pipe(log);
  p.on("exit", (code) => { console.log(`${label} exited (${code})`); if (!stopping) stop(1); });
  children.push(p);
  writeFileSync(join(home, "pids.json"), JSON.stringify({ children: children.map((c) => c.pid), database: startedDb }));
  return p;
};
for (const k of ["COMMISSAIRE_DATABASE_URL", "DATABASE_CA_CERT_FILE", "DATABASE_CA_CERT", "DATABASE_TLS_SERVERNAME", "TEST_DATABASE_ALLOW_REMOTE"]) delete process.env[k];
// The address a phone on the same Wi-Fi can reach: a real adapter (Wi-Fi / Ethernet), never a virtual one (Hyper-V, VirtualBox, WSL, Docker).
const real = Object.entries(networkInterfaces()).filter(([name]) => !/vethernet|virtualbox|vmware|wsl|docker|hyper-v|loopback|vbox|host-only|bluetooth/i.test(name.replace(/[^\x20-\x7e]/g, ""))).flatMap(([name, list]) => (list ?? []).filter((n) => n.family === "IPv4" && !n.internal).map((n) => ({ name, address: n.address })));
const wifi = real.find((n) => /wi-?fi|wlan|wireless/i.test(n.name));
const lan = process.env.VISION_LAN_IP ?? wifi?.address ?? real.find((n) => /^(192\.168\.(?!56\.|99\.)|10\.)/.test(n.address))?.address ?? real[0]?.address ?? "localhost";
start("api", "node", ["dist/server.js"], serverDir, {
  NODE_ENV: "test", COMMISSAIRE_SKIP_DOTENV: "1", DATABASE_URL: url(DB), JWT_ACCESS_SECRET: randomBytes(24).toString("hex"), MAIL_TRANSPORT: "log", SMS_ENABLED: "false",
  APP_URL: `https://${lan}:${APP_PORT}`, CORS_ORIGINS: `https://${lan}:${APP_PORT},https://localhost:${APP_PORT}`, AUTH_RATE_LIMIT: "100000", PORT: String(API_PORT), HOST: "127.0.0.1", LOG_LEVEL: "info", VISION_ENABLED: "1",
});
const api = (path, o = {}) => fetch(`http://127.0.0.1:${API_PORT}/api/v1${path}`, { ...o, headers: { "content-type": "application/json", ...(o.token ? { authorization: `Bearer ${o.token}` } : {}) }, body: o.body ? JSON.stringify(o.body) : undefined }).then(async (r) => ({ status: r.status, body: await r.json().catch(() => ({})) }));
for (let i = 0; i < 90; i++) { try { if ((await fetch(`http://127.0.0.1:${API_PORT}/api/v1/health`)).ok) break; } catch { /* not yet */ } await new Promise((r) => setTimeout(r, 1000)); }

// ---- 3. seed (once) ----
const loginFile = join(home, "login.txt");
if (!existsSync(loginFile)) {
  const password = randomBytes(9).toString("base64url");
  const reg = await api("/auth/register", { method: "POST", body: { email: OWNER, password, name: "VISION owner" } });
  if (reg.status !== 201) { console.error("could not create the owner account", reg.status, reg.body); stop(1); }
  const d = new pg.Client({ connectionString: url(DB) });
  await d.connect();
  await d.query(`UPDATE user_identities SET "emailVerified" = true WHERE "userId" = $1`, [reg.body.user.id]);
  await d.query(`INSERT INTO platform_admins ("userId", "grantedBy") VALUES ($1, $1) ON CONFLICT ("userId") DO UPDATE SET "revokedAt" = NULL`, [reg.body.user.id]);
  const token = reg.body.accessToken;
  const cats = [{ uuid: randomUUID(), name: "Wave1 Elite", heat: 1, laps: 5, startTime: "10:00" }, { uuid: randomUUID(), name: "Wave2 Masters", heat: 2, laps: 5, startTime: "10:10" }];
  const bibs = [[3, 5, 7, 12, 21, 120, 122, 1021, 60, 63, 65, 172, 776, 779, 780], [201, 202, 203, 204, 205, 206]];
  const riders = bibs.flatMap((list, w) => list.map((b) => ({ uuid: randomUUID(), firstName: "Rider", lastName: String(b), bibNumber: b, category: cats[w].name, heat: w + 1 })));
  const pub = await api("/races/publish", { method: "POST", token, body: { race: { name: "VISION beta test", date: new Date().toISOString().slice(0, 10), phone: "000-0000000" }, categories: cats, riders } });
  if (pub.status !== 201) { console.error("could not create the test race", pub.status, pub.body); stop(1); }
  const account = (await d.query(`SELECT "accountId" FROM races WHERE uuid = $1`, [pub.body.race.uuid])).rows[0].accountId;
  const ent = await api(`/admin/customers/${account}/entitlements`, { method: "PUT", token, body: { values: { "vision.enabled": true, "vision.maxCameras": 3 } } });
  if (ent.status !== 200) { console.error("could not enable VISION for the customer", ent.status, ent.body); stop(1); }
  await d.end();
  writeFileSync(loginFile, `email: ${OWNER}\npassword: ${password}\n(local throwaway database only; delete server/.pgdata/vision-beta to start over)\n`);
  console.log("seeded the owner, VISION for the customer, and the race 'VISION beta test'");
}

// ---- 4. app ----
const certKey = join(rootDir, "plugins", "vision", ".cert", "key.pem");
if (!existsSync(certKey)) console.warn("No plugins/vision/.cert: the app will use plain http (a phone camera needs https). See plugins/vision/docs/PHONE-TEST.md.");
start("app", "npx", ["vite", "--host", "0.0.0.0", "--strictPort"], rootDir, {
  VISION_HTTPS: "1", VISION_ISOLATE: process.env.VISION_ISOLATE ?? "1", VISION_QUICK_LOGIN_FILE: loginFile, VISION_QUICK_API: "http://127.0.0.1:4200/api/v1", VISION_APP_PORT: String(APP_PORT), VITE_SERVER_URL: "/", DEV_API_PROXY: `http://127.0.0.1:${API_PORT}`,
});
const portOpen = (port) => new Promise((ok) => { const c = net.connect(port, "127.0.0.1"); c.once("connect", () => { c.destroy(); ok(true); }); c.once("error", () => ok(false)); });
for (let i = 0; i < 90 && !(await portOpen(APP_PORT)); i++) await new Promise((r) => setTimeout(r, 1000));

function stop(code = 0) {
  stopping = true;
  for (const p of children) { if (sh) spawnSync("taskkill", ["/pid", String(p.pid), "/T", "/F"], { stdio: "ignore" }); else p.kill("SIGTERM"); }
  if (startedDb) spawnSync(tool("pg_ctl"), ["-D", dataDir, "stop", "-m", "fast"], { stdio: "ignore" });
  try { unlinkSync(join(home, "pids.json")); } catch { /* gone */ }
  process.exit(code);
}
process.on("SIGINT", () => stop(0));
process.on("SIGTERM", () => stop(0));
console.log(`\nVISION beta stack is up.\n  App (phone):  https://${lan}:${APP_PORT}/\n  App (this PC): https://localhost:${APP_PORT}/\n  One-tap sign-in (phone): https://${lan}:${APP_PORT}/vision-login\n  Login:        see ${loginFile}\n  Logs:         ${logDir}\nCtrl+C stops the API, the app and (if this run started it) the database.`);
