import { test, expect, type Page } from "@playwright/test";

/**
 * Race TV automatic mode in a real browser: a tab-less TV link rotates its scenes by itself (preview speed `tvspeed`),
 * a link with `tab=` stays a single view, and `theme=` swaps the look. Public API MOCKED; no server data is touched.
 */
const SERVER = process.env.E2E_SERVER_URL ?? "http://localhost:4999";
test.use({ baseURL: process.env.E2E_BASE_URL ?? process.env.E2E_SERVER_APP ?? "http://localhost:3001", viewport: { width: 1280, height: 720 } });
const TOKEN = "AAAAAAAAAAAAAAAAAAAAAA.BBBBBBBBBBBBBBBBBBBBBB";
const T0 = Date.now() - 40 * 60_000;
const iso = (min: number) => new Date(T0 + min * 60_000).toISOString();
const riders = Array.from({ length: 6 }, (_, i) => ({
  uuid: `r${i}`, bibNumber: 100 + i, firstName: "Test", lastName: `R${i}`, category: "Elite", subCategory: null, status: "standing", raceStatus: "running",
  lapsCounter: 1, timeArrive: iso(10), elapsedTimeFromStart: null, position_category: 0,
  lapsDetails: [{ lap: 1, startTime: iso(0), endTime: iso(10 + i / 10), lapTime: "" }],
}));
const categories = [
  { uuid: "c1", raceUuid: "r", name: "Elite", subCategory: null, laps: 5, startTime: "09:00", heat: 1, status: "running", startedAt: T0, color: "#e53935", ignored: false, importOrder: 1 },
  { uuid: "c2", raceUuid: "r", name: "Juniors", subCategory: null, laps: 3, startTime: "11:00", heat: 2, status: "upcoming", startedAt: null, color: "#1e88e5", ignored: false, importOrder: 2 },
];
const polling = { open: true, endsAt: Date.now() + 3_600_000, intervalMs: 10_000 };

async function mock(page: Page) {
  await page.route(`${SERVER}/api/v1/**`, (r) => r.fulfill({ status: 401, json: { error: { code: "unauthorized" } } }));
  await page.route(`${SERVER}/api/v1/public/races/${TOKEN}`, (r) =>
    r.fulfill({ json: { lastSeq: 5, serverTime: Date.now(), polling, race: { uuid: "R", name: "Auto Cup", date: new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jerusalem" }).format(new Date()), time: "00:00", location: "Ben Shemen", status: "running", lastSeq: 5 }, categories, riders } }));
  await page.route(`${SERVER}/api/v1/public/races/${TOKEN}/changes*`, (r) => r.fulfill({ json: { lastSeq: 5, serverTime: Date.now(), polling, unchanged: true } }));
}

test.describe("Race TV auto mode", () => {
  test("a tab-less TV link rotates scenes by itself and never goes empty", async ({ page }) => {
    await mock(page);
    await page.goto(`/share/${TOKEN}?view=tv&tvspeed=30`);
    const auto = page.getByTestId("tv-auto");
    await expect(auto).toBeVisible();
    await expect(page.getByTestId("tv-view")).toHaveAttribute("data-tab", "auto");
    const seen = new Set<string>();
    const deadline = Date.now() + 15_000;
    while (Date.now() < deadline && seen.size < 2) {
      seen.add((await auto.getAttribute("data-scene")) ?? "");
      await page.waitForTimeout(150);
    }
    expect(seen.size).toBeGreaterThanOrEqual(2);
    expect(seen.has("")).toBe(false);
  });

  test("a link with a tab stays a single view; Auto button returns to rotation; theme param applies", async ({ page }) => {
    await mock(page);
    await page.goto(`/share/${TOKEN}?view=tv&tab=live&theme=night`);
    await expect(page.getByTestId("tv-view")).toHaveAttribute("data-tab", "live");
    await expect(page.getByTestId("tv-view")).toHaveAttribute("data-theme", "night");
    await expect(page.getByTestId("tv-auto")).toHaveCount(0);
    await page.mouse.move(400, 300);
    await page.mouse.move(420, 320);
    await page.getByTestId("tv-tab-auto").click();
    await expect(page.getByTestId("tv-auto")).toHaveCount(1);
    await expect(page.getByTestId("tv-view")).toHaveAttribute("data-tab", "auto");
  });
});
