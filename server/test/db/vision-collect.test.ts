/**
 * VISION COLLECT against a real database: who may use it, what the read-only feed says about judge events, the four-camera limit,
 * idempotent uploads, the export, and that the race itself is never changed by any of it.
 */
import { createHash, randomUUID } from "node:crypto";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { grantPlatformAdmin } from "../../src/admin/platformAdmin";
import { env } from "../../src/config/env";
import { db } from "../../src/db/pool";
import { checkStorage, unsafeDir } from "../../src/collect/storage";
import { serverRoot } from "../../src/lib/paths";
import { action, addMember, api, auth, newUser, publishRace, send, startServer, stopServer, type RaceFixture, type TestUser } from "./helpers";

const MIN = 60_000;
const settings = env as { VISION_COLLECT_ENABLED: boolean; VISION_COLLECT_DIR: string; VISION_COLLECT_USERS: string[] };
/** As the server starts with nothing configured, read before the test switches anything on. */
const shipped = { enabled: env.VISION_COLLECT_ENABLED, users: [...env.VISION_COLLECT_USERS] };
let owner: TestUser, judge: TestUser, otherAdmin: TestUser, race: RaceFixture, start: number, dir: string;

const at = (m: number, extraMs = 0) => new Date(start + m * MIN + extraMs).toISOString();
const base = () => `/api/v1/races/${race.raceUuid}/collect`;
const feed = async (after = 0, u = owner) => (await api().get(`${base()}/feed?after=${after}`).set(auth(u.token))).body;
const beat = (cameraId: string, u = owner) =>
  api().post(`${base()}/heartbeat`).set(auth(u.token)).send({ cameraId, name: `Cam ${cameraId.slice(0, 4)}`, position: "front-left", stats: { pendingUploads: 0 } });
const jpeg = (n: number) => Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(200, n)]);
const sha = (b: Buffer) => createHash("sha256").update(b).digest("hex");
const putFrame = (cameraId: string, frameId: string, body: Buffer, capturedAt: number, checksum = sha(body), u = owner) =>
  api().put(`${base()}/frames/${frameId}?cameraId=${cameraId}&capturedAt=${capturedAt}&clockOffsetMs=0&clockRttMs=30&seq=4&intervalMs=500&width=1280&height=720&sha256=${checksum}`)
    .set(auth(u.token)).set("content-type", "image/jpeg").send(body);
const observe = (cameraId: string, crossingId: string, frameId: string) =>
  api().post(`${base()}/observations`).set(auth(owner.token)).send({ cameraId, observations: [{ crossingId, frames: [{ frameId, offsetMs: 20 }], missingBefore: 0, missingAfter: 0, reason: null, clockOffsetMs: 0, clockRttMs: 30 }] });
const events = () => db.one<{ n: number }>(`SELECT count(*)::int AS n FROM race_events WHERE "raceUuid" = $1`, [race.raceUuid]).then((r) => r!.n);
const download = (url: string) =>
  api().get(url).buffer(true).parse((res, done) => { const parts: Buffer[] = []; res.on("data", (c: Buffer) => parts.push(c)); res.on("end", () => done(null, Buffer.concat(parts))); });
function untar(tar: Buffer): Map<string, Buffer> {
  const out = new Map<string, Buffer>();
  for (let i = 0; i + 512 <= tar.length;) {
    const h = tar.subarray(i, i + 512);
    if (!h[0]) break;
    const str = (a: number, b: number) => h.subarray(a, b).toString("utf8").replace(/\0.*$/s, "");
    const size = parseInt(str(124, 136), 8), prefix = str(345, 500);
    out.set(prefix ? `${prefix}/${str(0, 100)}` : str(0, 100), tar.subarray(i + 512, i + 512 + size));
    i += 512 + Math.ceil(size / 512) * 512;
  }
  return out;
}

async function verifiedGoogle(u: TestUser, email = u.email) {
  await db.query(`UPDATE user_identities SET "emailVerified" = true WHERE "userId" = $1`, [u.id]);
  await db.query(`INSERT INTO user_identities (id, "userId", provider, subject, email, "emailVerified") VALUES ($1, $2, 'google', $3, $4, true)`, [randomUUID(), u.id, randomUUID(), email]);
}

beforeAll(async () => {
  process.env.COMMISSAIRE_MEMBER_WRITES = "1";
  await startServer();
  dir = await mkdtemp(path.join(tmpdir(), "vision-collect-"));
  owner = await newUser("Gilad");
  judge = await newUser("Judge");
  otherAdmin = await newUser("OtherAdmin");
  await verifiedGoogle(owner);
  await grantPlatformAdmin(db, owner.email);
  await db.query(`UPDATE user_identities SET "emailVerified" = true WHERE "userId" = $1`, [otherAdmin.id]);
  await grantPlatformAdmin(db, otherAdmin.email); // an administrator without the listed Google account
  Object.assign(settings, { VISION_COLLECT_ENABLED: true, VISION_COLLECT_DIR: dir, VISION_COLLECT_USERS: [owner.email] });
  race = await publishRace(owner, 2, 4, 5);
  await addMember(owner, race.raceUuid, judge, ["counter"]);
  await addMember(owner, race.raceUuid, otherAdmin, ["admin"]);
  start = Date.now() - 40 * MIN;
  expect((await send(owner, race.raceUuid, action(race.raceUuid, "WaveStarted", { heat: 1 }, { at: new Date(start).toISOString() })))[0]!.applied).toBe(true);
});
afterAll(async () => {
  delete process.env.COMMISSAIRE_MEMBER_WRITES;
  Object.assign(settings, { VISION_COLLECT_ENABLED: false, VISION_COLLECT_DIR: "" });
  await rm(dir, { recursive: true, force: true });
  await stopServer();
});

const rider = (i: number) => race.riders.filter((r) => r.heat === 1)[i]!;
const lap = (u: TestUser, riderUuid: string, when: string) => {
  const a = action(race.raceUuid, "AddLap", { riderUuid }, { at: when });
  return send(u, race.raceUuid, a).then((r) => ({ ...r[0]!, actionId: a.actionId as string }));
};

describe("who may collect", () => {
  it("only the listed verified Google account that is a platform administrator; everyone else gets 404", async () => {
    expect((await api().get("/api/v1/collect/access").set(auth(owner.token))).status).toBe(200);
    for (const u of [judge, otherAdmin]) {
      expect((await api().get("/api/v1/collect/access").set(auth(u.token))).status).toBe(404);
      expect((await api().get(`${base()}/feed`).set(auth(u.token))).status).toBe(404);
      expect((await beat(randomUUID(), u)).status).toBe(404);
      expect((await api().get("/api/v1/collect/races").set(auth(u.token))).status).toBe(404);
    }
    expect((await api().get("/api/v1/collect/access")).status).toBe(401);
  });

  it("ships switched off, for the owner's account only", () => {
    expect(shipped).toEqual({ enabled: false, users: ["mictavim@gmail.com"] });
  });

  it("near misses are refused: no administrator, no Google identity, an unverified one, a revoked administrator", async () => {
    const access = (u: TestUser) => api().get("/api/v1/collect/access").set(auth(u.token)).then((r) => r.status);
    const listed = async (name: string) => {
      const u = await newUser(name);
      await db.query(`UPDATE user_identities SET "emailVerified" = true WHERE "userId" = $1`, [u.id]);
      settings.VISION_COLLECT_USERS = [owner.email, u.email];
      return u;
    };
    const noAdmin = await listed("NoAdmin");
    await verifiedGoogle(noAdmin);
    expect(await access(noAdmin)).toBe(404);
    const noGoogle = await listed("NoGoogle"); // same address, signed up with a password
    await grantPlatformAdmin(db, noGoogle.email);
    expect(await access(noGoogle)).toBe(404);
    await verifiedGoogle(noGoogle);
    expect(await access(noGoogle)).toBe(200);
    await db.query(`UPDATE user_identities SET "emailVerified" = false WHERE "userId" = $1 AND provider = 'google'`, [noGoogle.id]);
    expect(await access(noGoogle)).toBe(404);
    await db.query(`UPDATE user_identities SET "emailVerified" = true WHERE "userId" = $1`, [noGoogle.id]);
    await db.query(`UPDATE platform_admins SET "revokedAt" = now() WHERE "userId" = $1`, [noGoogle.id]);
    expect(await access(noGoogle)).toBe(404);
    settings.VISION_COLLECT_USERS = [owner.email];
  });

  it("another race administrator cannot send, export or delete anything", async () => {
    const t = auth(otherAdmin.token), id = randomUUID();
    const calls = [
      putFrame(randomUUID(), randomUUID(), jpeg(1), Date.now(), undefined, otherAdmin),
      api().post(`${base()}/observations`).set(t).send({ cameraId: id, observations: [] }),
      api().post(`${base()}/gaps`).set(t).send({ cameraId: id, gaps: [] }),
      api().post(`/api/v1/collect/races/${race.raceUuid}/export-ticket`).set(t),
      api().delete(`/api/v1/collect/races/${race.raceUuid}`).set(t),
    ];
    for (const call of calls) expect((await call).status).toBe(404);
    expect(await readdir(dir)).toEqual([]);
  });

  it("switched off: gone for the owner too", async () => {
    settings.VISION_COLLECT_ENABLED = false;
    expect((await api().get("/api/v1/collect/access").set(auth(owner.token))).status).toBe(404);
    expect((await api().get(`${base()}/feed`).set(auth(owner.token))).status).toBe(404);
    settings.VISION_COLLECT_ENABLED = true;
  });
});

describe("the read-only feed of judge events", () => {
  it("reports accepted crossings with their original time, rider, wave, lap and judge; duplicates are not crossings", async () => {
    const first = await lap(judge, rider(0).uuid, at(8));
    const duplicate = await lap(owner, rider(0).uuid, at(8, 1500));
    expect(duplicate.reason).toBe("duplicate");
    const second = await lap(judge, rider(0).uuid, at(16));
    const earlier = await lap(judge, rider(1).uuid, at(9)); // delivered after a later one: out of order
    const f = await feed();
    expect(f.crossings.map((c: { crossingId: string }) => c.crossingId)).toEqual([first.actionId, second.actionId, earlier.actionId]);
    expect(f.crossings[0]).toMatchObject({ at: start + 8 * MIN, bib: rider(0).bibNumber, wave: 1, lap: 1, judgeId: judge.id, cancelled: false });
    expect(f.crossings[1].lap).toBe(2);
    expect(f.race.waves.filter((w: { status: string }) => w.status === "running")).toHaveLength(1);
    expect((await feed(f.lastSeq)).crossings).toEqual([]);
  });

  it("a rider finished from the rider window is not a clean label", async () => {
    const finish = action(race.raceUuid, "RiderFinished", { riderUuid: rider(3).uuid }, { at: at(30) });
    expect((await send(owner, race.raceUuid, finish))[0]!.applied).toBe(true);
    const c = (await feed()).crossings.find((x: { crossingId: string }) => x.crossingId === finish.actionId);
    expect(c.estimated).toBe(true);
  });

  it("an Undo arrives as a cancellation, and the lap numbers follow", async () => {
    const tap = await lap(judge, rider(2).uuid, at(10));
    const seen = await feed();
    await send(judge, race.raceUuid, action(race.raceUuid, "Undo", { targetActionId: tap.actionId }));
    const after = await feed(seen.lastSeq);
    expect(after.cancelled).toEqual([tap.actionId]);
    const again = await lap(judge, rider(2).uuid, at(10, 3000));
    expect((await feed(after.lastSeq)).crossings[0]).toMatchObject({ crossingId: again.actionId, lap: 1 });
  });
});

describe("cameras, pictures and the dataset", () => {
  const cameras = [randomUUID(), randomUUID(), randomUUID(), randomUUID()];
  const frameId = randomUUID(), body = jpeg(7);

  it("four phones on one account are all connected; a fifth is refused", async () => {
    for (const c of cameras) expect((await beat(c)).status).toBe(200);
    const fifth = await beat(randomUUID());
    expect([fifth.status, fifth.body.error.code]).toEqual([409, "camera_limit"]);
    expect((await beat(cameras[0]!)).status).toBe(200);
  });

  it("stores a picture once, checks it, and never serves it by address", async () => {
    const t = start + 8 * MIN + 20;
    expect((await putFrame(randomUUID(), frameId, body, t)).body.error.code).toBe("unknown_camera");
    expect((await putFrame(cameras[0]!, frameId, body, t, "0".repeat(64))).body.error.code).toBe("checksum");
    expect((await putFrame(cameras[0]!, frameId, Buffer.from("not a picture"), t)).status).toBe(400);
    for (let i = 0; i < 2; i++) expect((await putFrame(cameras[0]!, frameId, body, t)).body.sha256).toBe(sha(body));
    expect((await putFrame(cameras[0]!, frameId, jpeg(8), t)).body.error.code).toBe("frame_conflict");
    expect((await readdir(path.join(dir, race.raceUuid, cameras[0]!, "frames"))).sort()).toEqual([`${frameId}.jpg`, `${frameId}.json`]);
    expect((await api().get(`${base()}/frames/${frameId}`).set(auth(owner.token))).status).toBe(404);
    expect((await putFrame(cameras[0]!, frameId, body, t, sha(body), judge)).status).toBe(404);
  });

  it("labels come from the race, not the phone; export keeps the original and the corrected label; the race is untouched", async () => {
    const crossing = (await feed()).crossings[0];
    const before = await events();
    expect((await observe(cameras[0]!, crossing.crossingId, frameId)).body.stored).toBe(1);
    expect((await observe(cameras[0]!, crossing.crossingId, frameId)).body.stored).toBe(1);
    expect((await observe(cameras[0]!, randomUUID(), frameId)).body.stored).toBe(0);
    const gap = { id: randomUUID(), from: start, to: start + 5000, reason: "hidden" };
    expect((await api().post(`${base()}/gaps`).set(auth(owner.token)).send({ cameraId: cameras[0], gaps: [gap] })).status).toBe(200);
    expect(await events()).toBe(before);

    await db.query(`UPDATE riders SET "bibNumber" = 999 WHERE "raceUuid" = $1 AND uuid = $2`, [race.raceUuid, rider(0).uuid]); // a later bib correction
    const list = (await api().get("/api/v1/collect/races").set(auth(owner.token))).body.datasets;
    expect(list[0]).toMatchObject({ raceUuid: race.raceUuid, crossings: 1, images: 1, bytes: body.length, gaps: 1 });
    expect(list[0].cameras).toHaveLength(4);

    const ticket = await api().post(`/api/v1/collect/races/${race.raceUuid}/export-ticket`).set(auth(owner.token));
    const files = untar((await download(ticket.body.path)).body as Buffer);
    const prefix = `VISION_DATASET/${race.raceUuid}/${cameras[0]}`;
    expect(files.get(`${prefix}/frames/${frameId}.jpg`)!.equals(body)).toBe(true);
    const row = JSON.parse(files.get(`${prefix}/annotations/observations.jsonl`)!.toString().trim());
    expect(row).toMatchObject({
      schemaVersion: 1, crossingId: crossing.crossingId, bib: 999, originalBib: rider(0).bibNumber, annotationStatus: "CORRECTED",
      waveId: 1, lapNumber: 1, cameraId: cameras[0], cameraPosition: "front-left", frameId, offsetMs: 20, width: 1280, height: 720,
      sha256: sha(body), candidateBibs: [999], uploadStatus: "stored", crossingAt: start + 8 * MIN, riderKey: rider(0).uuid, frameSeq: 4, intervalMs: 500,
    });
    // Context for later identification: every eligible bib and every judged passage, also those no camera captured.
    const context = JSON.parse(files.get(`VISION_DATASET/${race.raceUuid}/race/context.json`)!.toString());
    expect(context.riders).toHaveLength(8);
    expect(context.categories[0]).toMatchObject({ wave: 1, laps: 5 });
    const history = files.get(`VISION_DATASET/${race.raceUuid}/race/crossing-history.jsonl`)!.toString().trim().split("\n").map((l) => JSON.parse(l));
    expect(history.length).toBeGreaterThan(1);
    expect(history.filter((h) => h.riderKey === rider(0).uuid).map((h) => h.lapNumber)).toEqual([1, 2]);
    const text = [...files.entries()].filter(([name]) => !name.endsWith(".jpg")).map(([, b]) => b.toString()).join("");
    expect(text).not.toMatch(/W1R\d/); // no rider names
  });

  it("a forged export link and another administrator get nothing; deleting removes every file", async () => {
    expect((await api().get("/api/v1/collect/export/abc.def")).status).toBe(404);
    expect((await api().delete(`/api/v1/collect/races/${race.raceUuid}`).set(auth(otherAdmin.token))).status).toBe(404);
    expect((await api().delete(`/api/v1/collect/races/${race.raceUuid}`).set(auth(owner.token))).status).toBe(200);
    // Only the note that it was deleted remains, and a phone still holding older pictures cannot bring them back.
    expect(await readdir(dir)).toEqual([".deleted"]);
    const late = await putFrame(cameras[0]!, frameId, body, start + 8 * MIN);
    expect([late.status, late.body.error.code]).toEqual([410, "dataset_deleted"]);
    const gap = { id: randomUUID(), from: start, to: start + 5000, reason: "hidden" };
    expect((await api().post(`${base()}/gaps`).set(auth(owner.token)).send({ cameraId: cameras[0], gaps: [gap] })).body.stored).toBe(0);
    expect((await observe(cameras[0]!, (await feed()).crossings[0].crossingId, frameId)).body.stored).toBe(0);
    expect(await readdir(dir)).toEqual([".deleted"]);
  });
});

describe("where the pictures live", () => {
  it("must be an absolute folder outside the release, so a deployment cannot take them", async () => {
    const release = path.dirname(serverRoot());
    expect(unsafeDir("data/vision")).toMatch(/absolute/);
    expect(unsafeDir(path.join(release, "server", "data"))).toMatch(/inside the release/);
    expect(unsafeDir(release)).toMatch(/inside the release/);
    expect(unsafeDir(dir)).toBeNull();
    expect(await checkStorage()).toBeNull();
    expect((await readdir(dir)).filter((n) => n.startsWith(".write-check"))).toEqual([]);
  });

  it("tells the collector's owner, and nobody else, the folder and the room left", async () => {
    const mine = await api().get("/api/v1/collect/races").set(auth(owner.token));
    expect(mine.body.storage).toMatchObject({ dir: path.resolve(dir), quotaMb: env.VISION_COLLECT_QUOTA_MB, minFreeMb: env.VISION_COLLECT_MIN_FREE_MB });
    expect(mine.body.storage.freeDiskMb).toBeGreaterThan(0);
    const theirs = await api().get("/api/v1/collect/races").set(auth(otherAdmin.token));
    expect(theirs.status).toBe(404);
    expect(JSON.stringify(theirs.body)).not.toContain("storage");
  });
});
