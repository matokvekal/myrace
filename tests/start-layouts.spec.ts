import { test, expect, type Page } from "@playwright/test";
import { acceptTerms, gotoRaceMode, loadDemoRace, openRaceView, tapStart, openPrefsGroup } from "./helpers";

/**
 * Screen 04: the three Modern START layouts show the same start groups with the same actions and rules; Classic is
 * unchanged. Demo race: Wave 1 is racing, Wave 2 is not checked in. SHOTS=<folder> also saves screenshots.
 */
const LAYOUTS = ["plates", "hero", "rail"] as const;
const SHOTS = process.env.SHOTS;

async function prefer(page: Page, appearance: "classic" | "modern", layout?: string, theme = "light", language = "en") {
  await page.evaluate(([a, l, th, lang]) => {
    localStorage.setItem("commissaire.appearance.v1", JSON.stringify({ state: { appearance: a }, version: 0 }));
    if (l) localStorage.setItem("commissaire.startLayout.v1", JSON.stringify({ state: { layout: l }, version: 0 }));
    localStorage.setItem("app-theme", th!);
    localStorage.setItem("commissaire.language", lang!);
    localStorage.setItem("i18nextLng", lang!);
  }, [appearance, layout, theme, language]);
  await page.reload();
}

const closeSheet = async (page: Page) => {
  const backdrop = page.getByTestId("sheet-backdrop");
  if (await backdrop.isVisible().catch(() => false)) await backdrop.click({ position: { x: 5, y: 5 } });
};

async function openStart(page: Page, wave: number) {
  await gotoRaceMode(page, "Race");
  await closeSheet(page);
  await page.getByTestId(`timeline-wave-${wave}`).click();
  await openRaceView(page, "Grid");
}

async function checkInWave2(page: Page) {
  await gotoRaceMode(page, "Race");
  await closeSheet(page);
  await page.getByTestId("timeline-wave-2").click();
  await page.getByTestId("checkin-check-all").click();
  await expect(page.getByTestId("checkin-check-all")).toHaveCount(0);
  await openRaceView(page, "Grid");
}

/** Every visible control of the start list is a full-size target and nothing sticks out sideways. */
async function expectUsable(page: Page) {
  const bad = await page.getByTestId("start-modern").evaluate((root) => {
    const out: string[] = [];
    for (const b of root.querySelectorAll("button")) {
      const r = b.getBoundingClientRect();
      if (r.width && (r.height < 43.5 || r.width < 43.5)) out.push(`small: ${b.textContent} ${r.width}x${r.height}`);
      if (b.scrollWidth > b.clientWidth + 1) out.push(`cut: ${b.textContent}`);
    }
    if (root.scrollWidth > root.clientWidth + 1) out.push(`overflow ${root.scrollWidth}>${root.clientWidth}`);
    return out;
  });
  expect(bad).toEqual([]);
}

const shot = async (page: Page, name: string) => {
  if (!SHOTS) return;
  await page.waitForTimeout(350); // sheet animation
  await page.screenshot({ path: `${SHOTS}/${name}.png` });
};

test("START Layout is offered with Modern only, defaults to Metallic Plates and is remembered", async ({ page }) => {
  await loadDemoRace(page);
  const openPreferences = async () => {
    await page.goto("/main");
    await page.getByRole("button", { name: /menu/i }).first().click();
  };
  await openPreferences();
  await openPrefsGroup(page);
  await expect(page.getByTestId("prefs-appearance")).toBeVisible();
  await expect(page.getByTestId("prefs-startLayout")).toHaveCount(0);
  await prefer(page, "modern");
  await openPreferences();
  await openPrefsGroup(page);
  await page.getByTestId("prefs-startLayout").click();
  await expect(page.getByTestId("start-layout-option-plates")).toHaveAttribute("aria-pressed", "true");
  await page.getByTestId("start-layout-option-rail").click();
  await page.reload();
  await openPreferences();
  await openPrefsGroup(page);
  await page.getByTestId("prefs-startLayout").click();
  await expect(page.getByTestId("start-layout-option-rail")).toHaveAttribute("aria-pressed", "true");
});

test("Classic keeps its own START screen", async ({ page }) => {
  await loadDemoRace(page);
  await openStart(page, 2);
  await expect(page.getByTestId("simple-start-group")).toHaveCount(3);
  await expect(page.getByTestId("start-modern")).toHaveCount(0);
});

test("switching layouts on the race screen keeps the race as it is", async ({ page }) => {
  await loadDemoRace(page);
  await prefer(page, "modern");
  await checkInWave2(page);
  await tapStart(page);
  await page.getByTestId("wave-overlap-start").click();
  await page.getByTestId("wave-overlap-confirm").click();
  await expect(page.locator('[data-start-state="started"]')).toHaveCount(1);
  const startedText = (await page.locator('[data-start-state="started"]').textContent())!.match(/Started \d\d:\d\d:\d\d/)![0];
  for (const layout of ["hero", "rail", "plates"]) {
    await closeSheet(page);
    await page.getByTestId("race-menu-btn").click();
    const option = page.getByTestId(`start-layout-option-${layout}`);
    if (!(await option.isVisible())) await page.getByTestId("race-nav-setup-settings").click(); // the panel stays open
    await page.getByTestId(`start-layout-option-${layout}`).click();
    await page.keyboard.press("Escape");
    await openStart(page, 2);
    await expect(page.getByTestId("start-modern")).toHaveAttribute("data-start-layout", layout);
    await expect(page.getByTestId("simple-start-group")).toHaveCount(3);
    await expect(page.locator('[data-start-state="started"]')).toHaveCount(1);
    await expect(page.locator('[data-start-state="started"]')).toContainText(startedText);
  }
});

for (const layout of LAYOUTS) {
  for (const width of [320, 390, 1280]) {
    test(`${layout} at ${width}px: warnings, blocked start, countdown, start, finish`, async ({ page }) => {
      await page.setViewportSize({ width, height: 844 });
      await loadDemoRace(page);
      await prefer(page, "modern", layout);
      await openStart(page, 2);
      const root = page.getByTestId("start-modern");
      await expect(root).toHaveAttribute("data-start-layout", layout);
      await expect(page.getByTestId("simple-start-group")).toHaveCount(3);
      await expect(root.getByRole("button", { name: "Fix" }).first()).toBeVisible();
      await expectUsable(page);
      await shot(page, `${layout}-${width}-checkin`);

      // Another wave is racing: a tap explains it. Back leaves everything as it was.
      await tapStart(page);
      await expect(page.getByTestId("wave-blocked-notice")).toBeVisible();
      await shot(page, `${layout}-${width}-blocked`);
      // Overlap confirmed, but nobody is checked in: the start is refused with the reasons.
      await page.getByTestId("wave-overlap-start").click();
      await page.getByTestId("wave-overlap-confirm").click();
      await expect(page.getByText("Cannot Start Race")).toBeVisible();
      await shot(page, `${layout}-${width}-cannot`);
      await page.getByText("✕").click();
      await expect(page.locator('[data-start-state="started"]')).toHaveCount(0);

      await closeSheet(page);
      await checkInWave2(page);
      await expectUsable(page);
      await shot(page, `${layout}-${width}-ready`);

      // +1 Minute: the countdown (confirmed overlap first); cancel changes nothing.
      const plus = page.getByRole("button", { name: "+1 Minute" }).first();
      await plus.click({ force: true });
      await page.getByTestId("wave-overlap-start").click();
      await page.getByTestId("wave-overlap-confirm").click();
      // The overlap sheet's own Start answered the confirmation with a real start of the first group.
      await expect(page.locator('[data-start-state="started"]')).toHaveCount(1);
      await page.getByRole("button", { name: "+1 Minute" }).first().click();
      await expect(page.locator('[data-start-state="standing"]')).toHaveCount(1);
      await shot(page, `${layout}-${width}-countdown`);
      await page.getByRole("button", { name: "Cancel" }).click();
      await expect(page.locator('[data-start-state="standing"]')).toHaveCount(0);
      await expect(page.locator('[data-start-state="started"]')).toHaveCount(1);

      // Any start can be given, not only the next one.
      if (layout === "hero") await page.getByTestId("start-pick-3").click();
      const target = layout === "hero" ? page.locator('[data-hero="true"]') : page.getByTestId("simple-start-group").nth(2);
      await target.getByTestId("start-all").click();
      await expect(page.locator('[data-start-state="started"]')).toHaveCount(2);

      await page.getByTestId("finish-start-group").first().click();
      await shot(page, `${layout}-${width}-confirm`);
      await page.getByTestId("confirm-yes").click();
      await expect(page.getByTestId("finish-start-group")).toHaveCount(1);
      await shot(page, `${layout}-${width}-finished`);
    });
  }

  for (const theme of ["light", "dark", "contrast"]) {
    test(`${layout}, Hebrew, ${theme}: right-to-left, translated, nothing cut`, async ({ page }) => {
      await page.setViewportSize({ width: 390, height: 844 });
      await loadDemoRace(page);
      await prefer(page, "modern", layout, theme, "he");
      await openStart(page, 2);
      await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
      await expect(page.locator("html")).toHaveAttribute("data-theme", theme); // kept after a reload on this screen
      await expect(page.getByTestId("start-modern")).toContainText("לא עשו צ׳ק-אין");
      await expect(page.getByTestId("start-modern")).not.toContainText(/Start Now|not checked in|Not started/);
      await expectUsable(page);
      await shot(page, `${layout}-he-${theme}`);
    });
  }
}

for (const layout of LAYOUTS) {
  test(`${layout} works in the Training Simulator`, async ({ page }) => {
    test.setTimeout(90_000);
    await page.goto("/");
    await acceptTerms(page);
    await page.evaluate((l) => {
      localStorage.setItem("commissaire.appearance.v1", JSON.stringify({ state: { appearance: "modern" }, version: 0 }));
      localStorage.setItem("commissaire.startLayout.v1", JSON.stringify({ state: { layout: l }, version: 0 }));
    }, layout);
    await page.goto("/simulator.html");
    await page.getByTestId("sim-stage-full").click();
    const sim = page.frameLocator('[data-testid="sim-frame"]');
    await sim.getByTestId("wave-act-checkin-1").click();
    await sim.getByTestId("checkin-check-all").first().click();
    for (let i = 1; i < (await sim.getByTestId("checkin-check-all").count()); i++) await sim.getByTestId("checkin-check-all").nth(i).click();
    await sim.getByTestId("sheet-backdrop").click({ position: { x: 5, y: 5 } });
    await sim.getByTestId("wave-act-start-1").click();
    await expect(sim.getByTestId("start-modern")).toHaveAttribute("data-start-layout", layout);
    const first = sim.getByTestId("simple-start-group").first();
    await first.getByTestId("start-all").click();
    await expect(sim.locator('[data-start-state="started"]')).toHaveCount(1, { timeout: 20_000 });
  });
}
