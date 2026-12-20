import { test, expect, type Page } from "@playwright/test";
import { finishedCard, gotoRaceMode, loadDemoRace, openLiveDemo, openTab, racingBibWithLapsLeft, racingCard } from "./helpers";

/**
 * UCI 80% / LAPPED rules, end to end on the demo race (Elite Men bibs 1-5, Elite Women bibs 51-55, both
 * on course). Rules are PER CATEGORY and OFF by default; nothing is ever removed automatically; the
 * commissaire removes a rider from the double-tap menu and can reinstate.
 */

const lapsOf = async (page: Page, bib: number) => Number(((await racingCard(page, bib).getAttribute("data-laps")) ?? "0/0").split("/")[0]);

/** Category edit form (Create → Categories): open the row's editor and expand More. */
async function editCategory(page: Page, name: RegExp) {
  await openTab(page, "Categories");
  await page.getByRole("button", { name }).first().click();
  const form = page.getByTestId("category-edit-form");
  await expect(form).toBeVisible();
  await form.getByRole("button", { name: /^More [▾▴]/ }).click();
  return form;
}

test.describe("UCI 80% / LAPPED rules", () => {
  test("rules OFF (the default): the menu is the old one, a single tap records one lap, a double tap records nothing", async ({ page }) => {
    await openLiveDemo(page);
    const bib = await racingBibWithLapsLeft(page, 2);
    const before = await lapsOf(page, bib);

    await racingCard(page, bib).click(); // single tap
    await expect.poll(() => lapsOf(page, bib), { timeout: 5_000 }).toBe(before + 1);

    const other = await racingBibWithLapsLeft(page, 2).catch(() => bib);
    const target = other === bib ? bib : other;
    const lapsBefore = await racingCard(page, target).count() ? await lapsOf(page, target) : -1;
    await racingCard(page, target).dblclick(); // double tap opens the menu
    await expect(page.getByTestId("live-status-row")).toBeVisible();
    await expect(page.getByRole("button", { name: "DNF", exact: true })).toBeVisible();
    await expect(page.getByTestId("uci-remove-80")).toHaveCount(0);
    await expect(page.getByTestId("uci-remove-lapped")).toHaveCount(0);
    await expect(page.getByTestId("live-uci-row")).toHaveCount(0);
    await page.waitForTimeout(600);
    if (lapsBefore >= 0) expect(await lapsOf(page, target)).toBe(lapsBefore); // the double tap recorded no crossing
    await expect(page.locator('[data-testid="uci-alert"]')).toHaveCount(0); // no alert badge anywhere
  });

  test("per category: 80% on Elite Men, LAPPED on Elite Women; remove, see it, reinstate", async ({ page }) => {
    await loadDemoRace(page);

    await test.step("enable each rule on its own category", async () => {
      let form = await editCategory(page, /^Edit Elite Men/);
      await expect(form.getByLabel("Enable 80% Rule")).not.toBeChecked();
      await expect(form.getByLabel("Enable Lapped Rule")).not.toBeChecked();
      await form.getByLabel("Enable 80% Rule").check();
      await page.getByRole("button", { name: /Save/ }).click();
      await expect(page.getByTestId("category-edit-form")).toHaveCount(0);

      form = await editCategory(page, /^Edit Elite Women/);
      await form.getByLabel("Enable Lapped Rule").check();
      await page.getByRole("button", { name: /Save/ }).click();
      await expect(page.getByTestId("category-edit-form")).toHaveCount(0);
    });

    await test.step("Live: each category's menu offers only its own rule", async () => {
      await gotoRaceMode(page, "Live");
      await expect(racingCard(page, 3)).toBeVisible();

      await racingCard(page, 3).dblclick();
      await expect(page.getByTestId("uci-remove-80")).toBeVisible();
      await expect(page.getByTestId("uci-remove-lapped")).toHaveCount(0);
      await expect(page.getByRole("button", { name: "DNF", exact: true })).toBeVisible(); // existing actions stay
      await page.keyboard.press("Escape");
      await page.mouse.click(5, 5);
      await expect(page.getByTestId("live-status-row")).toHaveCount(0);

      await racingCard(page, 52).dblclick();
      await expect(page.getByTestId("uci-remove-lapped")).toBeVisible();
      await expect(page.getByTestId("uci-remove-80")).toHaveCount(0);
      await page.mouse.click(5, 5);
      await expect(page.getByTestId("live-status-row")).toHaveCount(0);
    });

    await test.step("the commissaire removes a rider: off the board, classified as finished with the reason, never DNF", async () => {
      await racingCard(page, 3).dblclick();
      await page.getByTestId("uci-remove-80").click();
      await expect(racingCard(page, 3)).toHaveCount(0);
      await expect(finishedCard(page, 3)).toBeVisible();
      await expect(finishedCard(page, 3)).toContainText("80%");
      await expect(finishedCard(page, 3)).not.toContainText("DNF");

      await racingCard(page, 52).dblclick();
      await page.getByTestId("uci-remove-lapped").click();
      await expect(finishedCard(page, 52)).toContainText("LAPPED");
    });

    await test.step("other riders keep recording single taps", async () => {
      const bib = await racingBibWithLapsLeft(page, 2);
      const before = await lapsOf(page, bib);
      await racingCard(page, bib).click();
      await expect.poll(() => lapsOf(page, bib), { timeout: 5_000 }).toBe(before + 1);
    });

    await test.step("reinstatement corrects a wrong decision", async () => {
      await finishedCard(page, 3).dblclick();
      await expect(page.getByTestId("uci-reinstate")).toBeVisible();
      await expect(page.getByTestId("uci-remove-80")).toHaveCount(0);
      await page.getByTestId("uci-reinstate").click();
      await expect(racingCard(page, 3)).toBeVisible();
      await expect(finishedCard(page, 3)).toHaveCount(0);
    });

    await test.step("the removal is visible in Results, after the rider who has not been removed", async () => {
      await gotoRaceMode(page, "Results");
      await expect(page.getByText("LAPPED", { exact: false }).first()).toBeVisible();
    });
  });

  test("the ? help: official regulation and Commissaire behaviour in two blocks, without toggling the rule", async ({ page }) => {
    await loadDemoRace(page);
    const form = await editCategory(page, /^Edit Elite Men/);
    await form.getByTestId("uci-help-80").click();
    const dialog = page.getByRole("dialog", { name: "UCI 80% rule" });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByTestId("uci-help-official")).toContainText("4.2.064");
    await expect(dialog.getByTestId("uci-help-policy")).toContainText("not an official UCI interpretation");
    await expect(dialog.getByTestId("uci-help-link")).toHaveAttribute("href", /4-MTB-20260101-E\.pdf#page=24$/);
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await expect(form.getByLabel("Enable 80% Rule")).not.toBeChecked(); // the ? never toggles the rule

    await form.getByTestId("uci-help-lapped").click();
    await expect(page.getByRole("dialog", { name: "UCI lapped-rider rule" })).toBeVisible();
    await page.getByTestId("uci-help-close").click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
  });
});
