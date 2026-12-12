import { test, expect, type Page } from "@playwright/test";

/**
 * 1.2.1-rc.8 (35d5c36) — the LIVE window is 24 h from the race start, READ-TIME only: once it is
 * over, a wave still "running" in the data no longer keeps the race LIVE. The public page must
 * stop polling, show NOT FINISHED instead of an active wave, and turn the LIVE indicator off.
 * (Approved results stay reachable — covered by the unit tests in share/__tests__.)
 *
 * Real browser, public API MOCKED (nothing on a server is touched). The control test uses the
 * same page for a race inside its window and shows it DOES poll, so "no polling" cannot pass by accident.
 */
const SERVER = process.env.E2E_SERVER_URL ?? "http://localhost:4999";
test.use({ baseURL: process.env.E2E_BASE_URL ?? process.env.E2E_SERVER_APP ?? "http://localhost:3001" });
const TOKEN = "AAAAAAAAAAAAAAAAAAAAAA.BBBBBBBBBBBBBBBBBBBBBB";
const POLL_MS = 10_000; // LIVE tab refresh interval while a wave runs
const WATCH_MS = POLL_MS + 3_000; // longer than one interval: a poll would have fired by now

const T0 = Date.now() - 40 * 60_000;
const iso = (min: number) => new Date(T0 + min * 60_000).toISOString();
const rider = (i: number) => ({
  uuid: `r${i}`, bibNumber: 100 + i, firstName: "Test", lastName: `R${100 + i}`, category: "Elite", subCategory: null, status: "standing",
  raceStatus: "running", lapsCounter: 1, timeArrive: iso(10 + i), elapsedTimeFromStart: null, position_category: 0,
  lapsDetails: [{ lap: 1, startTime: iso(0), endTime: iso(10 + i), lapTime: "" }],
});
const categories = [{ uuid: "c1", raceUuid: "r", name: "Elite", subCategory: null, laps: 5, startTime: "09:00", heat: 1, status: "running", startedAt: T0, color: "#e53935", ignored: false, importOrder: 1 }];
const daysAgo = (d: number) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jerusalem" }).format(new Date(Date.now() - d * 86_400_000));

/** Mocks the public API; returns counters of what the page asked for. `open` is what the server answers. */
async function mock(page: Page, raceDate: string, open: boolean) {
  const calls = { race: 0, changes: 0 };
  const polling = { open, endsAt: open ? Date.now() + 3_600_000 : Date.now() - 3_600_000, intervalMs: POLL_MS };
  await page.route(`${SERVER}/api/v1/**`, (r) => r.fulfill({ status: 401, json: { error: { code: "unauthorized" } } }));
  await page.route(`${SERVER}/api/v1/public/races/${TOKEN}`, (r) => {
    calls.race++;
    return r.fulfill({ json: { lastSeq: 5, serverTime: Date.now(), polling, race: { uuid: "R", name: "Window Cup", date: raceDate, time: "09:00", location: "Ben Shemen", status: "running", lastSeq: 5 }, categories, riders: [rider(0), rider(1), rider(2)] } });
  });
  await page.route(`${SERVER}/api/v1/public/races/${TOKEN}/changes*`, (r) => {
    calls.changes++;
    if (!open) return r.fulfill({ status: 410, json: { error: { code: "polling_closed", message: "Live updates for this race have ended" } } });
    return r.fulfill({ json: { lastSeq: 5 + calls.changes, serverTime: Date.now(), polling, unchanged: true } });
  });
  return calls;
}

for (const vp of [{ name: "PC", width: 1280, height: 860 }, { name: "phone", width: 390, height: 844 }]) {
  test.describe(`LIVE window (${vp.name})`, () => {
    test.use({ viewport: { width: vp.width, height: vp.height } });

    test("an expired race (5 days ago, wave still running) stops LIVE polling and shows NOT FINISHED", async ({ page }) => {
      test.setTimeout(60_000);
      const calls = await mock(page, daysAgo(5), false);

      // RACE tab: the wave left running is NOT FINISHED, no active-wave strip, LIVE indicator off.
      await page.goto(`/share/${TOKEN}?tab=race`);
      await expect(page.getByTestId("share-wave").first()).toBeVisible();
      await expect(page.getByTestId("share-wave").first()).toHaveAttribute("data-wave-state", "unfinished");
      await expect(page.getByTestId("share-wave").first()).toContainText(/NOT FINISHED/);
      await expect(page.getByTestId("share-active-wave")).toHaveCount(0);
      await expect(page.getByTestId("share-live-state")).toHaveAttribute("data-live", "off");

      // LIVE tab: no active wave any more (the data still says "running"), and nothing is polled
      // for longer than one full interval.
      await page.goto(`/share/${TOKEN}?tab=live`);
      await expect(page.getByRole("heading", { name: "No Active Wave" })).toBeVisible();
      await expect(page.getByTestId("live-row")).toHaveCount(0);
      await expect(page.getByTestId("share-live-state")).toHaveAttribute("data-live", "off");
      const racesBefore = calls.race;
      await page.waitForTimeout(WATCH_MS);
      expect(calls.changes, "no /changes poll for an expired race").toBe(0);
      expect(calls.race, "no extra full reload of the race either").toBe(racesBefore);
    });

    test("control: a race inside its 24 h window DOES poll on LIVE (so the test above can fail)", async ({ page }) => {
      test.setTimeout(60_000);
      const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jerusalem" }).format(new Date());
      const calls = await mock(page, today, true);
      await page.goto(`/share/${TOKEN}?tab=live`);
      await expect(page.getByTestId("live-row")).toHaveCount(3);
      await expect(page.getByTestId("share-live-state")).toHaveAttribute("data-live", "on");
      await expect.poll(() => calls.changes, { timeout: WATCH_MS + 2_000 }).toBeGreaterThanOrEqual(1);
    });
  });
}
