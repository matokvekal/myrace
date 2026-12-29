import { test, expect, Browser, Page } from "@playwright/test";
import { openLiveDemo, racingCard as card, finishedCard, tapWithSettle as tap, acceptTerms, openPrefsGroup } from "./helpers";

/**
 * LIVE Cards styles are presentation only. The same registration workflow is run in every style and the
 * outcome (lap counts, board order, log, undo, statuses, wave summary) must equal the Original's.
 */

const STYLES = ["original", "sunlight", "night", "metallic", "holo", "vegas", "galactic"] as const;
type Style = (typeof STYLES)[number];
const KEY = "commissaire.liveCardsStyle.v1";

const board = (page: Page) =>
  page.locator('[data-testid^="racing-rider-"]').evaluateAll((els) =>
    els.map((el) => ({
      bib: Number(((el as HTMLElement).dataset.testid ?? "").replace("racing-rider-", "")),
      laps: (el as HTMLElement).dataset.laps ?? "",
    })),
  );
const order = async (page: Page) => (await board(page)).map((c) => c.bib);
const done = async (page: Page, bib: number) => Number((await card(page, bib).getAttribute("data-laps"))!.split("/")[0]);

async function openStyled(browser: Browser, style: Style) {
  const context = await browser.newContext();
  await context.addInitScript(
    ([key, value]) => { if (!localStorage.getItem(key)) localStorage.setItem(key, value); },
    [KEY, JSON.stringify({ state: { style }, version: 0 })],
  );
  const page = await context.newPage();
  await page.clock.install({ time: new Date("2026-07-21T09:00:00") });
  await openLiveDemo(page);
  return { context, page };
}

async function workflow(page: Page) {
  const out: Record<string, unknown> = {};
  await page.clock.fastForward(5 * 60 * 1000);
  const start = await board(page);
  const bibs = start
    .filter((c) => { const [d, t] = c.laps.split("/").map(Number); return t - d >= 3; })
    .slice(0, 5)
    .map((c) => c.bib);
  expect(bibs).toHaveLength(5);
  out.start = start;

  // Rapid bunch: five different riders back to back. Counted at once, nothing moves during the burst.
  for (const bib of bibs) {
    await card(page, bib).click();
    await page.clock.fastForward(350);
  }
  for (const bib of bibs) await expect(card(page, bib)).toHaveAttribute("data-recorded", "true");
  expect(await order(page)).toEqual(start.map((c) => c.bib));
  out.afterBurst = await board(page);

  // The board hold then moves them together, to the bottom, in tap order.
  await page.clock.fastForward(3_000);
  await expect.poll(async () => (await order(page)).slice(-5)).toEqual(bibs);
  out.afterHold = await board(page);

  // A second tap inside the minimum lap time records nothing.
  const before = await done(page, bibs[0]);
  await tap(page, bibs[0]);
  expect(await done(page, bibs[0])).toBe(before);

  // LOG: five entries, undo the newest one.
  const logButton = page.getByLabel("View rider action history");
  await logButton.click();
  const log = page.getByRole("dialog", { name: "Rider log" });
  const undo = log.getByTitle("Cancel this entry");
  await expect(undo.first()).toBeVisible();
  out.logEntries = await undo.count();
  await undo.first().click();
  const yes = log.getByRole("button", { name: "Yes, Cancel" });
  if (await yes.isVisible()) await yes.click();
  await page.getByLabel("Close rider log").click();
  await expect.poll(() => done(page, bibs[4])).toBe(before - 1);
  out.afterLogUndo = (await board(page)).map((c) => `${c.bib}:${c.laps}`).sort();

  // Double tap: rider window, Revert Last Lap.
  await card(page, bibs[1]).dblclick();
  await expect(page.getByTestId("rider-modal")).toBeVisible();
  await page.getByRole("button", { name: /Revert Last Lap/ }).click();
  await expect.poll(() => done(page, bibs[1])).toBe(before - 1);

  // Double tap: DNF, then Clear.
  await card(page, bibs[2]).dblclick();
  await page.getByTestId("live-status-row").getByRole("button", { name: "DNF" }).click();
  await expect(card(page, bibs[2])).toHaveCount(0);
  out.afterDnf = (await order(page)).slice().sort((a, b) => a - b);
  await finishedCard(page, bibs[2]).dblclick();
  await page.getByRole("button", { name: /Clear$/ }).click();
  await expect(card(page, bibs[2])).toBeVisible();

  // Find a rider records nothing.
  const beforeFind = await board(page);
  await page.getByTestId("rider-lookup-open").click();
  await page.getByTestId("rider-lookup-input").fill(String(bibs[3]));
  await page.getByTestId("rider-lookup-row").first().click();
  await page.getByTestId("rider-lookup-close").click();
  expect(await board(page)).toEqual(beforeFind);

  // Cards <-> Keypad keeps the state.
  await page.getByTestId("mode-keypad").click();
  await page.getByTestId("mode-cards").click();
  expect((await board(page)).map((c) => `${c.bib}:${c.laps}`).sort()).toEqual(beforeFind.map((c) => `${c.bib}:${c.laps}`).sort());

  // Finish Wave: same summary, Cancel changes nothing, then the typed confirmation finishes it.
  await page.getByTestId("finish-wave-btn").click();
  out.summary = await Promise.all(
    ["finish-wave-finished", "finish-wave-oncourse"].map((id) => page.getByTestId(id).innerText()),
  );
  await expect(page.getByRole("button", { name: /Confirm Finish/ })).toBeDisabled();
  await page.getByRole("button", { name: "Cancel" }).click();
  await page.getByTestId("finish-wave-btn").click();
  await page.locator("#finish-wave-input").fill("FINISH");
  await page.getByRole("button", { name: /Confirm Finish/ }).click();
  await expect(page.getByTestId("finish-wave-done")).toBeVisible();
  await page.clock.fastForward(10_000);
  await expect(page.locator('[data-testid^="racing-rider-"]')).toHaveCount(0);
  return out;
}

test.describe("LIVE Cards styles", () => {
  test("every style gives the same registration results as the Original", async ({ browser }) => {
    test.setTimeout(240_000);
    let reference: Record<string, unknown> | null = null;
    for (const style of STYLES) {
      await test.step(style, async () => {
        const { context, page } = await openStyled(browser, style);
        await expect(page.locator("html")).toHaveAttribute("data-live-style", style);
        const result = await workflow(page);
        if (!reference) reference = result;
        else expect(result, style).toEqual(reference);
        await context.close();
      });
    }
  });

  test("Classic keeps the Original design, Modern starts on Sunlight, until the judge chooses", async ({ page }) => {
    await openLiveDemo(page);
    const html = page.locator("html");
    await expect(html).toHaveAttribute("data-live-style", "original");
    await page.evaluate(() => localStorage.setItem("commissaire.appearance.v1", JSON.stringify({ state: { appearance: "modern" }, version: 0 })));
    await page.reload();
    await expect(html).toHaveAttribute("data-live-style", "sunlight");
  });

  test("choosing a style in the side menu or on LIVE keeps the race", async ({ page }) => {
    await page.clock.install({ time: new Date("2026-07-21T09:00:00") });
    await openLiveDemo(page);
    const html = page.locator("html");
    await page.clock.fastForward(5 * 60 * 1000);
    const bib = (await order(page))[0];
    const before = await done(page, bib);
    await tap(page, bib);
    await expect.poll(() => done(page, bib)).toBe(before + 1);
    await page.clock.fastForward(3_000);
    const liveUrl = page.url();

    // From the LIVE menu, without leaving the race.
    for (const style of ["night", "holo", "vegas", "galactic", "metallic", "sunlight"]) {
      await page.getByTestId("race-menu-btn").click();
      const option = page.getByTestId(`cards-style-${style}`);
      if (!(await option.isVisible())) await page.getByTestId("race-nav-setup-settings").click();
      await option.click();
      await expect(html).toHaveAttribute("data-live-style", style);
      await page.keyboard.press("Escape");
      await expect.poll(() => done(page, bib)).toBe(before + 1);
      await expect(page.getByLabel("View rider action history")).toContainText("1");
    }

    // From the main side menu, and it persists.
    await page.goto("/main");
    await acceptTerms(page);
    await page.getByRole("button", { name: "Open menu" }).click();
    await openPrefsGroup(page);
    await page.getByTestId("prefs-liveCards").click();
    await page.getByTestId("cards-style-original").click();
    await expect(page.getByTestId("cards-style-original")).toHaveAttribute("aria-pressed", "true");
    // LIVE styling ends with LIVE.
    await expect(html).not.toHaveAttribute("data-live-style", /.+/);
    await page.goto(liveUrl);
    await expect(html).toHaveAttribute("data-live-style", "original");
    await expect.poll(() => done(page, bib)).toBe(before + 1);
  });

  // Holo Blue, Las Vegas Gaming, Galactic 2200 (TASK-023): at least four cards per row on a phone, no sideways scroll,
  // a header shorter than the Sunlight one, in the light, dark and contrast themes.
  for (const [width, height] of [[390, 844], [430, 932]] as const) {
    test(`new styles: four cards per row, compact header, no overflow at ${width} px`, async ({ browser }) => {
      test.setTimeout(180_000);
      const measure = async (style: Style, theme: string) => {
        const context = await browser.newContext({ viewport: { width, height }, hasTouch: true });
        await context.addInitScript(
          ([key, value, theme]) => { localStorage.setItem(key, value); localStorage.setItem("app-theme", theme); },
          [KEY, JSON.stringify({ state: { style }, version: 0 }), theme],
        );
        const page = await context.newPage();
        await openLiveDemo(page);
        const m = await page.evaluate(() => {
          const cards = [...document.querySelectorAll<HTMLElement>('[data-part="card"]')];
          const first = cards[0].getBoundingClientRect();
          const grid = document.querySelector<HTMLElement>('[data-part="grid"]')!.getBoundingClientRect();
          return {
            perRow: cards.filter((c) => Math.abs(c.getBoundingClientRect().top - first.top) < 3).length,
            width: first.width, height: first.height, gridTop: grid.top,
            overflow: document.documentElement.scrollWidth > innerWidth,
          };
        });
        await context.close();
        return m;
      };
      const sunlight = await measure("sunlight", "light");
      for (const style of ["holo", "vegas", "galactic"] as const) {
        for (const theme of ["light", "dark", "contrast"]) {
          const m = await measure(style, theme);
          expect(m.perRow, `${style} ${theme}`).toBeGreaterThanOrEqual(4);
          expect(m.overflow, `${style} ${theme}`).toBe(false);
          expect(m.width, `${style} ${theme}`).toBeLessThan(m.height * 1.25);
          expect(m.gridTop, `${style} ${theme} header`).toBeLessThanOrEqual(sunlight.gridTop - 40);
        }
      }
    });
  }
});
