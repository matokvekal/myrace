/**
 * TV Connect load test, LOCAL ONLY (never production): N waiting TVs with open SSE connections
 * until the 120 s expiry. Needs `npm run build` and a test database (schema applied, *_test).
 *   TEST_DATABASE_URL=… node scripts/tv-load-test.mjs 100 500 1000
 */
import { spawn, execFileSync } from "node:child_process";
import http from "node:http";

const db = process.env.TEST_DATABASE_URL ?? "postgresql://commissaire_test:commissaire_test@127.0.0.1:55432/commissaire_test";
if (!/@127\.0\.0\.1:\d+\/\w+_test$/.test(db)) throw new Error("local *_test database only");
const PORT = 4199;
const base = `http://127.0.0.1:${PORT}/api/v1`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const env = {
  ...process.env, NODE_OPTIONS: "", NODE_ENV: "test", COMMISSAIRE_SKIP_DOTENV: "1", PORT: String(PORT), HOST: "127.0.0.1", DATABASE_URL: db,
  JWT_ACCESS_SECRET: "load-test-load-test-load-test-load-test", LOG_LEVEL: "silent", TV_CONNECT_ENABLED: "true",
  TV_MAX_PER_IP: "100000", TV_CREATE_RATE_LIMIT: "100000", // one machine plays every venue
};

/** Server process: CPU seconds, memory MB, established connections. */
function sample(pid) {
  const ps = `$p=Get-Process -Id ${pid}; $c=@(Get-NetTCPConnection -LocalPort ${PORT} -State Established -ErrorAction SilentlyContinue).Count; "$($p.CPU) $([int]($p.WorkingSet64/1MB)) $c"`;
  const [cpu, mb, conns] = execFileSync("powershell", ["-NoProfile", "-Command", ps]).toString().trim().split(" ").map(Number);
  return { cpu, mb, conns };
}
const timed = async (url, init) => {
  const t = performance.now();
  const r = await fetch(url, init);
  const body = await r.json();
  return { ms: performance.now() - t, status: r.status, body };
};
const p95 = (a) => Math.round([...a].sort((x, y) => x - y)[Math.floor(a.length * 0.95)] * 10) / 10;

for (const n of process.argv.slice(2).map(Number)) {
  const server = spawn("node", ["dist/server.js"], { env, stdio: "ignore" });
  try {
    for (let i = 0; i < 100 && !(await fetch(`${base}/health`).catch(() => null))?.ok; i++) await sleep(200);
    const idle = sample(server.pid);
    const create = [];
    let open = 0, expired = 0, pings = 0;
    const tokens = [];
    const started = Date.now();
    for (let i = 0; i < n; i += 25) {
      await Promise.all(Array.from({ length: Math.min(25, n - i) }, async () => {
        const made = await timed(`${base}/tv/sessions`, { method: "POST" });
        if (made.status !== 201) throw new Error(`create ${made.status}`);
        create.push(made.ms);
        tokens.push(made.body.token);
        http.get(`${base}/tv/sessions/${made.body.token}/events`, { agent: false }, (res) => {
          open++;
          res.on("data", (d) => {
            if (d.includes("event: expired")) expired++;
            if (d.includes(": ping")) pings++;
          });
          res.on("close", () => open--);
        });
      }));
    }
    const setupS = (Date.now() - started) / 1000;
    await sleep(5000);
    const full = sample(server.pid);
    const status = [];
    for (let i = 0; i < 200; i++) status.push((await timed(`${base}/tv/sessions/${tokens[i % n]}/status`)).ms);
    const capacity = n >= 1000 ? (await timed(`${base}/tv/sessions`, { method: "POST" })).status : "-";
    await sleep(60_000);
    const mid = sample(server.pid);
    await sleep(Math.max(0, 126_000 + setupS * 1000 - (Date.now() - started)));
    const end = sample(server.pid);
    const after = await timed(`${base}/tv/sessions/${tokens[0]}/status`);
    console.log(JSON.stringify({
      tvs: n, setupS, createP95ms: p95(create), statusP95ms: p95(status), idleMB: idle.mb, fullMB: full.mb, endMB: end.mb,
      cpuSetupS: +(full.cpu - idle.cpu).toFixed(1), cpuWaiting60sS: +(mid.cpu - full.cpu).toFixed(2),
      connsFull: full.conns, connsEnd: end.conns, sseOpenEnd: open, expiredEvents: expired, pings, capacityOver1000: capacity, firstAfter: after.body.status,
    }));
  } finally {
    server.kill();
    await sleep(1000);
  }
}
