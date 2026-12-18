/** Broadcast Studio (018): permissions, isolation, Save/Publish, consent, media, emergency stop, playback. */
import { readdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const media = vi.hoisted(() => {
  // Set before src/config/env is imported.
  const dir = `${process.env.TEMP ?? process.env.TMPDIR ?? "/tmp"}/studio-media-${process.pid}-${Date.now()}`;
  process.env.BROADCAST_STUDIO_ENABLED = "true";
  process.env.STUDIO_MEDIA_DIR = dir;
  process.env.STUDIO_QUOTA_MB = "1";
  return { dir };
});

import { db } from "../../src/db/pool";
import { api, auth, newUser, publishRace, startServer, stopServer, type RaceFixture, type TestUser } from "./helpers";

let ana: TestUser, ben: TestUser, rider: TestUser, plain: TestUser, other: TestUser;
let orgA: string, orgB: string;
let race: RaceFixture;
let token: string;

const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(64, 1)]);
const o = (org: string, path: string) => `/api/v1/studio/orgs/${org}${path}`;

async function organization(name: string): Promise<string> {
  const row = await db.one<{ id: string }>(
    `INSERT INTO accounts (type, name, slug, status) VALUES ('organization', $1, $2, 'active') RETURNING id`,
    [name, `${name.toLowerCase().replace(/\W/g, "-")}-${Date.now()}`],
  );
  return row!.id;
}
const member = (org: string, user: TestUser, ads: boolean, riders: boolean, role = "member") =>
  db.query(`INSERT INTO account_members ("accountId", "userId", role, status, "canAdvertise", "canRiderContent") VALUES ($1, $2, $3, 'active', $4, $5)`, [org, user.id, role, ads, riders]);

const AD = { name: "Bike shop", kind: "image", body: null, placements: ["TV_SIDE"], durationSec: 10, minIntervalMin: null, startsOn: null, endsOn: null };
const RIDER = { firstName: "Noa", lastName: "Levi", birthYear: 1995, gender: "female", team: "Carmel", biography: "Climber.", achievements: [{ title: "Champion", year: "2026" }] };

const broadcast = async () => (await api().get(`/api/v1/public/races/${token}/broadcast`)).body;
const stamp = async () => (await api().get(`/api/v1/public/races/${token}`)).body.broadcast;

beforeAll(async () => {
  await startServer();
  [ana, ben, rider, plain, other] = await Promise.all(["StAna", "StBen", "StRider", "StPlain", "StOther"].map((n) => newUser(n)));
  [orgA, orgB] = [await organization("Club A"), await organization("Club B")];
  await member(orgA, ana, true, true, "admin");
  await member(orgA, ben, true, false);
  await member(orgA, rider, false, true);
  await member(orgA, plain, false, false, "admin"); // an admin without the permissions has no Studio access
  await member(orgB, other, true, true);
  race = await publishRace(ana, 2, 3, 3);
  await api().put(`/api/v1/races/${race.raceUuid}/publication`).set(auth(ana.token)).send({ published: true });
  token = (await api().get(`/api/v1/races/${race.raceUuid}/share-link`).set(auth(ana.token))).body.url?.split("/share/")[1] ?? "";
  if (!token) {
    const { shareTokenFor } = await import("../../src/public/shareToken");
    token = shareTokenFor(race.raceUuid);
  }
});

afterAll(async () => {
  await stopServer();
  rmSync(media.dir, { recursive: true, force: true });
});

describe("access", () => {
  it("shows only organizations where I hold a permission", async () => {
    const mine = await api().get("/api/v1/studio/me").set(auth(ben.token));
    expect(mine.body.orgs).toEqual([expect.objectContaining({ accountId: orgA, canAdvertise: true, canRiderContent: false })]);
    expect((await api().get("/api/v1/studio/me").set(auth(plain.token))).body.orgs).toEqual([]);
    expect((await api().get("/api/v1/studio/me")).status).toBe(401);
  });

  it("answers 404 for another organization or without a permission", async () => {
    for (const path of ["/races", "/ads", "/riders", "/log"]) {
      expect((await api().get(o(orgA, path)).set(auth(other.token))).status, path).toBe(404);
      expect((await api().get(o(orgA, path)).set(auth(plain.token))).status, path).toBe(404);
    }
  });

  it("separates advertising from rider content", async () => {
    expect((await api().get(o(orgA, "/riders")).set(auth(ben.token))).status).toBe(403);
    expect((await api().post(o(orgA, "/riders")).set(auth(ben.token)).send(RIDER)).status).toBe(403);
    expect((await api().post(o(orgA, "/ads")).set(auth(rider.token)).send(AD)).status).toBe(403);
  });
});

describe("races", () => {
  it("is added only by someone who owns it (or its organization); everything starts off", async () => {
    // Ben has advertising permission but does not own the race.
    expect((await api().put(o(orgA, `/races/${race.raceUuid}`)).set(auth(ben.token)).send({})).status).toBe(404);
    expect((await api().put(o(orgB, `/races/${race.raceUuid}`)).set(auth(other.token)).send({})).status).toBe(404);
    expect((await api().put(o(orgA, `/races/${race.raceUuid}`)).set(auth(ana.token)).send({})).status).toBe(200);
    const r = await api().get(o(orgA, `/races/${race.raceUuid}`)).set(auth(ben.token));
    expect(r.body.broadcast).toMatchObject({ enabled: false, stopped: false, leaders: false, selected: false, guards: { beforeMin: 3, afterGoMin: 2, finishSec: 60 } });
    expect(JSON.stringify(r.body.state)).not.toContain("private note");
    expect((await broadcast()).settings).toBeNull();
  });

  it("refuses protection shorter than the defaults", async () => {
    const r = await api().put(o(orgA, `/races/${race.raceUuid}`)).set(auth(ana.token)).send({ guards: { beforeMin: 1, afterGoMin: 2, finishSec: 60 } });
    expect(r.status).toBe(400);
  });

  it("another organization cannot take the race over", async () => {
    const foreign = await api().put(o(orgB, `/races/${race.raceUuid}`)).set(auth(other.token)).send({ enabled: true });
    expect(foreign.status).toBe(404);
  });
});

describe("advertisements", () => {
  let adId: string;

  it("saves a draft, checks the upload, and shows nothing until published", async () => {
    adId = (await api().post(o(orgA, "/ads")).set(auth(ben.token)).send(AD)).body.id;
    expect(adId).toBeTruthy();
    expect((await api().put(o(orgA, `/ads/${adId}/publication`)).set(auth(ben.token)).send({ published: true })).status).toBe(400);
    const send = (b: Buffer) => api().put(o(orgA, `/ads/${adId}/file`)).set(auth(ben.token)).set("content-type", "image/png").send(b);
    expect((await send(Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'/>"))).status).toBe(415);
    const exif = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe1, 0, 16]), Buffer.from("Exif\0\0GPS-data-here")]);
    expect((await send(exif)).body.error.code).toBe("has_metadata");
    expect((await send(Buffer.concat([PNG, Buffer.alloc(1_600_000)]))).status).toBe(413);
    expect((await send(PNG)).status).toBe(200);

    expect((await api().put(o(orgA, `/races/${race.raceUuid}`)).set(auth(ben.token)).send({ enabled: true, adIds: [adId] })).status).toBe(200);
    expect((await broadcast()).ads).toEqual([]);
  });

  it("previews drafts with a signed link; the plain file stays private", async () => {
    const p = await api().post(o(orgA, `/races/${race.raceUuid}/preview`)).set(auth(ben.token)).send({});
    const src: string = p.body.ads[0].src;
    expect((await api().get(src)).status).toBe(200);
    expect((await api().get(src.split("?")[0])).status).toBe(404);
  });

  it("publishes, bumps the revision, and serves the file", async () => {
    const before = (await stamp()).rev;
    expect((await api().put(o(orgA, `/ads/${adId}/publication`)).set(auth(ben.token)).send({ published: true })).status).toBe(200);
    expect((await stamp()).rev).toBeGreaterThan(before);
    const pub = await broadcast();
    expect(pub.ads).toEqual([expect.objectContaining({ id: adId, placements: ["TV_SIDE"] })]);
    const file = await api().get(pub.ads[0].src);
    expect(file.status).toBe(200);
    expect(file.headers["cache-control"]).toBe("public, max-age=300");
  });

  it("keeps the published version while the draft changes", async () => {
    await api().put(o(orgA, `/ads/${adId}`)).set(auth(ben.token)).send({ ...AD, name: "New name" });
    const list = await api().get(o(orgA, "/ads")).set(auth(ben.token));
    expect(list.body.ads[0]).toMatchObject({ status: "changed", races: [race.raceUuid] });
    expect((await broadcast()).ads[0].name).toBe("Bike shop");
  });

  it("rejects a placement that does not accept the type", async () => {
    expect((await api().post(o(orgA, "/ads")).set(auth(ben.token)).send({ ...AD, placements: ["TV_TICKER"] })).status).toBe(400);
  });

  it("enforces the organization storage limit", async () => {
    const id = (await api().post(o(orgA, "/ads")).set(auth(ben.token)).send({ ...AD, name: "Big" })).body.id;
    const big = Buffer.concat([PNG, Buffer.alloc(1_100_000, 2)]);
    const r = await api().put(o(orgA, `/ads/${id}/file`)).set(auth(ben.token)).set("content-type", "image/png").send(big);
    expect(r.body.error.code).toBe("quota");
    await api().delete(o(orgA, `/ads/${id}`)).set(auth(ben.token));
  });

  it("emergency stop removes everything at once, and resuming brings it back", async () => {
    // Either permission may stop.
    expect((await api().put(o(orgA, `/races/${race.raceUuid}`)).set(auth(rider.token)).send({ stopped: true })).status).toBe(200);
    expect(await stamp()).toMatchObject({ stopped: true });
    expect(await broadcast()).toMatchObject({ stopped: true, settings: null, ads: [], riders: [] });
    await api().put(o(orgA, `/races/${race.raceUuid}`)).set(auth(rider.token)).send({ stopped: false });
    expect((await broadcast()).ads).toHaveLength(1);
  });

  it("a rider-content user cannot change the assigned advertisements", async () => {
    expect((await api().put(o(orgA, `/races/${race.raceUuid}`)).set(auth(rider.token)).send({ adIds: [] })).status).toBe(403);
  });
});

describe("rider profiles and consent", () => {
  let adultId: string, minorId: string;

  it("publishes only with valid consent; a minor needs a guardian", async () => {
    adultId = (await api().post(o(orgA, "/riders")).set(auth(rider.token)).send(RIDER)).body.id;
    minorId = (await api().post(o(orgA, "/riders")).set(auth(rider.token)).send({ ...RIDER, firstName: "Itai", birthYear: new Date().getFullYear() - 14 })).body.id;
    const publish = (id: string) => api().put(o(orgA, `/riders/${id}/publication`)).set(auth(rider.token)).send({ published: true });
    const consent = (id: string, guardian: boolean) => api().put(o(orgA, `/riders/${id}/consent`)).set(auth(rider.token)).send({ by: "Parent Person", guardian });
    expect((await publish(adultId)).body.error.code).toBe("no_consent");
    expect((await consent(minorId, false)).body.error.code).toBe("guardian_required");
    expect((await consent(minorId, true)).status).toBe(200);
    expect((await consent(adultId, false)).status).toBe(200);
    expect((await api().put(o(orgA, `/riders/${adultId}/file`)).set(auth(rider.token)).set("content-type", "image/png").send(PNG)).status).toBe(200);
    expect((await publish(adultId)).status).toBe(200);
    expect((await publish(minorId)).status).toBe(200);
  });

  it("sends assigned riders without birth year or gender", async () => {
    const riders = [
      { riderUuid: race.riders[0].uuid, profileId: adultId, selected: true },
      { riderUuid: race.riders[3].uuid, profileId: minorId, selected: false },
    ];
    expect((await api().put(o(orgA, `/races/${race.raceUuid}`)).set(auth(rider.token)).send({ riders, selected: true })).status).toBe(200);
    const pub = await broadcast();
    expect(pub.riders.map((r: { riderUuid: string; selected: boolean }) => [r.riderUuid, r.selected])).toEqual([[race.riders[0].uuid, true], [race.riders[3].uuid, false]]);
    expect(JSON.stringify(pub)).not.toMatch(/birth|gender|Parent Person/i);
  });

  it("refuses a rider who is not on the start list, and a profile of another organization", async () => {
    const wrongRider = await api().put(o(orgA, `/races/${race.raceUuid}`)).set(auth(rider.token)).send({ riders: [{ riderUuid: randomUUID(), profileId: adultId, selected: true }] });
    expect(wrongRider.status).toBe(400);
    const foreign = (await api().post(o(orgB, "/riders")).set(auth(other.token)).send(RIDER)).body.id;
    const r = await api().put(o(orgA, `/races/${race.raceUuid}`)).set(auth(rider.token)).send({ riders: [{ riderUuid: race.riders[1].uuid, profileId: foreign, selected: true }] });
    expect(r.status).toBe(400);
  });

  it("goes off air when a corrected birth year makes the consent insufficient", async () => {
    await api().put(o(orgA, `/riders/${adultId}`)).set(auth(rider.token)).send({ ...RIDER, birthYear: new Date().getFullYear() - 12 });
    expect((await broadcast()).riders.map((r: { profileId: string }) => r.profileId)).toEqual([minorId]);
  });

  it("withdrawing consent removes the rider and the public photo", async () => {
    const consent = (id: string) => api().put(o(orgA, `/riders/${id}/consent`)).set(auth(rider.token)).send({ by: "Parent Person", guardian: true });
    await consent(adultId);
    await api().put(o(orgA, `/riders/${adultId}/publication`)).set(auth(rider.token)).send({ published: true });
    const url: string = (await broadcast()).riders[0].photoUrl;
    expect((await api().get(url)).status).toBe(200);
    expect((await api().delete(o(orgA, `/riders/${adultId}/consent`)).set(auth(rider.token))).status).toBe(204);
    expect((await api().get(url)).status).toBe(404);
    expect((await broadcast()).riders.map((r: { profileId: string }) => r.profileId)).toEqual([minorId]);
  });

  it("keeps rider values out of the audit log", async () => {
    const log = await db.query<{ data: unknown }>(`SELECT data FROM audit_logs WHERE "accountId" = $1 AND "entityType" = 'rider_profile'`, [orgA]);
    expect(log.length).toBeGreaterThan(5);
    expect(JSON.stringify(log)).not.toMatch(/Noa|Itai|Levi|Climber|Parent Person|1995/);
  });
});

describe("venue screens and the activity log", () => {
  it("counts playback only with the race's screen key and only for assigned items", async () => {
    const r = await api().get(o(orgA, `/races/${race.raceUuid}`)).set(auth(ana.token));
    const { token: t, screenKey } = r.body.share;
    const adId = r.body.broadcast.adIds[0];
    const post = (key: string, itemId: string) => api().post("/api/v1/screen/plays").send({ token: t, key, plays: [{ itemId, placement: "break", plays: 2, seconds: 20 }] });
    expect((await post("wrong-key-wrong-key-wrong-k", adId)).status).toBe(404);
    expect((await post(screenKey, randomUUID())).status).toBe(204);
    expect((await post(screenKey, adId)).status).toBe(204);
    expect((await post(screenKey, adId)).status).toBe(204);
    const log = await api().get(o(orgA, "/log")).set(auth(ana.token));
    expect(log.body.plays).toEqual([expect.objectContaining({ placement: "break", plays: 4, seconds: 40, race: "Test Race" })]);
    expect(log.body.changes.map((c: { action: string }) => c.action)).toEqual(expect.arrayContaining(["stopped", "resumed", "ad_published", "rider_consent_withdrawn"]));
    expect((await api().get(o(orgB, "/log")).set(auth(other.token))).body.plays).toEqual([]);
  });

  it("an unpublished race has no public Studio content", async () => {
    await api().put(`/api/v1/races/${race.raceUuid}/publication`).set(auth(ana.token)).send({ published: false });
    expect((await api().get(`/api/v1/public/races/${token}/broadcast`)).status).toBe(404);
    await api().put(`/api/v1/races/${race.raceUuid}/publication`).set(auth(ana.token)).send({ published: true });
  });

  it("removing a member clears the permissions for good", async () => {
    await member(orgA, other, false, false, "owner");
    expect((await api().delete(`/api/v1/organizations/${orgA}/members/${ben.id}`).set(auth(other.token))).status).toBe(204);
    const row = await db.one(`SELECT "canAdvertise" FROM account_members WHERE "accountId" = $1 AND "userId" = $2`, [orgA, ben.id]);
    expect(row).toEqual({ canAdvertise: false });
    expect((await api().get(o(orgA, "/ads")).set(auth(ben.token))).status).toBe(404);
  });

  it("leaves files only for items that still exist", async () => {
    const ads = (await api().get(o(orgA, "/ads")).set(auth(ana.token))).body.ads;
    for (const a of ads) await api().delete(o(orgA, `/ads/${a.id}`)).set(auth(ana.token));
    const riders = (await api().get(o(orgA, "/riders")).set(auth(ana.token))).body.riders;
    for (const r of riders) await api().delete(o(orgA, `/riders/${r.id}`)).set(auth(ana.token));
    expect(readdirSync(join(media.dir))).toEqual([]);
  });
});
