import { test, expect, Page } from "@playwright/test";
import {
  acceptTerms,
  openLiveDemo,
  racingCard as card,
  tapWithSettle as tap,
  racingBibWithLapsLeft,
} from "./helpers";

/**
 * The Joker button: stamp an unidentified rider's arrival time+order instantly
 * (a bunch finish where bibs can't be read fast enough), resolve it to a real
 * bib afterward. Opt-in via the side menu, off by default.
 *
 * Same fake-clock approach as lap-recording.spec.ts: the 60s minimum between
 * laps and the 300ms tap-disambiguation timer both make real time unusable.
 */

const jokerCard = (page: Page, seq: number) => page.locator(`[data-testid="joker-card-${seq}"]`);

async function lapsOf(page: Page, bib: number): Promise<number> {
  const attr = (await card(page, bib).getAttribute("data-laps")) ?? "";
  return Number(attr.split("/")[0]);
}

/** Flip the side-menu "Joker button" checkbox on, from /main. */
async function enableJokerMode(page: Page) {
  await page.getByRole("button", { name: "Open menu" }).click();
  await page.getByTestId("prefs-timing").click();
  await page.getByRole("checkbox", { name: /Show Joker button/i }).check();
  await page.getByRole("button", { name: "Close menu" }).click();
}

test.describe("Joker button", () => {
  test("stays hidden until enabled in the side menu", async ({ page }) => {
    await page.clock.install({ time: new Date("2026-07-21T09:00:00") });
    await openLiveDemo(page);
    await expect(page.getByRole("button", { name: "Unknown Rider" })).toHaveCount(0);
  });

  test("stamps a Joker and resolves it to a bib using the original captured time, undo works", async ({
    page,
  }) => {
    await page.clock.install({ time: new Date("2026-07-21T09:00:00") });
    await page.goto("/main");
    await acceptTerms(page);
    await enableJokerMode(page);
    await openLiveDemo(page);

    const bib = await racingBibWithLapsLeft(page, 2);
    const before = await lapsOf(page, bib);

    // Let real race time pass before stamping — this is the whole point: the
    // eventual lap must land at THIS moment, not when it's resolved later.
    await page.clock.fastForward(90 * 1000);
    await page.getByRole("button", { name: "Unknown Rider" }).click();
    await expect(jokerCard(page, 1)).toBeVisible();
    await expect(page.getByText("🃏 Unresolved (1)")).toBeVisible();

    // Resolve several minutes "later" — proves the recorded lap uses the
    // captured time, not the (much later) resolve time.
    await page.clock.fastForward(5 * 60 * 1000);
    await jokerCard(page, 1).click();
    await expect(page.getByText("Joker #1")).toBeVisible();
    await page.getByPlaceholder("Enter bib").fill(String(bib));
    await page.getByRole("button", { name: "Save", exact: true }).click();

    // Joker is gone, the rider's lap count advanced exactly once.
    await expect(jokerCard(page, 1)).toHaveCount(0);
    await expect(page.getByText(/Unresolved/)).toHaveCount(0);
    expect(await lapsOf(page, bib)).toBe(before + 1);
    // Resolution goes through the same recordLap as a tap, so the card takes
    // part in the board hold like any other arrival — ✓ now, move later.
    await expect(card(page, bib)).toHaveAttribute("data-recorded", "true");
    await page.clock.fastForward(3_000);
    await expect(card(page, bib)).not.toHaveAttribute("data-recorded", "true");

    // Revert Last Lap undoes a Joker-originated lap exactly like a normal one —
    // it rides the same action log, no special-case undo code.
    await card(page, bib).dblclick();
    await expect(page.getByTestId("rider-modal")).toBeVisible();
    await page.getByRole("button", { name: /Revert Last Lap/ }).click();
    expect(await lapsOf(page, bib)).toBe(before);
  });

  test("blocks resolving a Joker to a bib with a more recent lap already recorded", async ({
    page,
  }) => {
    await page.clock.install({ time: new Date("2026-07-21T09:00:00") });
    await page.goto("/main");
    await acceptTerms(page);
    await enableJokerMode(page);
    await openLiveDemo(page);

    const bib = await racingBibWithLapsLeft(page, 2);

    // Stamp a Joker, then record a REAL lap for the same rider afterward — the
    // Joker is now older than the rider's most recent lap.
    await page.getByRole("button", { name: "Unknown Rider" }).click();
    await page.clock.fastForward(90 * 1000);
    await tap(page, bib);

    const before = await lapsOf(page, bib);

    await jokerCard(page, 1).click();
    await page.getByPlaceholder("Enter bib").fill(String(bib));
    await page.getByRole("button", { name: "Save", exact: true }).click();

    // Blocked: modal stays open (still showing this Joker), nothing changed.
    await expect(page.getByText("Joker #1")).toBeVisible();
    await page.getByRole("button", { name: "✕" }).click();
    await expect(jokerCard(page, 1)).toBeVisible();
    expect(await lapsOf(page, bib)).toBe(before);
  });

  test("Delete removes an unresolved Joker without touching any rider", async ({ page }) => {
    await page.clock.install({ time: new Date("2026-07-21T09:00:00") });
    await page.goto("/main");
    await acceptTerms(page);
    await enableJokerMode(page);
    await openLiveDemo(page);

    const bib = await racingBibWithLapsLeft(page, 2);
    const before = await lapsOf(page, bib);

    await page.getByRole("button", { name: "Unknown Rider" }).click();
    await jokerCard(page, 1).click();
    await page.getByRole("button", { name: "Delete", exact: true }).click();
    await page.getByRole("button", { name: /Tap again to delete/ }).click();

    await expect(jokerCard(page, 1)).toHaveCount(0);
    expect(await lapsOf(page, bib)).toBe(before);
  });

  test("enabling it from the LIVE menu shows the toolbar button at once", async ({ page }) => {
    await openLiveDemo(page);
    await page.getByTestId("race-menu-btn").click();
    await page.getByTestId("race-nav-setup-settings").click();
    await page.getByRole("checkbox", { name: /Show Joker button/i }).check();
    await expect(page.getByTestId("unknown-rider-btn")).toHaveCount(1);
    await page.getByRole("checkbox", { name: /Show Joker button/i }).uncheck();
    await expect(page.getByTestId("unknown-rider-btn")).toHaveCount(0);
  });
});
