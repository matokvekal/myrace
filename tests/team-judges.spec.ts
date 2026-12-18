import { test, expect } from "@playwright/test";
import { APP, SHARED, mockCloud } from "./mockCloud";
import { gotoRaceMode } from "./helpers";

/** TASK-029 client on the mocked server: statuses, Add Judges, history, Share Invitation, Restore. */
test("TEAM: add judges, statuses, history, share invitation, restore", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mockCloud(page);
  await page.addInitScript(() => { (navigator as any).share = async (d: unknown) => { (window as any).__shared = d; }; });
  await page.goto(`${APP}/race/${SHARED}`);
  await gotoRaceMode(page, "Race");
  const backdrop = page.getByTestId("sheet-backdrop");
  if (await backdrop.isVisible()) await backdrop.click({ position: { x: 5, y: 5 } });
  await page.getByTestId("schedule-manage").click();
  await page.getByTestId("schedule-manage-team").click();
  await page.getByTestId("add-judges").waitFor();
  for (const st of ["pending", "joined", "synced", "removed"]) await expect(page.getByTestId(`judge-status-${st}`)).toHaveCount(1);

  await page.getByTestId("add-judges").click();
  await page.getByTestId("add-judges-tab-manual").click();
  await page.getByTestId("add-judges-name").fill("Pat Green");
  await page.getByTestId("add-judges-email").fill("pat@test.invalid");
  await page.getByTestId("add-judges-start").check();
  await page.getByTestId("add-judges-save").click();
  await expect(page.getByTestId("team-pending")).toHaveCount(2);

  await page.getByTestId("judge-name").first().click();
  await expect(page.getByTestId("judge-history-race")).toContainText("Participated");
  await page.getByTestId("judge-history-close").click();

  await page.getByTestId("judge-share-invitation").first().click();
  await expect.poll(() => page.evaluate(() => (window as any).__shared?.url)).toContain("/invite/");

  await page.getByTestId("judge-restore").click();
  await expect(page.getByTestId("team-removed")).toHaveCount(0);
});
