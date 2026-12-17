/** VISION shadow mode against a real database: cameras, licence limit, observations, evidence, and NO effect on the race. */
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { grantPlatformAdmin } from "../../src/admin/platformAdmin";
import { env } from "../../src/config/env";
import { db } from "../../src/db/pool";
import { api, auth, newUser, publishRace, snapshot, startServer, stopServer, type RaceFixture, type TestUser } from "./helpers";

let admin: TestUser, race: RaceFixture;
const base = () => `/api/v1/races/${race.raceUuid}/vision`;
const cam = (id: string, extra: Record<string, unknown> = {}) => ({ cameraId: id, name: `Cam ${id.slice(0, 4)}`, role: "front", ...extra });
const beat = (b: object) => api().post(`${base()}/cameras/heartbeat`).set(auth(admin.token)).send(b);
const A = randomUUID(), B = randomUUID();

beforeAll(async () => {
  await startServer();
  (env as { VISION_ENABLED: boolean }).VISION_ENABLED = true;
  admin = await newUser("Beta Admin");
  await db.query(`UPDATE user_identities SET "emailVerified" = true WHERE "userId" = $1`, [admin.id]);
  await grantPlatformAdmin(db, admin.email);
  race = await publishRace(admin, 2, 3, 2);
  const account = (await db.one<{ accountId: string }>(`SELECT "accountId" FROM races WHERE uuid = $1`, [race.raceUuid]))!.accountId;
  expect((await api().put(`/api/v1/admin/customers/${account}/entitlements`).set(auth(admin.token)).send({ values: { "vision.enabled": true, "vision.maxCameras": 2 } })).status).toBe(200);
});
afterAll(async () => { (env as { VISION_ENABLED: boolean }).VISION_ENABLED = false; await stopServer(); });

describe("cameras and the licence", () => {
  it("registers two cameras, refuses a third, and lets a silent camera free its slot", async () => {
    expect((await beat(cam(A, { role: "front", evidenceCamera: true, models: ["ppocrv5-mobile", "ppocrv6-tiny"] }))).status).toBe(200);
    const r = await beat(cam(B, { role: "rear", evidenceCamera: true }));
    expect(r.status).toBe(200);
    expect(r.body.cameras.filter((c: { evidenceCamera: boolean }) => c.evidenceCamera)).toHaveLength(1); // one evidence camera per race
    const third = await beat(cam(randomUUID()));
    expect(third.status).toBe(409);
    expect(third.body.error?.code ?? third.body.code).toBe("camera_limit");
    await db.query(`UPDATE vision_cameras SET "lastSeenAt" = now() - interval '5 minutes' WHERE "cameraId" = $1`, [B]);
    expect((await beat(cam(randomUUID()))).status).toBe(200);
  });
  it("lists health, and only COMMISSAIRE_ONLY can be selected", async () => {
    const l = await api().get(`${base()}/cameras`).set(auth(admin.token));
    expect(l.body.cameras.find((c: { cameraId: string }) => c.cameraId === B).status).toBe("red");
    expect((await api().put(`${base()}/mode`).set(auth(admin.token)).send({ mode: "HYBRID" })).status).toBe(409);
    expect((await api().put(`${base()}/mode`).set(auth(admin.token)).send({ mode: "COMMISSAIRE_ONLY" })).status).toBe(200);
  });
});

describe("shadow observations never touch the race", () => {
  const obsId = randomUUID(), at = Date.now();
  const observation = () => ({ id: obsId, cameraId: A, trackId: 4, capturedAt: at, uncertaintyMs: 70, hasEvidence: true,
    reads: [{ model: "ppocrv5-mobile", strategy: "C", bib: String(race.riders[0]!.bibNumber), confidence: 0.9, reads: 3 }, { model: "ppocrv6-tiny", bib: null, confidence: 0.2, reads: 1 }] });
  it("stores observations idempotently, with the capture time kept apart from the receive time", async () => {
    const before = { seq: (await db.one<{ lastSeq: number }>(`SELECT "lastSeq" FROM races WHERE uuid = $1`, [race.raceUuid]))!.lastSeq, events: (await db.one<{ n: number }>(`SELECT count(*)::int AS n FROM race_events WHERE "raceUuid" = $1`, [race.raceUuid]))!.n, snap: JSON.stringify((await snapshot(admin, race.raceUuid)).riders) };
    const post = () => api().post(`${base()}/observations`).set(auth(admin.token)).send({ observations: [observation()] });
    expect((await post()).body.added).toBe(1);
    expect((await post()).body.added).toBe(0);
    const list = (await api().get(`${base()}/observations`).set(auth(admin.token))).body.observations;
    expect(list).toHaveLength(1);
    expect(Math.round(list[0].capturedAt)).toBe(at);
    expect(list[0].reads).toHaveLength(2);
    const after = { seq: (await db.one<{ lastSeq: number }>(`SELECT "lastSeq" FROM races WHERE uuid = $1`, [race.raceUuid]))!.lastSeq, events: (await db.one<{ n: number }>(`SELECT count(*)::int AS n FROM race_events WHERE "raceUuid" = $1`, [race.raceUuid]))!.n, snap: JSON.stringify((await snapshot(admin, race.raceUuid)).riders) };
    expect(after).toEqual(before); // the official race is byte-identical
  });
  it("evidence goes judge -> server (memory) -> camera -> judge, and 'unavailable' when the camera is silent", async () => {
    const req = await api().post(`${base()}/evidence/requests`).set(auth(admin.token)).send({ observationId: obsId });
    expect(req.status).toBe(202);
    const hb = await beat(cam(A));
    expect(hb.body.evidenceRequests).toEqual([{ id: req.body.id, observationId: obsId }]);
    expect((await api().get(`${base()}/evidence/requests/${req.body.id}`).set(auth(admin.token))).body.state).toBe("pending");
    const photo = Buffer.from([0xff, 0xd8, 0xff, 0xd9]);
    expect((await api().post(`${base()}/evidence/requests/${req.body.id}?cameraId=${A}`).set(auth(admin.token)).set("content-type", "image/jpeg").send(photo)).status).toBe(200);
    const got = await api().get(`${base()}/evidence/requests/${req.body.id}`).set(auth(admin.token));
    expect(got.body).toMatchObject({ state: "ready", contentType: "image/jpeg" });
    expect(Buffer.from(got.body.image, "base64").equals(photo)).toBe(true);
    expect(got.headers["cache-control"]).toMatch(/no-store/);
    await db.query(`UPDATE vision_cameras SET "lastSeenAt" = now() - interval '5 minutes' WHERE "cameraId" = $1`, [A]);
    const offline = await api().post(`${base()}/evidence/requests`).set(auth(admin.token)).send({ observationId: obsId });
    expect(offline.body).toMatchObject({ state: "unavailable", message: "Evidence currently unavailable" });
  });
  it("is closed to a non-administrator member", async () => {
    const other = await newUser("Other");
    expect((await api().get(`${base()}/observations`).set(auth(other.token))).status).toBe(404);
  });
});
