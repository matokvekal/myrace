import { expect, type Page } from "@playwright/test";
import { acceptTerms } from "./helpers";

/**
 * A stand-in for the server, in the browser only (no database, nothing leaves the machine): a signed-in
 * race creator, one shared race with a team and a report, and one race that exists only on this device.
 */
export const APP = process.env.E2E_SERVER_APP ?? "http://localhost:3001";
const SERVER = process.env.E2E_SERVER_URL ?? "http://localhost:4999";
export const SHARED = "33333333-3333-4333-8333-333333333333";
export const LOCAL = "44444444-4444-4444-8444-444444444444";
const UPLOADED = "55555555-5555-4555-8555-555555555555";

const SCREENS = ["info", "map", "schedule", "categories", "riders", "results", "start", "checkin", "board", "status", "live", "team", "settings"];
const access = {
  isOwner: true, isCreator: true, memberWrites: false, roles: [], permissions: {}, waves: null, categories: null,
  screens: Object.fromEntries(SCREENS.map((s) => [s, { view: true, create: true, update: true, delete: true }])),
};
const user = { id: "u1", email: "owner@test.invalid", name: "Owner One", identities: [] };

type Entry = Record<string, any>;

export async function mockCloud(page: Page) {
  const members: Entry[] = [
    { userId: "u1", name: "Owner One", email: "owner@test.invalid", roles: [], permissions: {}, isOwner: true, revokedAt: null },
    { userId: "u2", name: "David Cohen", email: "david@test.invalid", roles: ["viewer"], permissions: {}, isOwner: false, revokedAt: null, synced: true },
    { userId: "u3", name: "Noa Levi", email: "noa@test.invalid", roles: ["counter"], permissions: {}, isOwner: false, revokedAt: null, synced: false },
    { userId: "u4", name: "Ron Bar", email: "ron@test.invalid", roles: ["checkin"], permissions: {}, isOwner: false, revokedAt: "2026-12-01T10:00:00Z" },
  ];
  const pending: Entry[] = [{ id: "p1", name: "Maya Katz", email: "maya@test.invalid", roles: ["start", "checkin"], permissions: {} }];
  const reports: Record<string, Entry[]> = {
    [SHARED]: [{ id: "66666666-6666-4666-8666-666666666666", authorName: "David Cohen", rider: "12", location: "Bridge", body: "Took a shortcut", recordedAt: new Date().toISOString(), included: false, mine: false, history: [] }],
  };
  const finals: Record<string, unknown> = {};
  const published: string[] = [];

  await page.route(`${SERVER}/**`, async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.pathname.startsWith("/socket.io")) return route.abort();
    const method = request.method();
    const [, root, race, area, id] = url.pathname.replace("/api/v1", "").split("/");
    const input = () => request.postDataJSON();
    let body: unknown = {};
    if (root === "me") body = !race ? user : race === "groups" ? { groups: [] } : race === "contacts" ? { contacts: [] } : race === "judges" ? { judges: [{ userId: "u9", name: "Tal Mor", email: "tal@test.invalid", races: 2 }] } : {};
    else if (root === "races" && !race) body = { races: [], removed: [] };
    else if (race === "publish") {
      published.push(input().race.name);
      body = { race: { uuid: UPLOADED } };
    } else if (area === "members" && (url.pathname.endsWith("/history"))) {
      body = { judge: { userId: id, name: "Judge", email: null }, races: [{ raceUuid: race, name: "Demo race", date: "2026-12-12", location: "Park", roles: ["counter"], status: "participated", invitedAt: "2026-12-10T08:00:00Z", invitedBy: "Owner One", joinedAt: "2026-12-10T09:00:00Z", assignedBy: "Owner One", removedAt: null, actions: 14,
        timeline: [{ at: "2026-12-10T08:00:00Z", kind: "invited", roles: ["counter"], by: "Owner One" }, { at: "2026-12-10T09:00:00Z", kind: "joined", roles: ["counter"], by: "Owner One" }] }] };
    } else if (area === "members" && url.pathname.endsWith("/restore")) {
      Object.assign(members.find((m) => m.userId === id)!, { revokedAt: null });
      body = { ok: true };
    } else if (area === "assignments") {
      const { people, roles } = input();
      for (const p of people) pending.push({ id: `p${pending.length + 1}`, name: p.name ?? "Existing judge", email: p.email ?? null, roles, permissions: {} });
      body = { results: people.map((_: unknown, i: number) => ({ ref: String(i), status: "pending" })) };
    } else if (area === "members") {
      if (method === "PATCH") Object.assign(members.find((m) => m.userId === id)!, input());
      if (method === "DELETE") members.find((m) => m.userId === id)!.revokedAt = new Date().toISOString();
      body = { members, pending };
    } else if (area === "invitations" && method === "POST") {
      body = { invitations: [{ id: "demo", url: `${APP}/invite/demo-link`, qrSvg: "" }] };
    } else if (area === "report-final") body = { final: (finals[race] = input()) };
    else if (area === "reports") {
      const list = (reports[race] ??= []);
      const entry = list.find((e) => e.id === id);
      if (method === "POST") {
        const added = input();
        if (!list.some((e) => e.id === added.id)) list.push({ ...added, authorName: user.name, included: false, mine: true, history: [] });
        body = {};
      } else if (method === "PUT" && entry) {
        const { rider, location, body: text, editedAt } = input();
        entry.history.push({ rider: entry.rider, location: entry.location, body: entry.body, replacedAt: editedAt });
        Object.assign(entry, { rider, location, body: text, editedAt });
      } else if (method === "PATCH" && entry) Object.assign(entry, input());
      else body = { entries: list, final: finals[race] ?? null, canAdd: true, canManage: true };
    } else if (area === "snapshot" || area === "changes") {
      body = { lastSeq: 0, access, events: [], race: { uuid: race, name: race === SHARED ? "Shared Review Race" : "Local Review Race", date: "2027-01-01" }, categories: [], riders: [] };
    }
    await route.fulfill({ json: body });
  });

  await page.goto(`${APP}/main`);
  await acceptTerms(page);
  // The app creates its database; opening it before that would create an empty one.
  await expect
    .poll(() => page.evaluate(async () => (await indexedDB.databases()).find((d) => d.name === "commissireDb")?.version ?? 0))
    .toBeGreaterThanOrEqual(10);
  await page.evaluate(
    async ({ shared, local, user }) => {
      localStorage.setItem("commissaire.live.session", JSON.stringify({ accessToken: "t", refreshToken: "r", user }));
      localStorage.setItem("commissaire.live.lastUserId", user.id);
      localStorage.setItem("commissaire.live.links", JSON.stringify({ [shared]: { serverRaceUuid: shared, lastSeq: 0, linkedAt: new Date().toISOString(), idRepair: 1 } }));
      localStorage.setItem("commissaire.live.accountRaces.u1", JSON.stringify([shared]));
      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        const open = indexedDB.open("commissireDb");
        open.onsuccess = () => resolve(open.result);
        open.onerror = () => reject(open.error);
      });
      const tx = db.transaction(["races", "categories", "riders"], "readwrite");
      [[shared, "Shared Review Race", 1], [local, "Local Review Race", 2]].forEach(([uuid, name, n]) => {
        const i = n as number;
        tx.objectStore("races").put({ id: i, uuid, name, date: "2027-01-01", time: "08:00", location: "Carmel", status: "upcoming" });
        tx.objectStore("categories").put({ id: 100 + i, uuid: `${i}7777777-7777-4777-8777-777777777777`, raceUuid: uuid, name: "Elite", heat: 1, laps: 3, startTime: "08:00", status: "upcoming" });
        tx.objectStore("riders").put({ id: 200 + i, uuid: `${i}8888888-8888-4888-8888-888888888888`, raceUuid: uuid, bibNumber: 12, firstName: "Noa", lastName: "Levi", category: "Elite", heat: 1, status: "standing", totalLaps: 3 });
        // A finished wave on the shared race, so Results and the figures have something to show. Not on the
        // local one: a race can only be uploaded before its first wave starts.
        if (uuid === shared) {
          tx.objectStore("categories").put({ id: 300 + i, uuid: `${i}9999999-9999-4999-8999-999999999999`, raceUuid: uuid, name: "Masters", heat: 2, laps: 2, startTime: "09:00", status: "finished" });
          [["Dan", "Mizrahi", "finished", 2], ["Yael", "Katz", "finished", 2], ["Omer", "Peretz", "DNF", 1]].forEach(([firstName, lastName, status, laps], n) => {
            tx.objectStore("riders").put({ id: 400 + i * 10 + n, uuid: `${i}${n}000000-0000-4000-8000-000000000000`, raceUuid: uuid, bibNumber: 21 + n, firstName, lastName, category: "Masters", heat: 2, status, totalLaps: 2, lapsCounter: laps, position_category: n + 1, elapsedTimeFromStart: `00:${40 + n}:00` });
          });
        }
      });
      await new Promise<void>((resolve, reject) => {
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
      db.close();
    },
    { shared: SHARED, local: LOCAL, user },
  );
  return { reports, finals, published, members };
}
