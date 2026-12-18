import { test, expect } from "@playwright/test";
import { APP, LOCAL, SHARED, mockCloud } from "./mockCloud";
import { gotoRaceMode } from "./helpers";

/** Phase 4 with a mocked server: Schedule's Manage menu, corrections, and a local report that follows its race up. */
test("Schedule → Manage opens the report, and its author can correct an entry", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mockCloud(page);
  await page.goto(`${APP}/race/${SHARED}`);
  await gotoRaceMode(page, "Race");
  const backdrop = page.getByTestId("sheet-backdrop");
  if (await backdrop.isVisible()) await backdrop.click({ position: { x: 5, y: 5 } });

  await page.getByTestId("schedule-manage").click();
  for (const key of ["riders", "team", "results", "organizer", "report"]) await expect(page.getByTestId(`schedule-manage-${key}`)).toBeInViewport();
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/schedule-manage.png` });
  await page.getByTestId("schedule-manage-organizer").click();
  await expect(page.getByTestId("checkin-changes")).toBeVisible();
  await page.getByRole("button", { name: "Close" }).click();
  await page.getByTestId("schedule-manage").click();
  await page.getByTestId("schedule-manage-report").click();
  await page.waitForURL(/\/report$/);

  // Another official's entry cannot be corrected; my own can.
  await expect(page.getByTestId("report-entry")).toHaveCount(1);
  await expect(page.getByTestId("report-edit")).toHaveCount(0);
  await page.getByTestId("report-body").fill("Wrong turn");
  await page.getByTestId("report-save").click();
  await page.getByTestId("report-edit").click();
  await page.getByTestId("report-edit-body").fill("Wrong turn at the gate");
  await page.getByTestId("report-edit-save").click();
  await expect(page.getByTestId("report-history")).toContainText("earlier versions");
  await page.getByTestId("report-history").locator("summary").click();
  await expect(page.getByTestId("report-history")).toContainText("Wrong turn");
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/report-corrected.png`, fullPage: true });
});

test("a report written on a local race reaches the server when the race is uploaded", async ({ page }) => {
  const server = await mockCloud(page);
  await page.goto(`${APP}/race/${LOCAL}/report`);
  await page.getByTestId("report-body").fill("Marshal missing");
  await page.getByTestId("report-save").click();
  await page.getByTestId("report-edit").click();
  await page.getByTestId("report-edit-body").fill("Marshal missing at km 3");
  await page.getByTestId("report-edit-save").click();
  await page.getByTestId("report-include").check();
  expect(Object.values(server.reports).flat()).toHaveLength(1); // only the seeded shared-race entry

  await page.goto(`${APP}/race/${LOCAL}`);
  await page.getByRole("button", { name: "Info", exact: true }).click();
  await page.getByRole("button", { name: "Save to server" }).click();
  await expect.poll(() => server.published).toEqual(["Local Review Race"]);
  await expect
    .poll(() => Object.values(server.reports).flat().find((e) => e.body === "Marshal missing at km 3"))
    .toMatchObject({ included: true, history: [expect.objectContaining({ body: "Marshal missing" })] });
});
