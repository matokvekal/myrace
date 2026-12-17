#!/usr/bin/env node
/**
 * Every strategy on the same recorded dataset.
 *   node tests/evaluate.mjs [--engines v6-1536,v6-960,v5-1536] [--fresh] [--label name]
 * Step 1 (slow, once per engine): the real models run over every frame of every scenario, in Chromium; the
 * results are stored in reports/dataset/. Step 2 (seconds): bench/simulate.ts replays them on a virtual clock.
 */
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { chromium } from "@playwright/test";
import { root, startHarness } from "./harnessServer.mjs";

const arg = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`);
  return i < 0 ? fallback : process.argv[i + 1];
};
const ENGINES = { "v6-1536": ["v6-tiny", 1536], "v6-960": ["v6-tiny", 960], "v5-1536": ["v5-mobile-en", 1536], "v5-960": ["v5-mobile-en", 960], "digits-1536": ["digits-crnn", 1536] };
const engines = arg("engines", "v6-1536,v6-960,v5-1536").split(",");
const out = join(root, "reports/dataset");
mkdirSync(out, { recursive: true });

const viteNode = resolve(root, "../../node_modules/vite-node/vite-node.mjs");
const replay = (...args) => spawnSync(process.execPath, [viteNode, join(root, "bench/report.ts"), ...args], { cwd: root, stdio: ["ignore", "pipe", "inherit"], encoding: "utf8", env: { ...process.env, NODE_OPTIONS: "" } });

const names = JSON.parse(replay("--list").stdout);
const missing = engines.flatMap((e) => names.filter((n) => process.argv.includes("--fresh") || !existsSync(join(out, `${e}.${n}.json`))).map((n) => [e, n]));

if (missing.length) {
  const harness = await startHarness();
  const browser = await chromium.launch();
  try {
    for (const [engine, name] of missing) {
      // A new page per recording gives the models' memory back.
      const page = await browser.newPage();
      page.on("pageerror", (e) => console.error(e.message));
      await page.goto(`${harness.url}bench.html`);
      await page.waitForFunction(() => document.body.dataset.ready === "true");
      const data = await page.evaluate(([model, side, scenario]) => window.visionDump(model, side, scenario), [...ENGINES[engine], name]);
      writeFileSync(join(out, `${engine}.${name}.json`), JSON.stringify(data));
      console.log(`recorded ${engine} ${name}: ${data.frames.length} frames`);
      await page.close();
    }
  } finally {
    await browser.close();
    harness.stop();
  }
}

const result = replay("--engines", engines.join(","), "--label", arg("label", "strategies"));
process.stdout.write(result.stdout);
process.exit(result.status ?? 1);
