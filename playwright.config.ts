import { defineConfig, devices } from "@playwright/test";

if (process.env.COMMISSAIRE_TEST_UI_ONLY === "1") {
  const target = new URL(process.env.E2E_BASE_URL ?? "");
  const forbidden = ["E2E_API_URL", "MULTIUSER_API", "E2E_PG_URL", "DATABASE_URL", "TEST_DATABASE_URL", "COMMISSAIRE_DATABASE_URL", "MULTIUSER_E2E"];
  const configured = forbidden.filter((key) => process.env[key]);
  if (target.origin !== "https://test.commissaire.us" || configured.length) {
    throw new Error(`UI-only TEST runs require https://test.commissaire.us and no direct API/database test variables${configured.length ? ` (found: ${configured.join(", ")})` : ""}`);
  }
}

// Editors can attach a debugger to every Node child process (VS Code "auto attach"): drop it for test runs.
delete process.env.VSCODE_INSPECTOR_OPTIONS;
if (process.env.NODE_OPTIONS?.includes("js-debug")) delete process.env.NODE_OPTIONS;

/**
 * Playwright config for Commissaire E2E tests.
 * Boots the Vite dev server (port 3000) and drives the app in Chromium.
 */
// The server build's own port; E2E_SERVER_APP moves it when 3001 belongs to another program.
const serverApp = new URL(process.env.E2E_SERVER_APP ?? "http://localhost:3001");

export default defineConfig({
  testDir: "./tests",
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: 0,
  workers: 1,
  reporter: [["list"], ["html", { open: "never" }]],
  timeout: 60_000,
  expect: { timeout: 10_000 },
  use: {
    baseURL: process.env.E2E_BASE_URL ?? "http://localhost:3000",
    // Bound each action so a wrong selector fails in seconds instead of eating
    // the whole test timeout (the full-race spec runs for minutes).
    actionTimeout: 15_000,
    trace: "on-first-retry",
    screenshot: "only-on-failure",
    // The app registers a service worker; block it so tests always hit fresh code.
    serviceWorkers: "block",
  },
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"], viewport: { width: 1280, height: 900 } },
    },
  ],
  // E2E_BASE_URL points the suite at an already-deployed site, so no dev server.
  webServer: process.env.E2E_BASE_URL ? undefined : [
    {
      command: "npm run dev",
      url: "http://localhost:3000",
      // These specs expect the local app: ignore a developer's cloud settings (.env.development.local).
      env: { VITE_SERVER_URL: "", DEV_API_PROXY: "" },
      reuseExistingServer: !process.env.CI,
      timeout: 120_000,
    },
    {
      // tests/guest-share.spec.ts: the same app with a server URL configured (guest
      // routing only exists in server builds). That server's API is MOCKED by the spec
      // with page.route, so nothing has to listen on E2E_SERVER_URL.
      command: `npx vite --port ${serverApp.port} --strictPort`,
      url: serverApp.origin,
      reuseExistingServer: !process.env.CI,
      timeout: 120_000,
      env: { VITE_SERVER_URL: process.env.E2E_SERVER_URL ?? "http://localhost:4999", DEV_API_PROXY: "" }, // never a cloud proxy
    },
  ],
});
