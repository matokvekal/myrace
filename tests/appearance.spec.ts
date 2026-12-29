import { test, expect, type Page } from "@playwright/test";
import { acceptTerms, openPrefsGroup } from "./helpers";

/**
 * Classic | Modern appearance of My Races: one set of data and actions under two looks. Switching must not
 * reload the page or change anything stored.
 */

/** Everything the app keeps in IndexedDB, as text. */
const snapshot = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<string>((resolve, reject) => {
        const open = indexedDB.open("commissireDb");
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const db = open.result;
          const out: Record<string, unknown> = {};
          const names = Array.from(db.objectStoreNames);
          const tx = db.transaction(names, "readonly");
          for (const name of names) {
            const req = tx.objectStore(name).getAll();
            req.onsuccess = () => (out[name] = req.result);
          }
          tx.oncomplete = () => {
            db.close();
            resolve(JSON.stringify(names.sort().map((n) => [n, out[n]])));
          };
        };
      }),
  );

async function switchTo(page: Page, design: "classic" | "modern") {
  await page.getByRole("button", { name: "Open menu" }).click();
  await openPrefsGroup(page);
  if (!(await page.getByTestId(`appearance-${design}`).isVisible())) await page.getByTestId("prefs-appearance").click();
  await page.getByTestId(`appearance-${design}`).click();
  await expect(page.locator(`[data-appearance="${design}"]`)).toBeVisible();
  await page.getByRole("button", { name: "Close menu" }).click();
}

async function demoOnMain(page: Page) {
  await page.goto("/main");
  await acceptTerms(page);
  await page.getByRole("button", { name: /Try Demo Race/i }).click();
  await page.waitForURL(/\/race\/demo-race-99001/);
  await page.goto("/main");
  await expect(page.getByRole("button", { name: "See All" })).toBeVisible();
}

test.describe("Appearance: Classic and Modern", () => {
  test("Classic is the default; switching needs no reload and changes no data; the choice persists", async ({ page }) => {
    await demoOnMain(page);
    await expect(page.locator('[data-appearance="classic"]')).toBeVisible();

    const before = await snapshot(page);
    await page.evaluate(() => ((window as unknown as { marker: number }).marker = 1));
    await switchTo(page, "modern");
    await expect(page.getByTestId("modern-header")).toBeVisible();
    await switchTo(page, "classic");
    await expect(page.getByTestId("modern-header")).toHaveCount(0);
    await switchTo(page, "modern");
    expect(await page.evaluate(() => (window as unknown as { marker?: number }).marker)).toBe(1);
    expect(await snapshot(page)).toBe(before);

    await page.reload();
    await expect(page.getByTestId("modern-header")).toBeVisible();
    expect(await snapshot(page)).toBe(before);
  });

  test("a favourite, search, filter and opening a race work the same in both", async ({ page }) => {
    await demoOnMain(page);
    await switchTo(page, "modern");

    // Favourite in Modern, seen by Modern's Saved and by Classic's See All.
    const fav = page.getByRole("button", { name: "favorite", exact: true }).first();
    const wasFavourite = (await fav.getAttribute("aria-pressed")) === "true";
    if (!wasFavourite) await fav.click();
    await page.getByRole("button", { name: "Show favorites" }).click();
    await expect(page.getByTestId("modern-list").locator("[data-race]")).toHaveCount(1);
    await page.getByRole("button", { name: "Show favorites" }).click();

    await switchTo(page, "classic");
    await page.getByRole("button", { name: "See All" }).click();
    await page.getByRole("button", { name: "Show favorites" }).click();
    await expect(page.getByRole("button", { name: "favorite", exact: true })).toHaveCount(1);
    await switchTo(page, "modern");
    // The list state is shared: still the favourites list.
    await expect(page.getByTestId("modern-list").locator("[data-race]")).toHaveCount(1);
    await page.getByRole("button", { name: "Show favorites" }).click();
    await page.getByTestId("modern-list").getByRole("button", { name: "My Races" }).click();

    await page.getByTestId("modern-search").fill("no such race");
    await expect(page.getByText(/No races match/)).toBeVisible();
    await page.getByTestId("modern-search").fill("");

    await page.getByTestId("dash-filter-open").click();
    await page.getByTestId("race-filter-name").fill("no such race");
    await page.getByTestId("race-filter-close").click();
    await expect(page.getByTestId("dash-active-empty")).toBeVisible();
    await page.getByTestId("dash-filter-open").click();
    await page.getByTestId("race-filter-clear").click();
    await page.getByTestId("race-filter-close").click();

    await page.locator("[data-race] > button").first().click();
    await page.waitForURL(/\/race\//);
  });

  test("the Modern menu offers the existing entries, and Add opens Create Race", async ({ page }) => {
    await demoOnMain(page);
    await switchTo(page, "modern");

    await page.getByRole("button", { name: "Open menu" }).click();
    const menu = page.getByRole("dialog", { name: "Menu" });
    for (const name of ["My Races", "Home", "Contact & Support"]) await expect(menu.getByRole("button", { name, exact: true })).toBeVisible();
    await expect(menu.getByRole("link", { name: "Download start-list template" })).toBeVisible();
    await expect(menu.getByRole("link", { name: "info@commissaire.us" })).toBeVisible();
    await openPrefsGroup(page);
    for (const prefs of ["prefs-appearance", "prefs-language", "prefs-timing"]) await expect(menu.getByTestId(prefs)).toBeVisible();
    await page.keyboard.press("Escape");

    await page.getByTestId("modern-add").click();
    await expect(page.getByTestId("modern-header")).toHaveCount(0);
  });

  test("a downloaded (view-only) race survives switching and is removed the same two-tap way", async ({ page }) => {
    await demoOnMain(page);
    await page.evaluate(
      () =>
        new Promise<void>((resolve, reject) => {
          const open = indexedDB.open("commissireDb");
          open.onerror = () => reject(open.error);
          open.onsuccess = () => {
            const db = open.result;
            const tx = db.transaction("races", "readwrite");
            tx.objectStore("races").put({ id: 4242, uuid: "downloaded-1", name: "Downloaded Cup", date: "01/06/2026", time: "09:00", location: "Arad", status: "finished", heat: "1", type: "", owner: "", image: "", isActive: true, isFavorite: false, viewOnly: true, createdAt: new Date(), lastUpdateAt: new Date() });
            tx.oncomplete = () => {
              db.close();
              resolve();
            };
          };
        }),
    );
    await page.reload();
    await expect(page.getByRole("button", { name: "See All" })).toBeVisible();
    const before = await snapshot(page);

    await switchTo(page, "modern");
    await page.getByRole("button", { name: "See All" }).click();
    const row = page.locator('[data-race="downloaded-1"]');
    await expect(row.getByRole("button", { name: "remove downloaded race" })).toBeVisible();
    await switchTo(page, "classic");
    await expect(page.getByRole("button", { name: "remove downloaded race" })).toHaveCount(1);
    await switchTo(page, "modern");
    expect(await snapshot(page)).toBe(before);

    // The Download a Race dialog is the same one.
    await page.getByTestId("modern-list").getByRole("button", { name: "Download", exact: true }).click();
    await expect(page.getByText(/Download/i).first()).toBeVisible();
    await page.reload();
    await page.getByRole("button", { name: "See All" }).click();

    await row.getByRole("button", { name: "remove downloaded race" }).click();
    await row.getByRole("button", { name: "tap again to remove" }).click();
    await expect(row).toHaveCount(0);
    expect(await snapshot(page)).not.toContain("downloaded-1");
    await switchTo(page, "classic");
    await expect(page.getByText("Downloaded Cup")).toHaveCount(0);
  });

  test("previous cards: empty states, a distinct status on each card, and no card stretched across a wide screen", async ({ page }) => {
    await page.setViewportSize({ width: 1920, height: 1080 });
    await page.goto("/main");
    await acceptTerms(page);
    await page.evaluate(() => localStorage.setItem("commissaire.appearance.v1", JSON.stringify({ state: { appearance: "modern" }, version: 0 })));
    await page.evaluate(() => localStorage.setItem("commissaire.raceCards.v1", JSON.stringify({ state: { design: "previous" }, version: 0 })));
    await page.reload();
    const empty = page.locator('[data-empty="organizer"]');
    // One Create control only: the header's +.
    await expect(page.getByRole("button", { name: /Create new race/ })).toHaveCount(1);
    await expect(page.getByTestId("modern-add")).toBeVisible();
    await expect(empty.getByRole("button", { name: /Try Demo Race/ })).toBeVisible();

    const put = (id: number, status: string) =>
      page.evaluate(
        ({ id, status }) =>
          new Promise<void>((resolve, reject) => {
            const open = indexedDB.open("commissireDb");
            open.onerror = () => reject(open.error);
            open.onsuccess = () => {
              const db = open.result;
              const tx = db.transaction("races", "readwrite");
              tx.objectStore("races").put({ id, uuid: `state-${id}`, name: `Race ${id}`, date: "01/06/2099", time: "09:00", location: "Arad", status, heat: "1", type: "", owner: "", image: "", isActive: true, isFavorite: false, createdAt: new Date(), lastUpdateAt: new Date() });
              tx.oncomplete = () => {
                db.close();
                resolve();
              };
            };
          }),
        { id, status },
      );

    // Only completed races: they are listed straight away, with no empty panel and no second Create button.
    await put(1, "finished");
    await page.reload();
    await expect(page.locator('[data-race="state-1"] [data-status="finished"]')).toBeVisible();
    await expect(page.getByTestId("dash-active-empty")).toHaveCount(0);
    await expect(page.getByRole("button", { name: /Create new race/ })).toHaveCount(1);
    await expect(page.getByRole("button", { name: "See All" })).toBeVisible();
    // Status filters live in the filter popup.
    await expect(page.getByRole("button", { name: "Upcoming", exact: true })).toHaveCount(0);
    await page.getByTestId("dash-filter-open").click();
    await page.getByTestId("race-filter-finished").click();
    await page.getByTestId("race-filter-close").click();
    await expect(page.locator('[data-race="state-1"]')).toBeVisible();
    await page.getByTestId("dash-filter-open").click();
    await page.getByTestId("race-filter-clear").click();
    await page.getByTestId("race-filter-close").click();

    await put(2, "running");
    await page.reload();
    await expect(page.locator('[data-race="state-2"] [data-status="running"]')).toHaveCSS("background-color", "rgb(25, 227, 107)");
    const width = await page.locator('[data-race="state-2"]').evaluate((e) => e.getBoundingClientRect().width);
    expect(width).toBeLessThan(420);
  });

  test("race day cards: empty states, a distinct status on each card, and no card stretched across a wide screen", async ({ page }) => {
    await page.setViewportSize({ width: 1920, height: 1080 });
    await page.goto("/main");
    await acceptTerms(page);
    await page.evaluate(() => localStorage.setItem("commissaire.appearance.v1", JSON.stringify({ state: { appearance: "modern" }, version: 0 })));
    await page.reload();
    const empty = page.locator('[data-empty="organizer"]');
    // One Create control only: the header's +.
    await expect(page.getByRole("button", { name: /Create new race/ })).toHaveCount(1);
    await expect(page.getByTestId("modern-add")).toBeVisible();
    await expect(empty.getByRole("button", { name: /Try Demo Race/ })).toBeVisible();

    const put = (id: number, status: string) =>
      page.evaluate(
        ({ id, status }) =>
          new Promise<void>((resolve, reject) => {
            const open = indexedDB.open("commissireDb");
            open.onerror = () => reject(open.error);
            open.onsuccess = () => {
              const db = open.result;
              const tx = db.transaction("races", "readwrite");
              tx.objectStore("races").put({ id, uuid: `state-${id}`, name: `Race ${id}`, date: "01/06/2099", time: "09:00", location: "Arad", status, heat: "1", type: "", owner: "", image: "", isActive: true, isFavorite: false, createdAt: new Date(), lastUpdateAt: new Date() });
              tx.oncomplete = () => {
                db.close();
                resolve();
              };
            };
          }),
        { id, status },
      );

    // Only completed races: they are listed straight away, with no empty panel and no second Create button.
    await put(1, "finished");
    await page.reload();
    await expect(page.locator('[data-race="state-1"] [data-status="finished"]')).toBeVisible();
    await expect(page.getByTestId("dash-active-empty")).toHaveCount(0);
    await expect(page.getByRole("button", { name: /Create new race/ })).toHaveCount(1);
    await expect(page.getByRole("button", { name: "See All" })).toBeVisible();
    // Status filters live in the filter popup.
    await expect(page.getByRole("button", { name: "Upcoming", exact: true })).toHaveCount(0);
    await page.getByTestId("dash-filter-open").click();
    await page.getByTestId("race-filter-finished").click();
    await page.getByTestId("race-filter-close").click();
    await expect(page.locator('[data-race="state-1"]')).toBeVisible();
    await page.getByTestId("dash-filter-open").click();
    await page.getByTestId("race-filter-clear").click();
    await page.getByTestId("race-filter-close").click();

    await put(2, "running");
    await page.reload();
    await expect(page.locator('[data-race="state-2"] [data-status="running"]')).toHaveCSS("background-color", "rgb(0, 112, 58)");
    const width = await page.locator('[data-race="state-2"]').evaluate((e) => e.getBoundingClientRect().width);
    expect(width).toBeLessThanOrEqual(1040); // the current race is one wide card, capped
    await put(3, "upcoming");
    await page.reload();
    await expect(page.locator('[data-race="state-3"] [data-status="notStarted"]')).toHaveCSS("background-color", "rgb(228, 237, 251)");
    expect(await page.locator('[data-race="state-3"]').evaluate((e) => e.getBoundingClientRect().width)).toBeLessThan(540);
    // A click on the name opens the race.
    await page.getByText("Race 3").click();
    await expect(page).toHaveURL(/\/race\/state-3/);
  });

  test("if the Modern screens can't be downloaded, Classic stays and the choice is kept", async ({ page }) => {
    await page.route(/\/main\/modern\/Modern(Home|Header)\.tsx/, (route) => route.abort());
    await demoOnMain(page);
    await page.getByRole("button", { name: "Open menu" }).click();
    await openPrefsGroup(page);
    await page.getByTestId("prefs-appearance").click();
    await page.getByTestId("appearance-modern").click();
    await expect(page.locator('[data-appearance="classic"]')).toBeVisible();
    await expect(page.getByRole("button", { name: "Open menu" })).toBeVisible();
    await expect(page.getByRole("button", { name: "See All" })).toBeAttached();
    expect(await page.evaluate(() => localStorage.getItem("commissaire.appearance.v1"))).toContain("modern");
  });

  test("Download a Race: full width on a phone, compact and centred on wider screens, in both directions", async ({ page }) => {
    await demoOnMain(page);
    await switchTo(page, "modern");
    const button = page.getByRole("button", { name: /Download a Race/ });
    for (const dir of ["ltr", "rtl"]) {
      for (const width of [320, 360, 390, 430, 700, 820, 1024, 1366, 1920]) {
        await page.setViewportSize({ width, height: 800 });
        await page.evaluate((d) => document.documentElement.setAttribute("dir", d), dir);
        const box = await button.evaluate((el) => {
          const own = el.getBoundingClientRect();
          const section = el.parentElement!;
          const outer = section.getBoundingClientRect();
          const pad = parseFloat(getComputedStyle(section).paddingLeft);
          return { left: own.left - outer.left - pad, right: outer.right - pad - own.right, width: own.width, room: outer.width - 2 * pad };
        });
        const at = `${dir} ${width}px`;
        expect(Math.abs(box.left - box.right), at).toBeLessThan(2);
        if (width < 500) expect(Math.abs(box.width - box.room), at).toBeLessThan(2);
        else expect(box.width, at).toBeLessThan(460);
      }
    }
  });
});
