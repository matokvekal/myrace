import { test, expect, devices, Page } from "@playwright/test";
import { openLiveDemo } from "./helpers";

/**
 * LIVE fills the VISIBLE viewport on phones (1.2.1-rc.34 hotfix: `100dvh`, `100vh` fallback in heat.module.css).
 * With plain 100vh a mobile browser tab put the bottom of LIVE behind the address bar. Headless Chromium has no
 * address bar, so this checks the result at each visible height: browser tab (bars shown) and installed app.
 * Landscape phones are NOT covered yet: the touch-tablet zoom applies there (TASK-025).
 */
const CASES = [
  { name: "iPhone Safari tab (bars shown)", device: devices["iPhone 13"], viewport: { width: 390, height: 664 } },
  { name: "iPhone installed app", device: devices["iPhone 13"], viewport: { width: 390, height: 844 } },
  { name: "Android Chrome tab (bar shown)", device: devices["Pixel 7"], viewport: { width: 412, height: 783 } },
  { name: "Android installed app", device: devices["Pixel 7"], viewport: { width: 412, height: 915 } },
  { name: "small phone tab", device: devices["Pixel 7"], viewport: { width: 360, height: 560 } },
];

const measure = (page: Page, mode: "cards" | "keypad") =>
  page.evaluate((mode) => {
    const root = document.querySelector(`div[data-entry-mode="${mode}"]`) as HTMLElement;
    const r = root.getBoundingClientRect();
    // Rider cards scroll inside the grid; every other control must be on screen.
    const buttons = [...root.querySelectorAll("button")].filter((b) => {
      if (b.closest('[data-testid^="racing-rider-"]')) return false;
      const br = b.getBoundingClientRect();
      return br.width > 0 && br.height > 0 && getComputedStyle(b).visibility !== "hidden";
    });
    window.scrollTo(0, 10_000);
    const scrollY = window.scrollY;
    window.scrollTo(0, 0);
    return {
      inner: window.innerHeight,
      top: r.top,
      height: r.height,
      docScroll: document.documentElement.scrollHeight,
      scrollY,
      maxBottom: Math.max(...buttons.map((b) => b.getBoundingClientRect().bottom)),
    };
  }, mode);

function expectFits(m: Awaited<ReturnType<typeof measure>>) {
  expect(m.top).toBe(0);
  expect(Math.abs(m.height - m.inner)).toBeLessThanOrEqual(1);
  expect(m.docScroll).toBeLessThanOrEqual(m.inner + 1);
  expect(m.scrollY).toBe(0);
  expect(m.maxBottom).toBeLessThanOrEqual(m.inner + 0.5);
}

for (const c of CASES) {
  test(`LIVE fits the visible viewport: ${c.name}`, async ({ browser }) => {
    const { defaultBrowserType: _ignored, ...device } = c.device as typeof c.device & { defaultBrowserType?: string };
    const context = await browser.newContext({ ...device, viewport: c.viewport });
    const page = await context.newPage();
    await openLiveDemo(page);

    expectFits(await measure(page, "cards"));

    // Headless Chromium can't tell vh from dvh, so also require the dvh rule on the LIVE container itself.
    const usesDvh = await page.evaluate(() => {
      const root = document.querySelector("div[data-entry-mode]") as HTMLElement;
      return [...document.styleSheets].some((s) => {
        try {
          return [...s.cssRules].some(
            (r) => r instanceof CSSStyleRule && r.style.height === "100dvh" && root.matches(r.selectorText),
          );
        } catch {
          return false;
        }
      });
    });
    expect(usesDvh).toBe(true);

    await page.getByTestId("mode-keypad").click();
    await expect(page.locator('div[data-entry-mode="keypad"]')).toBeVisible();
    await expect.poll(async () => (await measure(page, "keypad")).height).toBeGreaterThan(0);
    expectFits(await measure(page, "keypad"));

    await context.close();
  });
}
