import { test, expect, type Page, type FrameLocator } from "@playwright/test";
import { acceptTerms } from "./helpers";

/** Everything the NORMAL app has stored: real localStorage keys and real IndexedDB rows. */
async function realData(page: Page) {
  return page.evaluate(async () => {
    const local = Object.keys(localStorage)
      .filter((k) => !k.startsWith("sim:"))
      .sort()
      .map((k) => [k, localStorage.getItem(k)]);
    const databases = (await indexedDB.databases()).map((d) => d.name!).filter((n) => !n.startsWith("sim:")).sort();
    const rows: Record<string, unknown> = {};
    for (const name of databases) {
      const db = await new Promise<IDBDatabase>((resolve) => {
        const open = indexedDB.open(name);
        open.onsuccess = () => resolve(open.result);
      });
      for (const store of Array.from(db.objectStoreNames)) {
        rows[`${name}.${store}`] = await new Promise((resolve) => {
          const all = db.transaction(store).objectStore(store).getAll();
          all.onsuccess = () => resolve(JSON.stringify(all.result));
        });
      }
      db.close();
    }
    return { local, databases, rows };
  });
}

const app = (page: Page): FrameLocator => page.frameLocator('[data-testid="sim-frame"]');

async function openSimulator(page: Page, stage: string) {
  await page.goto("/simulator.html");
  await page.getByTestId(`sim-stage-${stage}`).click();
}

test.describe("Training Simulator", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/");
    await acceptTerms(page);
  });

  test("records on the real LIVE screen without touching the real app's data or the network", async ({ page }) => {
    // A "real" app with something to protect: a session and a sync queue with one unsent entry.
    // (simulator.html runs no app code, so this works for guests and in server builds alike.)
    await page.goto("/simulator.html");
    await page.evaluate(async () => {
      localStorage.setItem("commissaire.live.session", "REAL-SESSION");
      await new Promise<void>((resolve) => {
        const open = indexedDB.open("realRaceData", 1);
        open.onupgradeneeded = () => open.result.createObjectStore("live_outbox", { autoIncrement: true });
        open.onsuccess = () => {
          const tx = open.result.transaction("live_outbox", "readwrite");
          tx.objectStore("live_outbox").add({ type: "LapRecorded", note: "unsent real lap" });
          tx.oncomplete = () => {
            open.result.close();
            resolve();
          };
        };
      });
    });
    const before = await realData(page);

    const forbidden: string[] = [];
    page.on("request", (r) => {
      const url = new URL(r.url());
      if (/\/(api|socket\.io)\//.test(url.pathname) || r.method() !== "GET" || url.hostname !== "localhost") forbidden.push(`${r.method()} ${r.url()}`);
    });

    await page.getByTestId("sim-stage-live").click();
    await expect(page.getByTestId("sim-bar")).toContainText("TRAINING MODE");
    const card = app(page).getByTestId("racing-rider-51");
    await expect(card).toHaveAttribute("data-laps", "3/6");
    await card.click();
    await expect(card).toHaveAttribute("data-laps", "4/6");

    // The app inside cannot reach the real storage, the API or another host.
    const frame = page.frames().find((f) => f.url().includes("simulator-app.html"))!;
    const probe = await frame.evaluate(async () => ({
      session: localStorage.getItem("commissaire.live.session"),
      api: await fetch("/api/v1/health").then(() => "sent", () => "blocked"),
      post: await fetch("/", { method: "POST" }).then(() => "sent", () => "blocked"),
      other: await fetch("https://example.com/").then(() => "sent", () => "blocked"),
    }));
    expect(probe).toEqual({ session: null, api: "blocked", post: "blocked", other: "blocked" });

    const after = await realData(page);
    expect(after).toEqual(before);
    expect(forbidden).toEqual([]);
    // The simulator's own sync queue stays empty too.
    const queued = await frame.evaluate(
      () =>
        new Promise<number>((resolve) => {
          const open = indexedDB.open("commissireDb");
          open.onsuccess = () => {
            const db = open.result;
            if (!db.objectStoreNames.contains("live_outbox")) return resolve(0);
            const count = db.transaction("live_outbox").objectStore("live_outbox").count();
            count.onsuccess = () => resolve(count.result);
          };
        })
    );
    expect(queued).toBe(0);

    await page.getByTestId("sim-exit").click();
    await page.waitForURL(/\/main$/);
  });

  test("each prepared stage opens its real screen", async ({ page }) => {
    await openSimulator(page, "schedule");
    await expect(app(page).getByTestId("wave-timeline")).toBeVisible();
    const select = page.getByTestId("sim-stage-select");
    await select.selectOption("checkin");
    await expect(app(page).getByTestId("wave-sheet")).toBeVisible();
    await select.selectOption("start");
    await expect(app(page).getByTestId("start-all").first()).toBeVisible();
    await select.selectOption("keypad");
    await expect(app(page).getByTestId("rapid-entry")).toBeVisible();
    await select.selectOption("board");
    await expect(app(page).getByTestId("board-refresh")).toBeVisible();
    await select.selectOption("finish");
    await expect(app(page).getByTestId("finish-flag").or(app(page).getByTestId("bell")).first()).toBeVisible();
    await select.selectOption("results");
    await expect(app(page).getByTestId("results-filter-btn")).toBeVisible();
  });

  test("automatic arrivals record laps in Cards and Keypad; Pause stops them; Reset starts over", async ({ page }) => {
    for (const stage of ["live", "keypad"]) {
      await openSimulator(page, stage);
      const frame = () => page.frames().find((f) => f.url().includes("simulator-app.html"))!;
      const laps = () =>
        frame().evaluate(
          () =>
            new Promise<number>((resolve) => {
              const open = indexedDB.open("commissireDb");
              open.onsuccess = () => {
                const all = open.result.transaction("riders").objectStore("riders").getAll();
                all.onsuccess = () => resolve(all.result.reduce((n: number, r: { lapsCounter: number }) => n + r.lapsCounter, 0));
              };
            })
        );
      await expect(app(page).locator("[data-entry-mode]")).toBeVisible();
      const start = await laps();
      await page.getByTestId("sim-speed").selectOption("20");
      await page.getByTestId("sim-arrivals").selectOption("auto");
      await expect.poll(laps, { timeout: 30_000 }).toBeGreaterThan(start + 1);

      await page.getByTestId("sim-pause").click();
      await page.waitForTimeout(1500);
      const paused = await laps();
      const clock = await page.getByTestId("sim-clock").textContent();
      await page.waitForTimeout(2500);
      expect(await laps()).toBe(paused);
      await expect(page.getByTestId("sim-clock")).toHaveText(clock!);

      await page.getByTestId("sim-arrivals").selectOption("manual");
      await page.getByTestId("sim-reset").click();
      await expect(app(page).locator("[data-entry-mode]")).toBeVisible();
      await expect.poll(laps).toBe(start);
    }
  });

  test("full race: check in, start, record, finish the wave, see the results", async ({ page }) => {
    test.setTimeout(150_000);
    await openSimulator(page, "full");
    const sim = app(page);
    await sim.getByTestId("wave-act-checkin-1").click();
    await sim.getByTestId("checkin-check-all").first().click();
    // Every start of the wave has its own button; Check-all covers one start list at a time.
    for (let i = 1; i < (await sim.getByTestId("checkin-check-all").count()); i++) await sim.getByTestId("checkin-check-all").nth(i).click();
    await sim.getByTestId("sheet-backdrop").click({ position: { x: 5, y: 5 } });

    await sim.getByTestId("wave-act-start-1").click();
    const start = sim.getByTestId("simple-start-group").first().getByTestId("start-all");
    await start.click();
    await expect(sim.getByTestId("simple-start-group").first()).toHaveAttribute("data-start-state", "started", { timeout: 20_000 });
    await sim.getByTestId("sheet-backdrop").click({ position: { x: 5, y: 5 } });

    await page.getByTestId("sim-speed").selectOption("20");
    await sim.getByTestId("wave-act-live-1").click();
    const card = sim.getByTestId("racing-rider-1");
    await expect(card).toHaveAttribute("data-laps", "0/7");
    await page.getByTestId("sim-arrivals").selectOption("auto");
    await expect(card).not.toHaveAttribute("data-laps", "0/7", { timeout: 40_000 });
    await page.getByTestId("sim-arrivals").selectOption("manual");

    await sim.getByTestId("finish-wave-btn").click();
    await sim.locator("#finish-wave-input").fill("FINISH");
    await sim.getByRole("button", { name: /Confirm Finish/i }).click();
    await expect(sim.getByTestId("wave-finished-tag")).toBeVisible({ timeout: 20_000 });

    await page.getByTestId("sim-stage-select").selectOption("results");
    await expect(sim.getByTestId("results-filter-btn")).toBeVisible();
  });
});
