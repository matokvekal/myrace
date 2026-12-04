import { test, expect, Page } from "@playwright/test";
import { loadDemoRace, gotoRaceMode } from "./helpers";

// Screen 02: the race page in both appearances, over the same race, tabs and actions.
const setAppearance = (page: Page, appearance: "classic" | "modern") =>
  page.evaluate((a) => localStorage.setItem("commissaire.appearance.v1", JSON.stringify({ state: { appearance: a }, version: 0 })), appearance);

const TABS = ["Schedule", "Categories", "Riders", "Map", "Info"];
const MADE_UP = ["TEST CATEGORY", "dan peled", "GFNY", "israel", "00:00:00"];

for (const appearance of ["classic", "modern"] as const) {
  test(`${appearance}: CREATE keeps every tab and shows only the race's own facts`, async ({ page }) => {
    await loadDemoRace(page);
    await setAppearance(page, appearance);
    await page.reload();
    if (!(await page.getByRole("button", { name: "Riders", exact: true }).isVisible().catch(() => false))) await gotoRaceMode(page, "Create");
    await expect(page.locator(`[data-appearance="${appearance}"]`)).toBeVisible();
    for (const tab of TABS) await expect(page.getByLabel("Create sections").getByRole("button", { name: tab, exact: true })).toBeInViewport();
    const card = page.getByTestId(appearance === "modern" ? "modern-race-header" : "race-info");
    await expect(card).toContainText("40 riders");
    await expect(card).toContainText("Albstadt");
    for (const fake of MADE_UP) await expect(card).not.toContainText(fake);
  });

  test(`${appearance}: the timeline keeps its waves, NOW line and LIVE action`, async ({ page }) => {
    const at = new Date();
    at.setHours(8, 50, 0, 0);
    await page.clock.setFixedTime(at);
    await page.setViewportSize({ width: 320, height: 700 });
    await loadDemoRace(page);
    await setAppearance(page, appearance);
    await page.reload();
    await gotoRaceMode(page, "Race");
    // That test helper taps the current wave and opens its panel: close it to look at the timeline itself.
    await page.getByTestId("sheet-backdrop").click({ position: { x: 5, y: 5 } });
    await expect(page.getByTestId("wave-sheet")).toHaveCount(0);
    const timeline = page.getByTestId("wave-timeline");
    await expect(timeline).toContainText("08:50");
    await expect(timeline).toContainText("0/20");
    // The timeline scrolls up and down; what must never happen is a button cut off at the side.
    await page.getByTestId("wave-act-live-1").scrollIntoViewIfNeeded();
    await expect(page.getByTestId("wave-act-live-1")).toBeInViewport({ ratio: 1 });
    await expect(page.getByTestId("wave-act-finish-1")).toBeInViewport({ ratio: appearance === "modern" ? 1 : 0.1 });
    await expect(page.getByTestId("wave-act-checkin-2")).toBeAttached();
    // LIVE is not covered by anything: a real click (Playwright refuses a covered button) opens Live.
    await page.getByTestId("wave-act-live-1").click();
    await expect(page).toHaveURL(/heat.1/);
  });
}
