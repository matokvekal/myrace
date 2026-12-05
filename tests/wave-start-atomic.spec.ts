import { test, expect, type Page } from "@playwright/test";
import { gotoRaceMode, loadDemoRace, openRaceView, tapStart } from "./helpers";

/**
 * TASK-016: a reload (or a closed app) during GO must leave the start group either not started or fully started.
 * Before the fix the categories were saved first and the riders last: a reload in between left a "running"
 * category with nobody on course. Demo race: Wave 1 is racing, so Wave 2 starts alongside it (overlap).
 */
const RACE = "demo-race-99001";

async function wave2ReadyToStart(page: Page) {
  await loadDemoRace(page);
  await gotoRaceMode(page, "Race");
  const backdrop = page.getByTestId("sheet-backdrop");
  if (await backdrop.isVisible().catch(() => false)) await backdrop.click({ position: { x: 5, y: 5 } });
  await page.getByTestId("timeline-wave-2").click();
  await page.getByTestId("checkin-check-all").click();
  await expect(page.getByTestId("checkin-check-all")).toHaveCount(0);
  await openRaceView(page, "Grid");
}

/** What the device has saved, by wave. */
function saved(page: Page) {
  return page.evaluate(async (raceUuid) => {
    const db = await new Promise<IDBDatabase>((resolve) => {
      const open = indexedDB.open("commissireDb");
      open.onsuccess = () => resolve(open.result);
    });
    const all = (store: string) =>
      new Promise<Record<string, any>[]>((resolve) => {
        const request = db.transaction(store).objectStore(store).getAll();
        request.onsuccess = () => resolve(request.result);
      });
    const cats = (await all("categories")).filter((c) => c.raceUuid === raceUuid);
    const riders = (await all("riders")).filter((r) => r.raceUuid === raceUuid);
    db.close();
    const wave = (n: number) => {
      const own = cats.filter((c) => c.heat === n);
      return own.map((c) => {
        const inCategory = riders.filter(
          (r) => r.category === c.name && (r.subCategory ?? null) === (c.subCategory ?? null) && r.status !== "DNS",
        );
        return {
          running: c.status === "running",
          riders: inCategory.length,
          onCourse: inCategory.filter((r) => r.raceStatus === "running" && !!r.timeStartRace).length,
        };
      });
    };
    return { wave1: wave(1), wave2: wave(2) };
  }, RACE);
}

/** Every category is either not started with nobody on course, or running with all its riders on course. */
function expectConsistent(categories: { running: boolean; riders: number; onCourse: number }[]) {
  for (const c of categories) expect(c.onCourse, JSON.stringify(categories)).toBe(c.running ? c.riders : 0);
}

const startedCount = (categories: { running: boolean }[]) => categories.filter((c) => c.running).length;

/** Confirms the overlapping start and reloads: `after` ms later, or the moment the Race page shows the wave running. */
async function startAndReload(page: Page, after: number | "when-shown") {
  await tapStart(page);
  await page.getByTestId("wave-overlap-start").click();
  await expect(page.getByTestId("wave-overlap-confirm")).toBeVisible();
  const reloaded = page.waitForEvent("load");
  await page.evaluate((delay) => {
    const confirm = document.querySelector<HTMLElement>('[data-testid="wave-overlap-confirm"]')!;
    if (delay === "when-shown") {
      // The sheet shows the group as started as soon as the screen knows: reload in that same instant.
      new MutationObserver(() => {
        if (document.querySelector('[data-start-state="started"]')) location.reload();
      }).observe(document.body, { childList: true, subtree: true, attributes: true });
    }
    confirm.click();
    if (delay !== "when-shown") setTimeout(() => location.reload(), delay);
  }, after);
  await reloaded;
}

test.describe("Reload during GO", () => {
  test("the moment the start is shown, it is already saved in full", async ({ page }) => {
    await wave2ReadyToStart(page);
    const before = await saved(page);
    await startAndReload(page, "when-shown");

    const after = await saved(page);
    expectConsistent(after.wave2);
    expect(startedCount(after.wave2)).toBeGreaterThan(0);
    expect(after.wave1).toEqual(before.wave1); // the overlapped wave is untouched

    await page.goto(`/race/${RACE}/heat/2`);
    const onCourse = after.wave2.reduce((n, c) => n + c.onCourse, 0);
    await expect(page.locator('[data-testid^="racing-rider-"]')).toHaveCount(onCourse);
  });

  for (const delay of [0, 2, 5, 10, 20, 40, 80]) {
    test(`reload ${delay} ms after GO: not started or fully started`, async ({ page }) => {
      await wave2ReadyToStart(page);
      const before = await saved(page);
      await startAndReload(page, delay);
      await page.waitForLoadState("networkidle");

      const after = await saved(page);
      expectConsistent(after.wave2);
      expect(after.wave1).toEqual(before.wave1);
    });
  }

  test("with no network, GO is saved in full and survives a reload once back online", async ({ page, context }) => {
    await wave2ReadyToStart(page);
    await context.setOffline(true);
    await tapStart(page);
    await page.getByTestId("wave-overlap-start").click();
    await page.getByTestId("wave-overlap-confirm").click();
    await expect.poll(async () => startedCount((await saved(page)).wave2), { timeout: 10_000 }).toBeGreaterThan(0);
    expectConsistent((await saved(page)).wave2);

    await context.setOffline(false);
    await page.reload();
    expectConsistent((await saved(page)).wave2);
    expect(startedCount((await saved(page)).wave2)).toBeGreaterThan(0);
  });
});
