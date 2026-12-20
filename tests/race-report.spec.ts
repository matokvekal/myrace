import { test, expect, type Page } from "@playwright/test";
import { acceptTerms } from "./helpers";

/** REPORT with a mocked API (server build on :3001): an entry, choosing it, the final report. */
const APP = process.env.E2E_SERVER_APP ?? "http://localhost:3001";
const SERVER = process.env.E2E_SERVER_URL ?? "http://localhost:4999";
const RACE = "22222222-2222-4222-8222-222222222222";

const SCREENS = ["info", "map", "schedule", "categories", "riders", "results", "start", "checkin", "board", "status", "live", "team", "settings"];
const access = {
  isOwner: true, isCreator: true, memberWrites: false, roles: [], permissions: {}, waves: null, categories: null,
  screens: Object.fromEntries(SCREENS.map((s) => [s, { view: true, create: true, update: true, delete: true }])),
};

async function mockApi(page: Page) {
  const entries: Record<string, unknown>[] = [];
  let final: unknown = null;
  await page.route(`${SERVER}/**`, async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.pathname.startsWith("/socket.io")) return route.abort();
    const path = url.pathname.replace("/api/v1", "");
    const snapshot = { lastSeq: 1, access, race: { uuid: RACE, name: "Report Race", date: "2027-01-01", location: "Carmel" }, categories: [], riders: [] };
    let body: unknown = {};
    if (path === "/me") body = { id: "u1", email: "owner@test.invalid", name: "Owner One", identities: [] };
    else if (path === `/races/${RACE}/reports` && request.method() === "POST") {
      const entry = { ...request.postDataJSON(), authorName: "Owner One", included: false, mine: true, history: [] };
      entries.push(entry);
      body = { entry };
    } else if (path === `/races/${RACE}/reports`) body = { entries, final, canAdd: true, canManage: true };
    else if (path.startsWith(`/races/${RACE}/reports/`)) {
      Object.assign(entries.find((e) => path.endsWith(String(e.id)))!, request.postDataJSON());
      body = { ok: true };
    } else if (path === `/races/${RACE}/report-final`) body = { final: (final = request.postDataJSON()) };
    else if (path === `/races/${RACE}/snapshot` || path === `/races/${RACE}/changes`) body = snapshot;
    else if (path === "/races") body = { races: [], removed: [] };
    await route.fulfill({ json: body });
  });
  await page.goto(`${APP}/`);
  await acceptTerms(page);
  await page.evaluate((race) => {
    localStorage.setItem("commissaire.live.session", JSON.stringify({ accessToken: "t", refreshToken: "r", user: { id: "u1", email: "owner@test.invalid", name: "Owner One", identities: [] } }));
    localStorage.setItem("commissaire.live.lastUserId", "u1");
    localStorage.setItem("commissaire.live.links", JSON.stringify({ [race]: { serverRaceUuid: race, lastSeq: 0, linkedAt: new Date().toISOString() } }));
    localStorage.setItem("commissaire.live.accountRaces.u1", JSON.stringify([race]));
  }, RACE);
}

test("an observation is saved, chosen and appears in the final report on a phone", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mockApi(page);
  await page.goto(`${APP}/race/${RACE}/report`);

  await page.getByTestId("report-rider").fill("12");
  await page.getByTestId("report-place").fill("Bridge");
  await page.getByTestId("report-body").fill("Took a shortcut");
  await page.getByTestId("report-save").click();
  await expect(page.getByTestId("report-entry")).toContainText("Took a shortcut");
  await expect(page.getByTestId("report-entry")).toContainText("Owner One");

  await page.getByTestId("report-include").check();
  await page.getByTestId("report-summary").fill("A clean race");
  await page.getByTestId("report-final-save").click();
  await page.getByTestId("report-preview").click();
  const doc = page.getByTestId("report-document");
  await expect(doc).toContainText("Took a shortcut");
  await expect(doc).toContainText("A clean race");
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/report-phone.png`, fullPage: true });

  const download = page.waitForEvent("download");
  await page.getByTestId("report-share").click();
  expect((await download).suggestedFilename()).toContain("Race report.csv");
});
