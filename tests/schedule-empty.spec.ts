import { test, expect, Page } from "@playwright/test";
import { acceptTerms } from "./helpers";

// A new race with no riders and no waves: both Schedule screens show the timeline with the race's own start.
const createRace = async (page: Page, appearance: "classic" | "modern", lang: "en" | "he") => {
  await page.goto("/main");
  await acceptTerms(page);
  await page.evaluate(([a, l]) => {
    localStorage.setItem("commissaire.appearance.v1", JSON.stringify({ state: { appearance: a }, version: 0 }));
    localStorage.setItem("commissaire.language", l);
  }, [appearance, "en"]);
  await page.reload();
  await page.getByRole("button", { name: /Create new race|^Add$/ }).first().click();
  await page.getByPlaceholder("Race Name").fill("Empty Race");
  await page.getByPlaceholder("Location").fill("Nowhere");
  await page.getByRole("button", { name: /Done|Saving/ }).click();
  await page.getByRole("button", { name: "Empty Race" }).or(page.getByText("Empty Race")).first().click({ force: true });
  await page.waitForURL(/\/race\/[^/]+$/);
  if (lang !== "en") {
    await page.evaluate((l) => localStorage.setItem("commissaire.language", l), lang);
    await page.reload();
  }
};

/** The race's scheduled start as the app stored it. */
const storedRace = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<{ time: string; date: string }>((resolve, reject) => {
        const open = indexedDB.open("commissireDb");
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const all = open.result.transaction("races").objectStore("races").getAll();
          all.onsuccess = () => resolve(all.result.find((r) => r.name === "Empty Race"));
        };
      }),
  );

const TEXT = { en: ["Race Start", "Waves not set yet"], he: ["זינוק המרוץ", "המקצים עדיין לא הוגדרו"] } as const;

for (const appearance of ["classic", "modern"] as const) {
  for (const lang of ["en", "he"] as const) {
    test(`${appearance} ${lang}: an empty race still has a schedule`, async ({ page }) => {
      await page.setViewportSize({ width: 360, height: 780 });
      await createRace(page, appearance, lang);
      const race = await storedRace(page);
      const check = async () => {
        const marker = page.getByTestId("race-start-marker");
        await expect(marker).toBeVisible();
        await expect(marker).toContainText(TEXT[lang][0]);
        if (race.time) await expect(marker).toContainText(race.time.slice(0, 5));
        await expect(page.getByTestId("waves-not-set")).toHaveText(TEXT[lang][1]);
        await expect(page.getByTestId("wave-timeline")).toBeVisible();
        if (race.date) await expect(page.locator("body")).toContainText(race.date);
      };
      // CREATE → Schedule
      await page.locator('[data-part="tabs"] button').first().click();
      await check();
      await expect(page.getByTestId("schedule-add-wave")).toBeVisible();
      await page.screenshot({ path: `test-results/schedule-empty/${appearance}-${lang}-create.png` });
      // The Schedule screen (race mode)
      await page.getByTestId("race-menu-btn").click();
      await page.getByTestId("race-nav-race").click();
      await check();
      await expect(page.getByTestId("race-mode-add-riders")).toBeVisible();
      await page.screenshot({ path: `test-results/schedule-empty/${appearance}-${lang}-race.png` });
    });
  }
}
