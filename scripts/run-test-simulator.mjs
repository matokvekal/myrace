#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import { chromium } from "@playwright/test";

const baseURL = process.env.TEST_BASE_URL;
const forbidden = [
  "E2E_API_URL",
  "MULTIUSER_API",
  "E2E_PG_URL",
  "DATABASE_URL",
  "TEST_DATABASE_URL",
  "COMMISSAIRE_DATABASE_URL",
  "MULTIUSER_E2E",
];

function refuse(reason) {
  console.error(`Refusing to start the TEST simulator: ${reason}`);
  process.exit(2);
}

if (!baseURL) refuse("set TEST_BASE_URL to https://test.commissaire.us");
let target;
try {
  target = new URL(baseURL);
} catch {
  refuse("TEST_BASE_URL is not a valid URL");
}
if (target.origin !== "https://test.commissaire.us" || target.pathname !== "/" || target.search || target.hash) {
  refuse("the only allowed target is https://test.commissaire.us/");
}
const present = forbidden.filter((key) => process.env[key]);
if (present.length) refuse(`direct API/database variables are forbidden (${present.join(", ")})`);
if (process.argv.slice(2).some((arg) => arg === "--config" || arg === "-c" || arg.startsWith("--config="))) {
  refuse("a custom Playwright config is not allowed");
}

const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  const appResponse = await page.goto(target.href, { waitUntil: "domcontentloaded", timeout: 20_000 });
  if (!appResponse?.ok() || new URL(page.url()).origin !== target.origin) {
    refuse("the TEST frontend did not respond at the expected origin");
  }
  if (await page.locator('meta[name="commissaire-environment"]').getAttribute("content") !== "test") {
    refuse("frontend does not identify itself as TEST; deploy a TEST build");
  }

  // This is a read-only readiness probe performed in the Playwright browser; test actions still use only the app UI.
  const healthResponse = await page.goto(new URL("/api/v1/health", target).href, { waitUntil: "domcontentloaded", timeout: 20_000 });
  if (!healthResponse?.ok() || new URL(page.url()).origin !== target.origin) {
    refuse("the TEST backend health endpoint did not respond through the TEST origin");
  }
  let health;
  try {
    health = await healthResponse.json();
  } catch {
    refuse("the TEST backend health response was not JSON");
  }
  if (health?.ok !== true || health?.environment !== "test") {
    refuse("the backend did not positively identify as TEST");
  }
} finally {
  await browser.close();
}

const childEnv = { ...process.env, COMMISSAIRE_TEST_UI_ONLY: "1", E2E_BASE_URL: target.origin };
for (const key of forbidden) delete childEnv[key];
const result = spawnSync("npx", ["playwright", "test", ...process.argv.slice(2)], {
  cwd: process.cwd(),
  env: childEnv,
  stdio: "inherit",
  shell: process.platform === "win32",
  windowsHide: true,
});
if (result.error) {
  console.error(`Could not start Playwright: ${result.error.message}`);
  process.exit(1);
}
process.exit(result.status ?? 1);
