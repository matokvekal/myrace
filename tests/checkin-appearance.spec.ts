import { test, expect, Page } from "@playwright/test";
import { loadDemoRace, gotoRaceMode } from "./helpers";

// Screen 03: the Check-In layout preference, and both Modern layouts over the same riders, in a real browser.
const setAppearance = (page: Page, appearance: "classic" | "modern") =>
  page.evaluate((a) => localStorage.setItem("commissaire.appearance.v1", JSON.stringify({ state: { appearance: a }, version: 0 })), appearance);

const openPreferences = async (page: Page) => {
  await page.goto("/main");
  await page.getByRole("button", { name: /menu/i }).first().click();
  await page.getByTestId("prefs-appearance").click();
};

test("Check-In Layout is offered with Modern only, defaults to Bib Plates and is remembered", async ({ page }) => {
  await loadDemoRace(page);
  await openPreferences(page);
  await expect(page.getByTestId("appearance-classic")).toBeVisible();
  await expect(page.getByTestId("checkin-layout-option-grid")).toHaveCount(0);
  await page.getByTestId("appearance-modern").click();
  await openPreferences(page);
  await expect(page.getByTestId("checkin-layout-option-plates")).toHaveAttribute("aria-pressed", "true");
  await page.getByTestId("checkin-layout-option-grid").click();
  await page.reload();
  await openPreferences(page);
  await expect(page.getByTestId("checkin-layout-option-grid")).toHaveAttribute("aria-pressed", "true");
});

for (const layout of ["plates", "grid"] as const) {
  for (const width of [320, 390, 1280]) {
    test(`${layout} at ${width}px: full-size targets, nothing cut, works offline`, async ({ page, context }) => {
      await page.setViewportSize({ width, height: 800 });
      await loadDemoRace(page);
      await setAppearance(page, "modern");
      await page.evaluate((l) => localStorage.setItem("commissaire.checkinLayout.v1", JSON.stringify({ state: { layout: l }, version: 0 })), layout);
      await page.reload();
      // Wave 1 of the demo race is running (check-in locked): use wave 2, which hasn't started.
      await gotoRaceMode(page, "Race");
      const backdrop = page.getByTestId("sheet-backdrop");
      if (await backdrop.isVisible().catch(() => false)) await backdrop.click({ position: { x: 5, y: 5 } });
      await page.getByTestId("wave-act-checkin-2").click();
      const list = page.getByTestId(`checkin-layout-${layout}`).first();
      await expect(list).toBeVisible();
      const check = list.locator('[data-testid^="checkin-check-"]').first();
      const row = list.locator('[data-testid^="checkin-row-"]').first();

      await context.setOffline(true);
      const before = await row.getAttribute("data-checked");
      await check.click();
      await expect(row).not.toHaveAttribute("data-checked", before!);
      await check.click();
      await expect(row).toHaveAttribute("data-checked", before!);
      await context.setOffline(false);

      const problems = await page.getByTestId("wave-sheet").evaluate((sheet) => {
        const small = [...sheet.querySelectorAll("button")]
          .map((b) => ({ label: b.getAttribute("aria-label") || b.textContent, r: b.getBoundingClientRect() }))
          .filter(({ r }) => r.width > 0 && (r.width < 43.5 || r.height < 43.5))
          .map(({ label, r }) => `${label} ${Math.round(r.width)}x${Math.round(r.height)}`);
        const cut = [...sheet.querySelectorAll('[data-testid^="checkin-row-"]')].filter((e) => e.scrollWidth > e.clientWidth + 1).length;
        return { small, cut, sideways: document.documentElement.scrollWidth > window.innerWidth + 1 };
      });
      expect(problems).toEqual({ small: [], cut: 0, sideways: false });
    });
  }
}
