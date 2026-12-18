/**
 * VISION registration sources against a real database: a camera registers through the SAME race engine as a judge, the race's mode
 * decides which sources count, and one physical passage is one lap however many sources report it.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { grantPlatformAdmin } from "../../src/admin/platformAdmin";
import { env } from "../../src/config/env";
import { db } from "../../src/db/pool";
import { action, addMember, api, auth, newUser, publishRace, riderOf, send, snapshot, startServer, stopServer, type RaceFixture, type TestUser } from "./helpers";

const MIN = 60_000;
let admin: TestUser, judge: TestUser, race: RaceFixture, account: string, start: number;
const setMode = (mode: string, u = admin) => api().put(`/api/v1/races/${race.raceUuid}/vision/mode`).set(auth(u.token)).send({ mode });
const put = (values: unknown) => api().put(`/api/v1/admin/customers/${account}/entitlements`).set(auth(admin.token)).send({ values });
const at = (m: number, extraMs = 0) => new Date(start + m * MIN + extraMs).toISOString();
const lap = (u: TestUser, riderUuid: string, when: string, extra: Record<string, unknown> = {}) =>
  send(u, race.raceUuid, action(race.raceUuid, "AddLap", { riderUuid, ...extra }, { at: when })).then((r) => r[0]!);
const laps = async (riderUuid: string) => riderOf(await snapshot(admin, race.raceUuid), riderUuid)!.lapsCounter as number;

beforeAll(async () => {
  process.env.COMMISSAIRE_MEMBER_WRITES = "1";
  await startServer();
  (env as { VISION_ENABLED: boolean }).VISION_ENABLED = true;
  admin = await newUser("BetaAdmin");
  judge = await newUser("Judge");
  await db.query(`UPDATE user_identities SET "emailVerified" = true WHERE "userId" = $1`, [admin.id]);
  await grantPlatformAdmin(db, admin.email);
  race = await publishRace(admin, 2, 7, 5);
  await addMember(admin, race.raceUuid, judge, ["counter"]);
  account = (await db.one<{ accountId: string }>(`SELECT "accountId" FROM races WHERE uuid = $1`, [race.raceUuid]))!.accountId;
  expect((await put({ "vision.enabled": true, "vision.maxCameras": 3 })).status).toBe(200);
  start = Date.now() - 40 * MIN;
  expect((await send(admin, race.raceUuid, action(race.raceUuid, "WaveStarted", { heat: 1 }, { at: new Date(start).toISOString() })))[0]!.applied).toBe(true);
});
afterAll(async () => { delete process.env.COMMISSAIRE_MEMBER_WRITES; (env as { VISION_ENABLED: boolean }).VISION_ENABLED = false; await stopServer(); });

const rider = (i: number) => race.riders.filter((r) => r.heat === 1)[i]!.uuid;

describe("VISION registration sources", () => {
  it("HYBRID is the default: a camera lap counts, a judge's report of the same passage is a duplicate", async () => {
    expect((await api().get(`/api/v1/races/${race.raceUuid}/vision`).set(auth(admin.token))).body.mode).toBe("HYBRID");
    const cam = await lap(admin, rider(0), at(8), { source: "camera" });
    expect([cam.applied, cam.reason]).toEqual([true, null]);
    const manual = await lap(judge, rider(0), at(8, 1500));
    expect([manual.applied, manual.reason]).toEqual([false, "duplicate"]);
    expect(await laps(rider(0))).toBe(1);
  });

  it("the judge first, then the camera: still one lap, and the camera lap is the duplicate", async () => {
    const manual = await lap(judge, rider(1), at(8));
    expect(manual.applied).toBe(true);
    const cam = await lap(admin, rider(1), at(8, 900), { source: "camera" });
    expect([cam.applied, cam.reason]).toEqual([false, "duplicate"]);
    expect(await laps(rider(1))).toBe(1);
  });

  it("two cameras that report the same passage at the same instant produce one lap", async () => {
    const both = await Promise.all([lap(admin, rider(2), at(9), { source: "camera" }), lap(admin, rider(2), at(9, 300), { source: "camera" })]);
    expect(both.filter((r) => r.applied)).toHaveLength(1);
    expect(both.filter((r) => r.reason === "duplicate")).toHaveLength(1);
    expect(await laps(rider(2))).toBe(1);
  });

  it("only a verified platform administrator can register as a camera: a judge claiming to be a camera is refused", async () => {
    const r = await lap(judge, rider(3), at(9), { source: "camera" });
    expect([r.applied, r.reason]).toEqual([false, "forbidden"]);
    expect(await laps(rider(3))).toBe(0);
  });

  it("COMMISSAIRE_ONLY: the camera is refused, judges register as always", async () => {
    expect((await setMode("COMMISSAIRE_ONLY")).body.mode).toBe("COMMISSAIRE_ONLY");
    const cam = await lap(admin, rider(3), at(10), { source: "camera" });
    expect([cam.applied, cam.reason]).toEqual([false, "forbidden"]);
    expect((await lap(judge, rider(3), at(10, 500))).applied).toBe(true);
    expect(await laps(rider(3))).toBe(1);
  });

  it("CAMERA_ONLY: the camera registers; a judge's tapped lap is refused, a recovered passage is still accepted; earlier laps stay", async () => {
    expect((await setMode("CAMERA_ONLY")).body.mode).toBe("CAMERA_ONLY");
    expect(await laps(rider(3))).toBe(1); // changing the mode never rewrites what was accepted
    expect((await lap(judge, rider(4), at(11))).reason).toBe("forbidden");
    expect((await lap(admin, rider(4), at(11), { recovered: true, enteredAt: new Date().toISOString() })).applied).toBe(true);
    expect((await lap(admin, rider(5), at(11, 200), { source: "camera" })).applied).toBe(true);
    expect(await laps(rider(4))).toBe(1);
    expect(await laps(rider(5))).toBe(1);
  });

  it("a camera lap flagged as recovered is refused (it would skip the duplicate check)", async () => {
    const r = await lap(admin, rider(6), at(12), { source: "camera", recovered: true, enteredAt: new Date().toISOString() });
    expect([r.applied, r.reason]).toEqual([false, "forbidden"]);
    expect(await laps(rider(6))).toBe(0);
  });

  it("the mode cannot be set by a judge, and an unknown mode is refused", async () => {
    expect((await setMode("HYBRID", judge)).status).toBeGreaterThanOrEqual(403);
    expect((await setMode("NOPE")).status).toBe(400);
  });

  it("VISION off (master switch, then entitlement): cameras never register and judges always do", async () => {
    await setMode("HYBRID");
    (env as { VISION_ENABLED: boolean }).VISION_ENABLED = false;
    expect((await lap(admin, rider(0), at(20), { source: "camera" })).reason).toBe("forbidden");
    expect((await lap(judge, rider(0), at(20))).applied).toBe(true);
    (env as { VISION_ENABLED: boolean }).VISION_ENABLED = true;
    expect((await put({ "vision.enabled": false })).status).toBe(200);
    expect((await lap(admin, rider(1), at(20), { source: "camera" })).reason).toBe("forbidden");
    await setMode("CAMERA_ONLY").catch(() => null); // no longer reachable
    expect((await lap(judge, rider(1), at(20))).applied).toBe(true); // a stored CAMERA_ONLY never blocks judges once VISION is off
    expect((await put({ "vision.enabled": true })).status).toBe(200);
  });

  it("an unknown source value is refused as invalid", async () => {
    const r = await lap(admin, rider(0), at(30), { source: "robot" });
    expect([r.applied, r.reason]).toEqual([false, "invalid"]);
  });

  it("the report's reference lists accepted laps with their source, never duplicates or other people's data", async () => {
    const r = await api().get(`/api/v1/races/${race.raceUuid}/vision/reference`).set(auth(admin.token));
    expect(r.status).toBe(200);
    const laps = r.body.laps as { bib: string; tMs: number; source: string }[];
    const bibOf = (i: number) => String(race.riders.filter((x) => x.heat === 1)[i]!.bibNumber);
    expect(laps.filter((l) => l.bib === bibOf(0)).map((l) => l.source)).toEqual(expect.arrayContaining(["camera"]));
    expect(laps.filter((l) => l.bib === bibOf(1)).some((l) => l.source === "judge")).toBe(true);
    expect(laps.every((l) => /^\d+$/.test(l.bib) && l.tMs > 0)).toBe(true);
    expect((await api().get(`/api/v1/races/${race.raceUuid}/vision/reference`).set(auth(judge.token))).status).toBe(404);
  });
});
