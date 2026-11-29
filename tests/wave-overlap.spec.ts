import { test, expect, type Page } from "@playwright/test";
import { finishWave, gotoRaceMode, loadDemoRace, openRaceView, racingBibWithLapsLeft, racingCard } from "./helpers";

/**
 * Overlapping waves. The default stays one wave at a time (see wave-start-blocked.spec.ts). When riders of
 * Wave 1 are still on course, the commissaire can start Wave 2 after an explicit confirmation: Wave 1's
 * riders are NOT closed, keep recording on Wave 1's Live screen, and each wave finishes on its own.
 * Demo race: Wave 1 is racing; Wave 2 is not checked in yet.
 */
const lapsOf = async (page: Page, bib: number) => Number(((await racingCard(page, bib).getAttribute("data-laps")) ?? "0/0").split("/")[0]);
const racingCount = (page: Page) => page.locator('[data-testid^="racing-rider-"]').count();

/** Wait until the Race page shows Wave 2 as running (its Finish action is there): the start has been written. */
async function waitWave2Started(page: Page) {
  const backdrop = page.getByTestId("sheet-backdrop");
  if (await backdrop.isVisible().catch(() => false)) await backdrop.click({ position: { x: 5, y: 5 } });
  if (!(await page.getByTestId("wave-act-finish-2").isVisible().catch(() => false))) await gotoRaceMode(page, "Race");
  await expect(page.getByTestId("wave-act-finish-2")).toBeVisible({ timeout: 15_000 });
}

async function openWave2StartScreen(page: Page) {
  await loadDemoRace(page);
  await gotoRaceMode(page, "Race");
  const backdrop = page.getByTestId("sheet-backdrop");
  if (await backdrop.isVisible().catch(() => false)) await backdrop.click({ position: { x: 5, y: 5 } });
  await page.getByTestId("timeline-wave-2").click();
  await page.getByTestId("checkin-check-all").click();
  await expect(page.getByTestId("checkin-check-all")).toHaveCount(0);
  await openRaceView(page, "Grid");
}

test.describe("Starting a wave alongside one that is still racing", () => {
  test("the default still blocks; 'start anyway' needs a second, explicit confirmation, and 'No' changes nothing", async ({ page }) => {
    await openWave2StartScreen(page);
    await page.getByTestId("start-all").first().click({ force: true });
    await expect(page.getByTestId("wave-blocked-text")).toHaveText("Wave 1 is still in progress. Please finish it before starting Wave 2.");
    await page.getByTestId("wave-overlap-start").click();
    await expect(page.getByTestId("wave-overlap-text")).toContainText("Wave 1 still has riders on course. Wave 2 will start alongside it");
    await page.getByTestId("wave-overlap-cancel").click();
    await expect(page.getByTestId("wave-blocked-text")).toBeVisible();
    await page.getByTestId("wave-blocked-back").click();

    await page.goto("/race/demo-race-99001/heat/2");
    await expect(page.locator('[data-testid^="racing-rider-"]')).toHaveCount(0); // Wave 2 did not start
  });

  test("a confirmed start: both waves run, Wave 1's riders stay on course and keep recording, each finishes alone", async ({ page }) => {
    await openWave2StartScreen(page);

    await test.step("confirm and start Wave 2", async () => {
      await page.getByTestId("start-all").first().click({ force: true });
      await page.getByTestId("wave-overlap-start").click();
      await page.getByTestId("wave-overlap-confirm").click();
      await expect(page.getByTestId("wave-blocked-notice")).toHaveCount(0);
      await waitWave2Started(page);
    });

    let wave1Racing = 0;
    await test.step("Wave 1 still has its riders on course (nobody was closed)", async () => {
      await page.goto("/race/demo-race-99001/heat/1");
      await expect.poll(() => racingCount(page), { timeout: 10_000 }).toBeGreaterThan(0);
      wave1Racing = await racingCount(page);
      await expect(page.getByTestId("live-other-wave-2")).toBeVisible(); // Wave 2 is racing: a link, not a replacement
    });

    await test.step("Wave 2 is racing too, with a link back to Wave 1", async () => {
      await page.goto("/race/demo-race-99001/heat/2");
      await expect.poll(() => racingCount(page), { timeout: 10_000 }).toBeGreaterThan(0);
      await expect(page.getByTestId("live-other-wave-1")).toContainText("Wave 1 is still racing");
      await page.getByTestId("live-other-wave-1").click();
      await expect(page).toHaveURL(/\/heat\/1$/);
    });

    await test.step("a Wave 1 rider's crossing is recorded on Wave 1 while Wave 2 runs", async () => {
      const bib = await racingBibWithLapsLeft(page, 2);
      const before = await lapsOf(page, bib);
      await racingCard(page, bib).click();
      await expect.poll(() => lapsOf(page, bib), { timeout: 5_000 }).toBe(before + 1);
    });

    await test.step("finishing Wave 1 leaves Wave 2 racing", async () => {
      await finishWave(page, 1);
      await page.goto("/race/demo-race-99001/heat/2");
      await expect.poll(() => racingCount(page), { timeout: 10_000 }).toBeGreaterThan(0);
      expect(wave1Racing).toBeGreaterThan(0);
    });
  });

  test("from the Race card: the confirmation carries into the Start sheet, then Start Now starts it", async ({ page }) => {
    await openWave2StartScreen(page);
    await page.getByTestId("start-all").first().click({ force: true });
    await page.getByTestId("wave-blocked-back").click(); // closes the sheet, back on the Race page
    await expect(page.getByTestId("wave-sheet")).toHaveCount(0);

    await page.getByTestId("wave-act-start-2").click();
    await expect(page.getByTestId("wave-blocked-notice")).toBeVisible();
    await page.getByTestId("wave-overlap-start").click();
    await page.getByTestId("wave-overlap-confirm").click();
    await expect(page.getByTestId("wave-sheet")).toBeVisible();
    await expect(page.getByTestId("other-wave-banner")).toContainText("will start alongside it");

    await page.getByTestId("start-all").first().click({ force: true }); // no second notice: already confirmed
    await expect(page.getByTestId("wave-blocked-notice")).toHaveCount(0);
    await waitWave2Started(page);
    await page.goto("/race/demo-race-99001/heat/2");
    await expect.poll(() => racingCount(page), { timeout: 10_000 }).toBeGreaterThan(0);
  });
});

