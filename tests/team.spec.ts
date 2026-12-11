import { test, expect, type Page } from "@playwright/test";
import { acceptTerms } from "./helpers";

/** TEAM with a mocked API (server build on :3001): the race creator manages the team. */
const APP = process.env.E2E_SERVER_APP ?? "http://localhost:3001";
const SERVER = process.env.E2E_SERVER_URL ?? "http://localhost:4999";
const RACE = "11111111-1111-4111-8111-111111111111";

const ALL = { view: true, create: true, update: true, delete: true };
const SCREENS = ["info", "map", "schedule", "categories", "riders", "results", "start", "checkin", "board", "status", "live", "team", "settings"];
const ownerAccess = {
  isOwner: true, isCreator: true, memberWrites: false, roles: [], permissions: {}, waves: null, categories: null,
  screens: Object.fromEntries(SCREENS.map((s) => [s, ALL])),
};
const members = [
  { userId: "u1", name: "Owner One", email: "owner@test.invalid", roles: [], permissions: {}, isOwner: true, revokedAt: null },
  { userId: "u2", name: "David Cohen", email: "david@test.invalid", roles: ["counter"], permissions: {}, isOwner: false, revokedAt: null },
];

export async function signedInOwner(page: Page) {
  await page.route(`${SERVER}/**`, async (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname.replace("/api/v1", "");
    if (url.pathname.startsWith("/socket.io")) return route.abort();
    const snapshot = { lastSeq: 1, access: ownerAccess, race: { uuid: RACE, name: "Team Race", date: "2027-01-01" }, categories: [], riders: [] };
    const body: unknown =
      path === "/me" ? { user: { id: "u1", email: "owner@test.invalid", name: "Owner One", identities: [] } }
      : path === `/races/${RACE}/members` ? { members }
      : path === `/races/${RACE}/snapshot` ? snapshot
      : path === `/races/${RACE}/changes` ? snapshot
      : path === "/races" ? { races: [], removed: [] }
      : path === "/me/groups" ? { groups: [] }
      : path === "/me/contacts" ? { contacts: [] }
      : {};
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

test("the race creator opening TEAM directly gets team management, not a read-only card", async ({ page }) => {
  await signedInOwner(page);
  await page.goto(`${APP}/race/${RACE}/team`);
  await expect(page.getByTestId("member-writes-toggle")).toBeVisible();
  await expect(page.getByText("David Cohen")).toBeVisible();
  // Everything on the screen really takes a tap (nothing lies over the cards).
  await page.getByRole("button", { name: "Edit access" }).click();
});
