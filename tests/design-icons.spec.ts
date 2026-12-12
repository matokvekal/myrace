import { test, expect, type Page } from "@playwright/test";

/**
 * Race TV design icons (TASK-024) in a real browser: the public
 * API is MOCKED (same setup as guest-share.spec.ts), nothing on a server is touched.
 * Design is independent of AUTO, layout and theme.
 */
const SERVER = process.env.E2E_SERVER_URL ?? "http://localhost:4999";
test.use({ baseURL: process.env.E2E_BASE_URL ?? process.env.E2E_SERVER_APP ?? "http://localhost:3001" });
const TOKEN = "AAAAAAAAAAAAAAAAAAAAAA.BBBBBBBBBBBBBBBBBBBBBB";

const T0 = Date.now() - 40 * 60_000;
const iso = (min: number) => new Date(T0 + min * 60_000).toISOString();
const rider = (uuid: string, bib: number, mins: number[], over: Record<string, unknown> = {}) => ({
  uuid, bibNumber: bib, firstName: "Test", lastName: `R${bib}`, category: "Elite", subCategory: null, status: "standing", raceStatus: "running",
  lapsCounter: mins.length, timeArrive: mins.length ? iso(mins[mins.length - 1]) : null, elapsedTimeFromStart: null, position_category: 0,
  lapsDetails: mins.map((m, i) => ({ lap: i + 1, startTime: iso(i ? mins[i - 1] : 0), endTime: iso(m), lapTime: "" })),
  ...over,
});
const field = () => Array.from({ length: 8 }, (_, i) => rider(`r${i}`, 100 + i, [10, 20 + i / 10]));
const categories = [{ uuid: "c1", raceUuid: "r", name: "Elite", subCategory: null, laps: 5, startTime: "09:00", heat: 1, status: "running", startedAt: T0, color: "#e53935", ignored: false, importOrder: 1 }];
const polling = { open: true, endsAt: Date.now() + 3_600_000, intervalMs: 10_000 };

async function mock(page: Page, updates: unknown[][], raceOver: Record<string, unknown> = {}) {
  let n = 0;
  await page.route(`${SERVER}/api/v1/**`, (r) => r.fulfill({ status: 401, json: { error: { code: "unauthorized" } } }));
  await page.route(`${SERVER}/api/v1/public/races/${TOKEN}`, (r) =>
    r.fulfill({ json: { lastSeq: 5, serverTime: Date.now(), polling, race: { uuid: "R", name: "Motion Cup", date: new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jerusalem" }).format(new Date()), time: "00:00", location: "Ben Shemen", status: "running", lastSeq: 5, ...raceOver }, categories, riders: field() } }));
  await page.route(`${SERVER}/api/v1/public/races/${TOKEN}/changes*`, (r) => {
    const riders = updates[n++];
    return r.fulfill({ json: riders ? { lastSeq: 5 + n, serverTime: Date.now(), polling, riders } : { lastSeq: 5 + n, serverTime: Date.now(), polling, unchanged: true } });
  });
}


for (const layout of ["classic", "modern"]) {
  test(`Race TV (${layout}): design icons switch at once, AUTO is untouched, choice survives reload`, async ({ page }) => {
    test.setTimeout(60_000);
    await page.setViewportSize({ width: 1920, height: 1080 });
    await mock(page, []);
    await page.addInitScript(() => { if (!sessionStorage.getItem("seeded")) { sessionStorage.setItem("seeded", "1"); localStorage.removeItem("commissaire.tvSettings.v1"); } });
    await page.goto(`/share/${TOKEN}?view=tv&layout=${layout}`);
    await expect(page.getByTestId("tv-view")).toBeVisible();
    await page.mouse.move(400, 300); // wake the auto-hiding bar
    const html = page.locator("html");
    await expect(html).toHaveAttribute("data-tv-design", "current");
    await expect(page.getByTestId("tv-design-current")).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByTestId("tv-tab-auto")).toHaveAttribute("aria-pressed", "true");
    for (const d of ["holo", "vegas", "galactic", "current"]) {
      await page.mouse.move(420, 320);
      await page.getByTestId(`tv-design-${d}`).click();
      await expect(html).toHaveAttribute("data-tv-design", d);
      await expect(page.getByTestId(`tv-design-${d}`)).toHaveAttribute("aria-pressed", "true");
      await expect(page.getByTestId("tv-tab-auto")).toHaveAttribute("aria-pressed", "true"); // AUTO never changes with the design
      await expect(page.getByTestId("tv-view")).toHaveAttribute("data-layout", layout);
    }
    await page.getByTestId("tv-design-vegas").click();
    await page.reload();
    await expect(html).toHaveAttribute("data-tv-design", "vegas");
    await page.getByTestId("tv-tab-live").click({ force: true });
    await expect(html).toHaveAttribute("data-tv-design", "vegas"); // picking a view keeps the design
  });
}

