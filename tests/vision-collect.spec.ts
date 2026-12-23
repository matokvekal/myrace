import { test, expect, type Page } from "@playwright/test";
import { APP, SHARED, mockCloud } from "./mockCloud";
import { gotoRaceMode } from "./helpers";

/** The collector screen in a real browser with Chromium's fake camera and a mocked server: nothing leaves the machine. */
test.use({ permissions: ["camera"], launchOptions: { args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"] } });

const SERVER = process.env.E2E_SERVER_URL ?? "http://localhost:4999";
const COLLECT = /\/api\/v1\/(collect\/|races\/[^/]+\/collect\/)/;

async function mockCollect(page: Page, allowed: boolean) {
  const got = { frames: [] as number[], observations: [] as { frames: unknown[] }[], heartbeats: 0, crossingAt: 0 };
  const startedAt = Date.now() - 60_000;
  await page.route((url) => url.origin === SERVER && COLLECT.test(url.pathname), async (route) => {
    const request = route.request(), url = new URL(request.url());
    if (!allowed) return route.fulfill({ status: 404, json: { error: { code: "not_found", message: "Not found" } } });
    if (url.pathname.endsWith("/collect/access")) return route.fulfill({ json: { allowed: true, maxCameras: 4 } });
    if (url.pathname.endsWith("/heartbeat")) { got.heartbeats++; return route.fulfill({ json: { serverTime: Date.now() } }); }
    if (url.pathname.includes("/frames/")) {
      got.frames.push(request.postDataBuffer()?.length ?? 0);
      return route.fulfill({ json: { sha256: url.searchParams.get("sha256") } });
    }
    if (url.pathname.endsWith("/observations")) { got.observations.push(...request.postDataJSON().observations); return route.fulfill({ json: { stored: 1 } }); }
    if (url.pathname.endsWith("/gaps")) return route.fulfill({ json: { stored: 1 } });
    // The feed: wave 1 is running; one judge records bib 12 a few seconds after the first pictures.
    const after = Number(url.searchParams.get("after"));
    const crossing = got.crossingAt && after < 1
      ? [{ seq: 1, crossingId: "99999999-9999-4999-8999-999999999999", at: got.crossingAt, bib: 12, riderUuid: "r", wave: 1, lap: 1, judgeId: "u3", judgeDeviceId: "d", estimated: false, clockSuspect: false, cancelled: false }]
      : [];
    return route.fulfill({ json: { serverTime: Date.now(), lastSeq: got.crossingAt ? 1 : 0, more: false, cancelled: [], crossings: crossing,
      race: { name: "Shared Review Race", date: "2027-01-01", finalized: false, waves: [{ heat: 1, status: "running", startTime: "08:00", startedAt, finishedAt: null }] } } });
  });
  return got;
}

test("plugin menu → camera → position → GO: pictures are stored, matched to the judge crossing and uploaded", async ({ page }) => {
  test.setTimeout(180_000);
  await page.setViewportSize({ width: 390, height: 844 });
  await mockCloud(page);
  const got = await mockCollect(page, true);
  await page.goto(`${APP}/race/${SHARED}/heat/1`);
  await page.getByTestId("input-plugins-btn").click({ timeout: 60_000 }); // the dev server compiles LIVE on first use
  await page.getByTestId("plugin-vision-collect").click();
  await page.waitForURL(/vision-collect$/);

  // Preview at once, then the position is chosen on the picture.
  await expect.poll(() => page.getByTestId("collect-video").evaluate((v: HTMLVideoElement) => v.videoWidth)).toBeGreaterThan(0);
  await expect(page.getByTestId("collect-go")).toBeDisabled();
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/collect-position.png` });
  await page.getByTestId("collect-rear-left").click();
  await page.getByTestId("collect-go").click();
  await expect(page.getByTestId("collect-page")).toHaveAttribute("data-phase", "COLLECTING");
  await expect(page.getByTestId("collect-activity")).toHaveAttribute("data-on", "true");

  await page.waitForTimeout(6000);
  got.crossingAt = Date.now() - 500;
  await expect(page.getByTestId("collect-crossings")).toHaveText("1");
  await expect.poll(async () => Number(await page.getByTestId("collect-images").textContent())).toBeGreaterThanOrEqual(13);
  await expect.poll(() => got.observations.length, { timeout: 40_000 }).toBe(1);
  expect(got.observations[0]!.frames.length).toBe(got.frames.length);
  expect(Math.min(...got.frames)).toBeGreaterThan(1000);
  await expect(page.getByTestId("collect-pending")).toHaveText("0");
  expect(got.heartbeats).toBeGreaterThan(0);
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/collect-running.png` });
  await page.setViewportSize({ width: 844, height: 390 });
  await expect(page.getByTestId("collect-stop")).toBeInViewport();
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/collect-landscape.png` });

  // A reload (or a phone that restarted the app) continues by itself.
  page.on("dialog", (d) => void d.accept());
  await page.reload();
  await expect(page.getByTestId("collect-page")).toHaveAttribute("data-phase", "COLLECTING");
  await expect(page.getByTestId("collect-crossings")).toHaveText("1");

  // Leaving needs a confirmation.
  await page.getByTestId("collect-close").click();
  await page.getByTestId("collect-keep").click();
  await page.getByTestId("collect-stop").click();
  await page.getByTestId("collect-confirm").click();
  await expect(page.getByTestId("collect-go")).toBeVisible();
});

test("Schedule → Manage offers the same entry, to set a camera up before the start", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mockCloud(page);
  await mockCollect(page, true);
  await page.goto(`${APP}/race/${SHARED}`);
  await gotoRaceMode(page, "Race");
  const backdrop = page.getByTestId("sheet-backdrop");
  if (await backdrop.isVisible()) await backdrop.click({ position: { x: 5, y: 5 } });
  await page.getByTestId("schedule-manage").click();
  await page.getByTestId("schedule-manage-vision-collect").click();
  await expect(page.getByTestId("collect-go")).toBeVisible();
});

test("an account without permission sees no entry and no camera", async ({ page }) => {
  await mockCloud(page);
  await mockCollect(page, false);
  await page.goto(`${APP}/race/${SHARED}/heat/1`);
  await page.getByTestId("input-plugins-btn").click();
  await expect(page.getByTestId("input-plugins-menu")).toBeVisible();
  await expect(page.getByTestId("plugin-vision-collect")).toHaveCount(0);
  await page.goto(`${APP}/race/${SHARED}/vision-collect`);
  await expect(page.getByText("Not available.")).toBeVisible();
  await expect(page.locator("video")).toHaveCount(0);
});
