import { test, expect, type Page } from "@playwright/test";

/**
 * TV Connect in the browser, with a MOCKED API (no server, no database): the pairing page
 * (public/tv/index.html), the 120 s expiry, polling fallback, and zero traffic afterwards; a
 * connected TV once its race is finished or unpublished; Watch on TV; /tv/pair without context.
 * Server side: server/test/tv-connect.test.ts and server/test/db/tv-connect.test.ts.
 */
const SERVER = process.env.E2E_SERVER_URL ?? "http://localhost:4999";
const APP = process.env.E2E_SERVER_APP ?? "http://localhost:3001";
test.use({ baseURL: process.env.E2E_BASE_URL ?? APP });

const TOKEN = "AAAAAAAAAAAAAAAAAAAAAA.BBBBBBBBBBBBBBBBBBBBBB";
const RACE_ID = "472d3fa0-d2cd-47bf-8d79-7cba480fd0fc";
const QR = "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7";

/** Every call to the TV API, after the page started. */
async function mockTv(page: Page, status: () => Record<string, unknown> = () => ({ status: "WAITING", code: "012345", codeExpiresInMs: 60_000, expiresInMs: 100_000 })) {
  const calls: string[] = [];
  // The pairing page is same-origin with its API.
  await page.route("**/api/v1/tv/**", (route) => {
    const path = new URL(route.request().url()).pathname;
    calls.push(path.split("/").pop()!);
    if (path.endsWith("/sessions")) return route.fulfill({ status: 201, json: { token: "t1", qr: QR, status: "WAITING", code: "012345", codeExpiresInMs: 60_000, expiresInMs: 120_000 } });
    if (path.endsWith("/status")) return route.fulfill({ json: status() });
    return route.fulfill({ status: 500, body: "no stream" }); // /events: SSE refused → polling
  });
  return calls;
}

test("TV: code and QR, polling fallback, expiry after two minutes, then silence", async ({ page }) => {
  await page.clock.install();
  const calls = await mockTv(page);
  await page.goto("/tv/index.html");
  await expect(page.getByTestId("tv-code")).toHaveText("012345"); // leading zero kept
  await expect(page.getByTestId("tv-qr")).toBeVisible();
  for (let i = 0; i < 4; i++) await page.clock.runFor(6_000);
  await expect.poll(() => calls.filter((c) => c === "status").length).toBeGreaterThan(1);
  expect(calls.filter((c) => c === "events").length).toBe(1);

  await page.clock.runFor(100_000);
  await expect(page.getByTestId("tv-message")).toHaveText("Connection expired");
  await expect(page.getByTestId("tv-refresh")).toBeVisible();
  const after = calls.length;
  await page.clock.runFor(60 * 60_000);
  await page.waitForTimeout(300);
  expect(calls.length).toBe(after); // nothing, and no new session
  expect(calls.filter((c) => c === "sessions").length).toBe(1);

  await page.getByTestId("tv-refresh").click();
  await expect.poll(() => calls.filter((c) => c === "sessions").length).toBe(2);
});

test("TV: once paired it opens the public TV view and stops asking", async ({ page }) => {
  const calls = await mockTv(page, () => ({ status: "PAIRED", expiresInMs: 90_000, url: `/share/${TOKEN}?view=tv&connected=1` }));
  await page.goto("/tv/index.html");
  await page.waitForURL(`**/share/${TOKEN}?view=tv&connected=1`, { timeout: 20_000 });
  expect(calls.filter((c) => c === "status").length).toBe(1);
});

const categories = [{ uuid: "c1", raceUuid: "r", name: "Elite", subCategory: null, laps: 3, startTime: "09:00", heat: 1, status: "finished", startedAt: 1, color: "#e53935", ignored: false, importOrder: 1 }];
const race = (status: string) => ({ uuid: RACE_ID, name: "Guest Cup", date: new Date().toISOString().slice(0, 10), time: "00:00", status, lastSeq: 5, raceType: "MTB" });

/** The public API of one race; `calls` counts every request to the server. */
async function mockPublic(page: Page, answer: () => { status: number; body: unknown }) {
  const calls: string[] = [];
  await page.route(`${SERVER}/api/v1/**`, (route) => {
    calls.push(new URL(route.request().url()).pathname);
    const { status, body } = answer();
    return route.fulfill({ status, json: body });
  });
  return calls;
}
const snapshot = (status: string, open: boolean) => ({ status: 200, body: { lastSeq: 5, serverTime: Date.now(), polling: { open, endsAt: null, intervalMs: 10_000 }, race: race(status), categories: status === "finished" ? categories : [{ ...categories[0], status: "running" }], riders: [], tvConnect: true } });

test("connected TV: a finished race is shown and nothing more is requested", async ({ page }) => {
  await page.clock.install();
  const calls = await mockPublic(page, () => snapshot("finished", false));
  await page.goto(`/share/${TOKEN}?view=tv&connected=1`);
  await expect(page.getByTestId("tv-view")).toBeVisible();
  await page.clock.runFor(1_000);
  const after = calls.length;
  for (let i = 0; i < 6; i++) await page.clock.runFor(10 * 60_000);
  await page.waitForTimeout(300);
  expect(calls.length).toBe(after);
});

test("connected TV: race unpublished or deleted → No active race, then silence", async ({ page }) => {
  await page.clock.install();
  let gone = false;
  const calls = await mockPublic(page, () => (gone ? { status: 404, body: { error: { code: "not_found", message: "x" } } } : snapshot("running", true)));
  await page.goto(`/share/${TOKEN}?view=tv&connected=1`);
  await expect(page.getByTestId("tv-view")).toBeVisible();
  gone = true;
  await page.clock.runFor(15_000);
  await expect(page.getByTestId("tv-no-race")).toContainText("See you at the next race!");
  await expect(page.getByRole("link", { name: "Connect to a race" })).toHaveAttribute("href", "/tv/index.html");
  const after = calls.length;
  for (let i = 0; i < 6; i++) await page.clock.runFor(10 * 60_000);
  await page.waitForTimeout(300);
  expect(calls.length).toBe(after);
});

test("spectator: Watch on TV sends only the race id and the code", async ({ page }) => {
  await page.route(`${SERVER}/api/v1/**`, (route) => route.fulfill({ json: snapshot("running", true).body }));
  let sent: unknown;
  await page.route(`${SERVER}/api/v1/tv/pair`, (route) => {
    if (route.request().method() !== "POST") return route.fulfill({ status: 204, headers: { "access-control-allow-origin": "*", "access-control-allow-headers": "content-type" } });
    sent = route.request().postDataJSON();
    return route.fulfill({ json: { ok: true }, headers: { "access-control-allow-origin": "*" } });
  });
  await page.goto(`/share/${TOKEN}?tab=race`);
  await page.getByTestId("watch-on-tv").click();
  await page.getByTestId("tv-code-input").fill("012345");
  await page.getByTestId("tv-connect-submit").click();
  await expect(page.getByTestId("tv-connect-success")).toBeVisible();
  expect(sent).toEqual({ raceId: RACE_ID, code: "012345" });
});

test("camera app without a race or an account goes to the homepage", async ({ page }) => {
  await page.goto("/tv/pair?t=abcdefghijklmnopqrstuvwx");
  await expect(page).toHaveURL(/\/$/);
});
