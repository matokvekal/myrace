import { test, expect, Page } from "@playwright/test";
import { loadDemoRace, gotoRaceMode, openPrefsGroup } from "./helpers";

// Screen 03: the Check-In layout preference, and both Modern layouts over the same riders, in a real browser.
const setAppearance = (page: Page, appearance: "classic" | "modern") =>
  page.evaluate((a) => localStorage.setItem("commissaire.appearance.v1", JSON.stringify({ state: { appearance: a }, version: 0 })), appearance);

const openPreferences = async (page: Page) => {
  await page.goto("/main");
  await page.getByRole("button", { name: /menu/i }).first().click();
  await openPrefsGroup(page);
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

for (const view of ["classic", "plates", "grid"] as const) {
  test(`${view} at 320px: four-digit bib and long name edited in one dialog, aligned in both sorts`, async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 800 });
    await loadDemoRace(page);
    await setAppearance(page, view === "classic" ? "classic" : "modern");
    if (view !== "classic") await page.evaluate((l) => localStorage.setItem("commissaire.checkinLayout.v1", JSON.stringify({ state: { layout: l }, version: 0 })), view);
    await page.reload();
    await gotoRaceMode(page, "Race");
    const backdrop = page.getByTestId("sheet-backdrop");
    if (await backdrop.isVisible().catch(() => false)) await backdrop.click({ position: { x: 5, y: 5 } });
    await page.getByTestId("wave-act-checkin-2").click();
    const sheet = page.getByTestId("wave-sheet");
    const rows = sheet.locator('[data-testid^="checkin-row-"]');
    const first = (await rows.first().getAttribute("data-testid"))!.replace("checkin-row-", "");

    if (view === "grid") {
      await rows.first().getByRole("button", { name: `Status for #${first}` }).click();
      await page.getByRole("button", { name: "Edit rider" }).click();
    } else await page.getByTestId(`checkin-edit-${first}`).click();
    await page.getByTestId("checkin-edit-bib").fill("8888");
    await page.getByTestId("checkin-name-first").fill("Maximiliana-Alexandra");
    await page.getByTestId("checkin-name-last").fill("Featherstonehaughwellington");
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/checkin-${view}-dialog.png` });
    await page.getByTestId("checkin-edit-save").click();
    await expect(page.getByTestId("checkin-row-8888")).toContainText("Featherstonehaughwellington");

    for (const sort of ["Bib", "Name"]) {
      if (!(await sheet.getByRole("button", { name: sort, exact: true }).isVisible())) await page.getByTestId("checkin-tools").click();
      await sheet.getByRole("button", { name: sort, exact: true }).click();
      const problems = await sheet.evaluate((el) => {
        const list = [...el.querySelectorAll<HTMLElement>('[data-testid^="checkin-row-"]')];
        // Where each row's name starts, measured from its own row: one value = aligned columns.
        const starts = list.flatMap((r) => {
          const name = r.querySelector<HTMLElement>('[dir="auto"]');
          // clientLeft: a checked-in row has a thicker border
          return name ? [Math.round(name.getBoundingClientRect().x - r.getBoundingClientRect().x - r.clientLeft)] : [];
        });
        return {
          cut: list.filter((r) => r.scrollWidth > r.clientWidth + 1).length,
          sideways: document.documentElement.scrollWidth > window.innerWidth + 1,
          starts: new Set(starts).size,
        };
      });
      expect(problems.cut, sort).toBe(0);
      expect(problems.sideways, sort).toBe(false);
      if (view !== "grid") expect(problems.starts, sort).toBe(1);
      await page.getByTestId("checkin-row-8888").scrollIntoViewIfNeeded();
      if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/checkin-${view}-${sort}.png` });
    }
  });
}
