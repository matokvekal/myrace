import { test } from "@playwright/test";
import { APP, SHARED, mockCloud } from "./mockCloud";

/**
 * Not a test: opens a browser on the mocked server so a person can click through the new screens.
 * Nothing is saved to any server. Run: see docs/server/testing.md ("Manual review").
 */
test("manual review", async ({ page }) => {
  test.skip(!process.env.REVIEW, "set REVIEW=1 (or REVIEW=phone) to open the browser");
  test.setTimeout(0);
  if (process.env.REVIEW === "phone") await page.setViewportSize({ width: 390, height: 844 });
  await mockCloud(page);
  await page.goto(`${APP}/race/${SHARED}`);
  await page.pause();
});
