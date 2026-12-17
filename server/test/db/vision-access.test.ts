/** VISION private beta (phase 1) against a real database: default off, master switch, entitlement, platform-admin-only. */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { grantPlatformAdmin } from "../../src/admin/platformAdmin";
import { env } from "../../src/config/env";
import { db } from "../../src/db/pool";
import { addMember, api, auth, newUser, publishRace, startServer, stopServer, type RaceFixture, type TestUser } from "./helpers";

let admin: TestUser, judge: TestUser, outsider: TestUser, race: RaceFixture, account: string;
const vision = (u: TestUser) => api().get(`/api/v1/races/${race.raceUuid}/vision`).set(auth(u.token));
const put = (values: unknown) => api().put(`/api/v1/admin/customers/${account}/entitlements`).set(auth(admin.token)).send({ values });

beforeAll(async () => {
  await startServer();
  admin = await newUser("Beta Admin");
  judge = await newUser("Judge");
  outsider = await newUser("Outsider");
  await db.query(`UPDATE user_identities SET "emailVerified" = true WHERE "userId" = $1`, [admin.id]);
  await grantPlatformAdmin(db, admin.email);
  race = await publishRace(admin, 1, 2, 1);
  await addMember(admin, race.raceUuid, judge, ["counter"]);
  account = (await db.one<{ accountId: string }>(`SELECT "accountId" FROM races WHERE uuid = $1`, [race.raceUuid]))!.accountId;
});
afterAll(async () => { (env as { VISION_ENABLED: boolean }).VISION_ENABLED = false; await stopServer(); });

describe("VISION access", () => {
  it("is off for everyone by default, with the master switch off or on", async () => {
    expect((await vision(admin)).body).toEqual({ enabled: false });
    (env as { VISION_ENABLED: boolean }).VISION_ENABLED = true;
    expect((await vision(admin)).body).toEqual({ enabled: false }); // customer still has no entitlement
  });
  it("a non-member learns nothing: 404, and 401 without a session", async () => {
    expect((await vision(outsider)).status).toBe(404);
    expect((await api().get(`/api/v1/races/${race.raceUuid}/vision`)).status).toBe(401);
  });
  it("an administrator enables it for a customer through Admin Management; only the administrator then has it", async () => {
    expect((await put({ "vision.enabled": true, "vision.maxCameras": 2 })).status).toBe(200);
    expect((await vision(admin)).body).toMatchObject({ enabled: true, maxCameras: 2, mode: "COMMISSAIRE_ONLY" });
    expect((await vision(judge)).body).toEqual({ enabled: false }); // entitlement alone is not enough during the private beta
  });
  it("the master switch off removes it from everyone again, and switching the entitlement off does too", async () => {
    (env as { VISION_ENABLED: boolean }).VISION_ENABLED = false;
    expect((await vision(admin)).body).toEqual({ enabled: false });
    (env as { VISION_ENABLED: boolean }).VISION_ENABLED = true;
    expect((await put({ "vision.enabled": null })).status).toBe(200);
    expect((await vision(admin)).body).toEqual({ enabled: false });
  });
  it("a revoked administrator loses it", async () => {
    await put({ "vision.enabled": true, "vision.maxCameras": 1 });
    await db.query(`UPDATE platform_admins SET "revokedAt" = now() WHERE "userId" = $1`, [admin.id]);
    expect((await vision(admin)).body).toEqual({ enabled: false });
  });
});
