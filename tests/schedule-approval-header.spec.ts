import { test, expect } from "@playwright/test";
import { APP, SHARED, mockCloud } from "./mockCloud";
import { gotoRaceMode } from "./helpers";

/** A finished wave waiting for approval: the status sits in the card's top line and every action stays reachable. */
for (const [width, lang] of [[320, "en"], [390, "he"]] as const) {
  test(`approval status never pushes the wave actions (${width}px, ${lang})`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await mockCloud(page);
    await page.route("**/api/v1/races/*/approvals", (r) => r.fulfill({ json: { approvals: [], canApprove: ["19999999-9999-4999-8999-999999999999"] } }));
    await page.evaluate(async (lng) => {
      localStorage.setItem("commissaire.language", lng);
      const db = await new Promise<IDBDatabase>((ok) => { const o = indexedDB.open("commissireDb"); o.onsuccess = () => ok(o.result); });
      const store = db.transaction("categories", "readwrite").objectStore("categories");
      const get = store.get(301);
      await new Promise<void>((ok) => { get.onsuccess = () => { store.put({ ...get.result, startedAt: Date.now() - 3_600_000 }).onsuccess = () => ok(); }; });
      db.close();
    }, lang);
    await page.goto(`${APP}/race/${SHARED}`);
    await gotoRaceMode(page, "Race");
    const backdrop = page.getByTestId("sheet-backdrop");
    if (await backdrop.isVisible()) await backdrop.click({ position: { x: 5, y: 5 } });

    await expect(page.locator("html")).toHaveAttribute("lang", lang);
    const card = page.getByTestId("timeline-wave-2");
    await card.scrollIntoViewIfNeeded();
    const box = (await card.boundingBox())!;
    for (const id of ["wave-act-approve-2", "wave-act-results-2", "wave-act-board-2"]) {
      const b = (await page.getByTestId(id).boundingBox())!;
      expect(b.x, id).toBeGreaterThanOrEqual(box.x);
      expect(b.x + b.width, id).toBeLessThanOrEqual(box.x + box.width + 0.5);
      expect(b.y + b.height, id).toBeLessThanOrEqual(box.y + box.height + 0.5);
    }
    await expect(card.locator('[data-part="actions"]').getByTestId("wave-act-approve-2")).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/approval-${width}-${lang}.png` });
  });
}
