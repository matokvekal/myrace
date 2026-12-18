/**
 * Commissaire 0.2 Phase 1 — original creator, creator-only delete, audit coverage
 * (RaceAdmin entries in race_events). Runs against the isolated test database.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { action, addMember, api, auth, collect, newUser, publishRace, send, socketFor, startServer, stopServer, until, type TestUser } from "./helpers";
import { db } from "../../src/db/pool";

let owner: TestUser, admin: TestUser, counter: TestUser, outsider: TestUser;

beforeAll(async () => {
  await startServer();
  owner = await newUser("P1Owner");
  admin = await newUser("P1Admin");
  counter = await newUser("P1Counter");
  outsider = await newUser("P1Outsider");
});
afterAll(stopServer);

const adminEvents = (raceUuid: string) =>
  db.query<{ seq: number; userId: string; payload: Record<string, unknown>; applied: boolean }>(
    `SELECT seq, "userId", payload, applied FROM race_events WHERE "raceUuid" = $1 AND type = 'RaceAdmin' ORDER BY seq`,
    [raceUuid],
  );
const creatorOf = async (raceUuid: string) =>
  (await db.one<{ createdByUserId: string | null }>(`SELECT "createdByUserId" FROM races WHERE uuid = $1`, [raceUuid]))!.createdByUserId;

describe("original creator", () => {
  it("is recorded on publish and on create, and survives an ownership transfer", async () => {
    const race = await publishRace(owner, 1, 1, 2);
    expect(await creatorOf(race.raceUuid)).toBe(owner.id);
    const created = await api().post("/api/v1/races").set(auth(owner.token)).send({ name: "Empty" });
    expect(created.status).toBe(201);
    expect(await creatorOf(created.body.race.uuid)).toBe(owner.id);

    await addMember(owner, race.raceUuid, admin, ["admin"]);
    expect((await api().post(`/api/v1/races/${race.raceUuid}/transfer`).set(auth(owner.token)).send({ userId: admin.id })).status).toBe(200);
    expect(await creatorOf(race.raceUuid)).toBe(owner.id); // owner changed, creator did not
    // Race edits by the new owner never touch it either.
    await send(admin, race.raceUuid, action(race.raceUuid, "RaceEdited", { changes: { name: "Renamed" } }));
    expect(await creatorOf(race.raceUuid)).toBe(owner.id);
  });

  it("access summary tells the app who is the creator", async () => {
    const race = await publishRace(owner, 1, 1, 2);
    await addMember(owner, race.raceUuid, admin, ["admin"]);
    const mine = await api().get(`/api/v1/races/${race.raceUuid}`).set(auth(owner.token));
    expect(mine.body.access).toMatchObject({ isOwner: true, isCreator: true, memberWrites: false });
    const theirs = await api().get(`/api/v1/races/${race.raceUuid}`).set(auth(admin.token));
    expect(theirs.body.access).toMatchObject({ isOwner: false, isCreator: false });
  });
});

describe("creator-only delete", () => {
  it("after a transfer: the new owner only hides; the creator deletes for everyone, even after being removed", async () => {
    const race = await publishRace(owner, 1, 1, 2);
    await addMember(owner, race.raceUuid, admin, ["admin"]);
    await api().post(`/api/v1/races/${race.raceUuid}/transfer`).set(auth(owner.token)).send({ userId: admin.id });
    // The new owner removes the creator from the race.
    expect((await api().delete(`/api/v1/races/${race.raceUuid}/members/${owner.id}`).set(auth(admin.token))).status).toBe(204);
    const hide = await api().delete(`/api/v1/races/${race.raceUuid}`).set(auth(admin.token));
    expect(hide.body.deleted).toBe("hidden");
    const del = await api().delete(`/api/v1/races/${race.raceUuid}`).set(auth(owner.token));
    expect(del.status).toBe(200);
    expect(del.body.deleted).toBe("race");
    expect((await api().get(`/api/v1/races/${race.raceUuid}/snapshot`).set(auth(admin.token))).status).toBe(410);
  });

  it("admins, judges and outsiders can't delete for everyone", async () => {
    const race = await publishRace(owner, 1, 1, 2);
    await addMember(owner, race.raceUuid, admin, ["admin"]);
    await addMember(owner, race.raceUuid, counter, ["counter"]);
    for (const u of [admin, counter]) expect((await api().delete(`/api/v1/races/${race.raceUuid}`).set(auth(u.token))).body.deleted).toBe("hidden");
    expect((await api().delete(`/api/v1/races/${race.raceUuid}`).set(auth(outsider.token))).status).toBe(404);
    const snap = await api().get(`/api/v1/races/${race.raceUuid}/snapshot`).set(auth(owner.token));
    expect(snap.status).toBe(200);
  });

  it("a legacy race with an unknown creator: the current owner may delete it (0.1.x behaviour)", async () => {
    const race = await publishRace(owner, 1, 1, 2);
    await db.query(`UPDATE races SET "createdByUserId" = NULL WHERE uuid = $1`, [race.raceUuid]);
    expect((await api().delete(`/api/v1/races/${race.raceUuid}`).set(auth(owner.token))).body.deleted).toBe("race");
  });
});

describe("audit: sensitive operations write one RaceAdmin entry each", () => {
  it("publish, unpublish, join code, invitations, transfer, hide, delete — with the right actor, and no secrets", async () => {
    const race = await publishRace(owner, 1, 1, 2);
    const u = (path: string) => `/api/v1/races/${race.raceUuid}${path}`;
    await api().put(u("/publication")).set(auth(owner.token)).send({ published: true });
    await api().put(u("/publication")).set(auth(owner.token)).send({ published: true }); // no change → no entry
    await api().put(u("/publication")).set(auth(owner.token)).send({ published: false });
    const code = await api().post(u("/join-code")).set(auth(owner.token));
    const inv = await api().post(u("/invitations")).set(auth(owner.token)).send({ userIds: [counter.id], roles: ["counter"], sendEmail: false });
    expect(inv.status).toBe(201);
    const invId = inv.body.invitations[0].id;
    const secret = String(inv.body.invitations[0].url).split("/").pop()!;
    expect((await api().delete(u(`/invitations/${invId}`)).set(auth(owner.token))).status).toBe(204);
    await addMember(owner, race.raceUuid, admin, ["admin"]);
    await api().post(u("/transfer")).set(auth(owner.token)).send({ userId: admin.id });
    await api().delete(u("")).set(auth(admin.token)); // hide (new owner, not creator)
    await api().delete(u("")).set(auth(owner.token)); // delete (creator)

    const events = await adminEvents(race.raceUuid);
    const ops = events.map((e) => e.payload.op);
    expect(ops).toEqual(["published", "unpublished", "joinCodeRotated", "invitationCreated", "invitationRevoked", "invitationCreated", "ownerTransferred", "hidden", "deleted"]);
    expect(events.every((e) => e.applied)).toBe(true);
    const actors = events.map((e) => e.userId);
    expect(actors.slice(0, 7).every((a) => a === owner.id)).toBe(true);
    expect(actors[7]).toBe(admin.id);
    expect(actors[8]).toBe(owner.id);
    expect(events[6].payload).toMatchObject({ from: owner.id, to: admin.id });
    const all = JSON.stringify(events);
    expect(all).not.toContain(secret);
    expect(all).not.toContain(code.body.joinCode);
  });

  it("a refused operation writes nothing", async () => {
    const race = await publishRace(owner, 1, 1, 2);
    await addMember(owner, race.raceUuid, counter, ["counter"]);
    const u = (path: string) => `/api/v1/races/${race.raceUuid}${path}`;
    expect((await api().put(u("/publication")).set(auth(counter.token)).send({ published: true })).status).toBe(403);
    expect((await api().post(u("/join-code")).set(auth(counter.token))).status).toBe(403);
    expect((await api().post(u("/transfer")).set(auth(counter.token)).send({ userId: counter.id })).status).toBe(403);
    expect((await api().post(u("/invitations")).set(auth(counter.token)).send({ userIds: [outsider.id] })).status).toBe(403);
    expect((await api().put(u("/publication")).set(auth(outsider.token)).send({ published: true })).status).toBe(404);
    expect((await adminEvents(race.raceUuid)).filter((e) => e.payload.op !== "invitationCreated")).toEqual([]);
    expect(await adminEvents(race.raceUuid)).toHaveLength(1); // only the owner's addMember invitation
  });

  it("a device can't write a RaceAdmin entry", async () => {
    const race = await publishRace(owner, 1, 1, 2);
    const r = await send(owner, race.raceUuid, action(race.raceUuid, "RaceAdmin", { op: "published" }));
    expect(r[0]).toMatchObject({ applied: false, reason: "invalid" });
  });
});

describe("admin delegation: only the current owner", () => {
  it("a delegated admin can't grant admin, change/remove an admin, or open Team writes; the owner can", async () => {
    const race = await publishRace(owner, 1, 1, 2);
    const u = (path: string) => `/api/v1/races/${race.raceUuid}${path}`;
    await addMember(owner, race.raceUuid, admin, ["admin"]);
    await addMember(owner, race.raceUuid, counter, ["counter"]);
    const other = await newUser("P1Admin2");
    await addMember(owner, race.raceUuid, other, ["admin"]);
    // Delegated admins manage members only where the owner turned member writes on (per race).
    await db.query(`UPDATE races SET "memberWrites" = true WHERE uuid = $1`, [race.raceUuid]);

    const refused = async (r: { status: number; body: { error?: { code?: string } } }) => {
      expect(r.status).toBe(403);
      expect(r.body.error?.code).toBe("owner_only_admin");
    };
    await refused(await api().patch(u(`/members/${counter.id}`)).set(auth(admin.token)).send({ roles: ["admin"] }));
    await refused(await api().patch(u(`/members/${counter.id}`)).set(auth(admin.token)).send({ permissions: { screens: { team: { update: true } } } }));
    await refused(await api().patch(u(`/members/${other.id}`)).set(auth(admin.token)).send({ roles: ["viewer"] }));
    await refused(await api().delete(u(`/members/${other.id}`)).set(auth(admin.token)));
    await refused(await api().post(u("/invitations")).set(auth(admin.token)).send({ link: true, roles: ["admin"], sendEmail: false }));
    // Ordinary judges stay manageable by a delegated admin.
    expect((await api().patch(u(`/members/${counter.id}`)).set(auth(admin.token)).send({ roles: ["counter", "results"] })).status).toBe(200);
    expect((await api().post(u("/invitations")).set(auth(admin.token)).send({ link: true, roles: ["results"], sendEmail: false })).status).toBe(201);
    // The owner can do all of it.
    expect((await api().patch(u(`/members/${counter.id}`)).set(auth(owner.token)).send({ roles: ["admin"] })).status).toBe(200);
    expect((await api().delete(u(`/members/${other.id}`)).set(auth(owner.token))).status).toBe(204);
  });
});

describe("Results judge", () => {
  it("corrects laps and statuses; can't record laps, start, finalize or amend", async () => {
    const race = await publishRace(owner, 1, 2, 2);
    const judge = await newUser("P1Results");
    await addMember(owner, race.raceUuid, judge, ["results"]);
    await db.query(`UPDATE races SET "memberWrites" = true WHERE uuid = $1`, [race.raceUuid]); // per-race switch (route comes in T3)
    await send(owner, race.raceUuid, action(race.raceUuid, "WaveStarted", { heat: 1 }));
    const r = race.riders[0].uuid;
    const res = await send(judge, race.raceUuid,
      action(race.raceUuid, "LapCountCorrection", { riderUuid: r, laps: 1 }),
      action(race.raceUuid, "StatusCorrection", { riderUuid: r, status: "DSQ" }),
      action(race.raceUuid, "AddLap", { riderUuid: race.riders[1].uuid }),
      action(race.raceUuid, "WaveFinished", { heat: 1 }),
    );
    expect(res.map((x) => x.reason)).toEqual([null, null, "forbidden", "forbidden"]);
    expect((await api().post(`/api/v1/races/${race.raceUuid}/finalize`).set(auth(judge.token))).status).toBe(403);
    expect((await api().post(`/api/v1/races/${race.raceUuid}/amend`).set(auth(judge.token)).send({ reason: "late lap", includeActionIds: [] })).status).toBe(403);
  });
});

describe("delete and audit edge cases (QA)", () => {
  it("a finished race deleted by its creator is only hidden; a repeated delete after a soft delete is 410", async () => {
    const fin = await publishRace(owner, 1, 1, 2);
    await db.query(`UPDATE races SET status = 'finished' WHERE uuid = $1`, [fin.raceUuid]);
    expect((await api().delete(`/api/v1/races/${fin.raceUuid}`).set(auth(owner.token))).body.deleted).toBe("hidden");
    const act = await publishRace(owner, 1, 1, 2);
    expect((await api().delete(`/api/v1/races/${act.raceUuid}`).set(auth(owner.token))).body.deleted).toBe("race");
    expect((await api().delete(`/api/v1/races/${act.raceUuid}`).set(auth(owner.token))).status).toBe(410);
  });

  it("unpublishing an unpublished race writes no audit entry", async () => {
    const race = await publishRace(owner, 1, 1, 2);
    expect((await api().put(`/api/v1/races/${race.raceUuid}/publication`).set(auth(owner.token)).send({ published: false })).status).toBe(200);
    expect(await adminEvents(race.raceUuid)).toEqual([]);
  });

  it("a transfer announces its own audit seq to joined devices", async () => {
    const race = await publishRace(owner, 1, 1, 2);
    await addMember(owner, race.raceUuid, admin, ["admin"]);
    const r = await api().post(`/api/v1/races/${race.raceUuid}/transfer`).set(auth(owner.token)).send({ userId: admin.id });
    expect(r.status).toBe(200);
    const ev = (await adminEvents(race.raceUuid)).find((e) => e.payload.op === "ownerTransferred")!;
    const last = await db.one<{ lastSeq: number }>(`SELECT "lastSeq" FROM races WHERE uuid = $1`, [race.raceUuid]);
    expect(ev.seq).toBe(Number(last!.lastSeq));
  });

  it("the results role is accepted by both role CHECK constraints", async () => {
    const race = await publishRace(owner, 1, 1, 2);
    const inv = await api().post(`/api/v1/races/${race.raceUuid}/invitations`).set(auth(owner.token)).send({ userIds: [outsider.id], roles: ["results"], sendEmail: false });
    expect(inv.status).toBe(201);
    await db.query(`UPDATE race_members SET roles = '{results}' WHERE "raceUuid" = $1 AND "userId" = $2`, [race.raceUuid, owner.id]);
  });
});

describe("member writes are per race (decision 1)", () => {
  it("off by default; owner switches it on/off; open sockets get the new access; other races unaffected", async () => {
    const a = await publishRace(owner, 1, 2, 2);
    const b = await publishRace(owner, 1, 2, 2);
    const judge = await newUser("P1Judge");
    for (const r of [a, b]) await addMember(owner, r.raceUuid, judge, ["start"]);
    const set = (u: TestUser, raceUuid: string, enabled: boolean) =>
      api().put(`/api/v1/races/${raceUuid}/member-writes`).set(auth(u.token)).send({ enabled });

    const s = await socketFor(judge);
    try {
      await s.emitWithAck("join", { raceUuid: a.raceUuid });
      const access = collect(s, "race:access");
      // Off: read-only, as in 0.1.x.
      expect((await send(judge, a.raceUuid, action(a.raceUuid, "WaveStarted", { heat: 1 })))[0].reason).toBe("forbidden");
      // Only the owner may switch it.
      expect((await set(judge, a.raceUuid, true)).status).toBe(403);
      expect((await set(owner, a.raceUuid, true)).status).toBe(200);
      await until(() => access.length > 0);
      expect(access.at(-1).access).toMatchObject({ memberWrites: true });
      expect(access.at(-1).access.screens.start.update).toBe(true);
      expect((await send(judge, a.raceUuid, action(a.raceUuid, "WaveStarted", { heat: 1 })))[0].applied).toBe(true);
      // The other race of the same owner is still read-only for the judge.
      expect((await send(judge, b.raceUuid, action(b.raceUuid, "WaveStarted", { heat: 1 })))[0].reason).toBe("forbidden");
      // Switching off again closes writes at once.
      const n = access.length;
      expect((await set(owner, a.raceUuid, false)).status).toBe(200);
      await until(() => access.length > n);
      expect((await send(judge, a.raceUuid, action(a.raceUuid, "WaveFinished", { heat: 1 })))[0].reason).toBe("forbidden");
      // Audited once per real change (repeat = no entry).
      await set(owner, a.raceUuid, false);
      const ops = (await adminEvents(a.raceUuid)).filter((e) => e.payload.op === "memberWritesChanged").map((e) => e.payload.enabled);
      expect(ops).toEqual([true, false]);
    } finally {
      s.disconnect();
    }
  });
});

describe("delegation can't be bypassed through invitations (QA T2)", () => {
  it("an invitation from a delegated admin can't demote an admin; Team-override members are protected; admin invitations are owner's to revoke", async () => {
    const race = await publishRace(owner, 1, 1, 2);
    const u = (path: string) => `/api/v1/races/${race.raceUuid}${path}`;
    await db.query(`UPDATE races SET "memberWrites" = true WHERE uuid = $1`, [race.raceUuid]);
    const deputy = await newUser("P1Deputy");
    const victim = await newUser("P1Victim");
    const lead = await newUser("P1Lead");
    await addMember(owner, race.raceUuid, deputy, ["admin"]);
    await addMember(owner, race.raceUuid, victim, ["admin"]);
    await addMember(owner, race.raceUuid, lead, ["viewer"], { screens: { team: { update: true, view: true } } });

    // Demotion through an invitation addressed to the admin.
    const inv = await api().post(u("/invitations")).set(auth(deputy.token)).send({ userIds: [victim.id], roles: ["viewer"], sendEmail: false });
    expect(inv.status).toBe(201);
    const token = String(inv.body.invitations[0].url).split("/invite/")[1];
    const acc = await api().post(`/api/v1/invitations/${token}/accept`).set(auth(victim.token));
    expect(acc.status).toBe(403);
    expect(acc.body.error.code).toBe("owner_only_admin");
    const roles = await db.one<{ roles: string[] }>(`SELECT roles FROM race_members WHERE "raceUuid" = $1 AND "userId" = $2`, [race.raceUuid, victim.id]);
    expect(roles!.roles).toEqual(["admin"]);

    // A member with a Team write override is "admin in all but name": protected too.
    expect((await api().delete(u(`/members/${lead.id}`)).set(auth(deputy.token))).status).toBe(403);
    expect((await api().patch(u(`/members/${lead.id}`)).set(auth(deputy.token)).send({ permissions: {} })).status).toBe(403);

    // The owner's admin invitation can't be withdrawn by the deputy.
    const ownerInv = await api().post(u("/invitations")).set(auth(owner.token)).send({ link: true, roles: ["admin"], sendEmail: false });
    expect((await api().delete(u(`/invitations/${ownerInv.body.invitations[0].id}`)).set(auth(deputy.token))).status).toBe(403);
    expect((await api().delete(u(`/invitations/${ownerInv.body.invitations[0].id}`)).set(auth(owner.token))).status).toBe(204);
  });
});

describe("invitation lifecycle", () => {
  it("declined is its own status: not acceptable afterwards, gone from my list, audited", async () => {
    const race = await publishRace(owner, 1, 1, 2);
    const guest = await newUser("P1Guest");
    const inv = await api().post(`/api/v1/races/${race.raceUuid}/invitations`).set(auth(owner.token)).send({ userIds: [guest.id], roles: ["counter"], sendEmail: false });
    const id = inv.body.invitations[0].id;
    const token = String(inv.body.invitations[0].url).split("/invite/")[1];
    const mine = await api().get("/api/v1/me/invitations").set(auth(guest.token));
    expect(mine.body.invitations.map((i: { id: string }) => i.id)).toContain(id);
    expect((await api().post(`/api/v1/me/invitations/${id}/decline`).set(auth(guest.token))).status).toBe(204);
    expect((await api().get(`/api/v1/invitations/${token}`).set(auth(guest.token))).body.status).toBe("declined");
    expect((await api().post(`/api/v1/invitations/${token}/accept`).set(auth(guest.token))).status).toBe(410);
    expect((await api().get("/api/v1/me/invitations").set(auth(guest.token))).body.invitations.map((i: { id: string }) => i.id)).not.toContain(id);
    const list = await api().get(`/api/v1/races/${race.raceUuid}/invitations`).set(auth(owner.token));
    const row = list.body.invitations.find((i: { id: string }) => i.id === id);
    expect(row.declinedAt).toBeTruthy();
    expect(row.revokedAt).toBeNull();
    const declined = (await adminEvents(race.raceUuid)).find((e) => e.payload.op === "invitationDeclined");
    expect(declined).toMatchObject({ userId: guest.id, payload: { invitationId: id } });
  });

  it("expired, already used (one-time) and revoked invitations can't be accepted; nobody else can decline mine", async () => {
    const race = await publishRace(owner, 1, 1, 2);
    const a = await newUser("P1A");
    const b = await newUser("P1B");
    const mk = async (body: Record<string, unknown>) => {
      const r = await api().post(`/api/v1/races/${race.raceUuid}/invitations`).set(auth(owner.token)).send({ sendEmail: false, roles: ["viewer"], ...body });
      return { id: r.body.invitations[0].id as string, token: String(r.body.invitations[0].url).split("/invite/")[1] };
    };
    const accept = (t: string, user: TestUser) => api().post(`/api/v1/invitations/${t}/accept`).set(auth(user.token));

    const exp = await mk({ userIds: [a.id] });
    await db.query(`UPDATE invitations SET "expiresAt" = now() - interval '1 minute' WHERE id = $1`, [exp.id]);
    expect((await accept(exp.token, a)).status).toBe(410);

    const once = await mk({ link: true, maxUses: 1 });
    expect((await accept(once.token, a)).status).toBe(200);
    expect((await accept(once.token, b)).status).toBe(410);

    const rev = await mk({ userIds: [b.id] });
    await api().delete(`/api/v1/races/${race.raceUuid}/invitations/${rev.id}`).set(auth(owner.token));
    expect((await accept(rev.token, b)).status).toBe(410);

    const forB = await mk({ userIds: [b.id] });
    expect((await api().post(`/api/v1/me/invitations/${forB.id}/decline`).set(auth(a.token))).status).toBe(404);
    expect((await accept(forB.token, a)).status).toBe(403); // wrong account
  });
});

describe("invitation edge cases (QA T3/T4)", () => {
  it("a used invitation can't be declined afterwards; a deleted race's invitation is gone", async () => {
    const race = await publishRace(owner, 1, 1, 2);
    const g = await newUser("P1G");
    const inv = await api().post(`/api/v1/races/${race.raceUuid}/invitations`).set(auth(owner.token)).send({ userIds: [g.id], roles: ["viewer"], sendEmail: false });
    const id = inv.body.invitations[0].id;
    const token = String(inv.body.invitations[0].url).split("/invite/")[1];
    expect((await api().post(`/api/v1/invitations/${token}/accept`).set(auth(g.token))).status).toBe(200);
    await api().post(`/api/v1/me/invitations/${id}/decline`).set(auth(g.token));
    const row = await db.one<{ declinedAt: Date | null }>(`SELECT "declinedAt" FROM invitations WHERE id = $1`, [id]);
    expect(row!.declinedAt).toBeNull();
    expect((await adminEvents(race.raceUuid)).some((e) => e.payload.op === "invitationDeclined")).toBe(false);

    const other = await publishRace(owner, 1, 1, 2);
    const inv2 = await api().post(`/api/v1/races/${other.raceUuid}/invitations`).set(auth(owner.token)).send({ userIds: [g.id], roles: ["viewer"], sendEmail: false });
    const token2 = String(inv2.body.invitations[0].url).split("/invite/")[1];
    await api().delete(`/api/v1/races/${other.raceUuid}`).set(auth(owner.token));
    expect((await api().post(`/api/v1/invitations/${token2}/accept`).set(auth(g.token))).status).toBe(404);
    expect((await api().get("/api/v1/me/invitations").set(auth(g.token))).body.invitations.map((i: { raceUuid: string }) => i.raceUuid)).not.toContain(other.raceUuid);
  });

  it("after a transfer, the old owner's open admin link still joins as viewer only", async () => {
    const race = await publishRace(owner, 1, 1, 2);
    await addMember(owner, race.raceUuid, admin, ["admin"]);
    const inv = await api().post(`/api/v1/races/${race.raceUuid}/invitations`).set(auth(owner.token)).send({ link: true, roles: ["admin"], sendEmail: false });
    const token = String(inv.body.invitations[0].url).split("/invite/")[1];
    await api().post(`/api/v1/races/${race.raceUuid}/transfer`).set(auth(owner.token)).send({ userId: admin.id });
    const info = await api().get(`/api/v1/invitations/${token}`).set(auth(outsider.token));
    expect(info.body).toMatchObject({ canAccept: true, roles: ["viewer"] });
    expect((await api().post(`/api/v1/invitations/${token}/accept`).set(auth(outsider.token))).status).toBe(200);
    expect(await db.one(`SELECT roles FROM race_members WHERE "raceUuid" = $1 AND "userId" = $2`, [race.raceUuid, outsider.id])).toEqual({ roles: ["viewer"] });
  });
});

describe("invitation preview matches accept (QA T6)", () => {
  it("an existing admin sees canAccept=false for a deputy's lower-role invitation", async () => {
    const race = await publishRace(owner, 1, 1, 2);
    await db.query(`UPDATE races SET "memberWrites" = true WHERE uuid = $1`, [race.raceUuid]);
    const deputy = await newUser("P1Dep2");
    const boss = await newUser("P1Boss");
    await addMember(owner, race.raceUuid, deputy, ["admin"]);
    await addMember(owner, race.raceUuid, boss, ["admin"]);
    const inv = await api().post(`/api/v1/races/${race.raceUuid}/invitations`).set(auth(deputy.token)).send({ userIds: [boss.id], roles: ["viewer"], sendEmail: false });
    const token = String(inv.body.invitations[0].url).split("/invite/")[1];
    expect((await api().get(`/api/v1/invitations/${token}`).set(auth(boss.token))).body.canAccept).toBe(false);
    expect((await api().post(`/api/v1/invitations/${token}/accept`).set(auth(boss.token))).status).toBe(403);
  });
});

describe("undo of a lap correction (0.2 decision)", () => {
  const setup = async () => {
    const race = await publishRace(owner, 1, 2, 5);
    const judge = await newUser("P1UndoJudge");
    const counterU = await newUser("P1UndoCounter");
    await addMember(owner, race.raceUuid, judge, ["results"]);
    await addMember(owner, race.raceUuid, counterU, ["counter"]);
    await db.query(`UPDATE races SET "memberWrites" = true WHERE uuid = $1`, [race.raceUuid]);
    // Wave started 10 min ago; two recorded laps 4 min apart (past times: a future-dated event
    // is held to its arrival, and the minimum-lap rule would drop the second).
    const t0 = Date.now() - 600_000;
    await send(owner, race.raceUuid, action(race.raceUuid, "WaveStarted", { heat: 1 }, { at: new Date(t0).toISOString() }));
    const r = race.riders[0].uuid;
    await send(owner, race.raceUuid,
      action(race.raceUuid, "AddLap", { riderUuid: r }, { at: new Date(t0 + 240_000).toISOString() }),
      action(race.raceUuid, "AddLap", { riderUuid: r }, { at: new Date(t0 + 480_000).toISOString() }));
    return { race, judge, counterU, r };
  };
  const riderRow = async (raceUuid: string, r: string) =>
    (await db.one<{ lapsCounter: number; lapsDetails: unknown[]; timeArrive: string | null }>(
      `SELECT "lapsCounter", "lapsDetails", "timeArrive" FROM riders WHERE "raceUuid" = $1 AND uuid = $2`, [raceUuid, r]))!;

  it("restores the recorded laps exactly (count AND lap details); the correction stays in the log; audited", async () => {
    const { race, judge, r } = await setup();
    const before = await riderRow(race.raceUuid, r);
    expect(before.lapsCounter).toBe(2);
    const fix = action(race.raceUuid, "LapCountCorrection", { riderUuid: r, laps: 0 });
    expect((await send(judge, race.raceUuid, fix))[0].applied).toBe(true);
    expect((await riderRow(race.raceUuid, r)).lapsCounter).toBe(0);

    const undo = action(race.raceUuid, "Undo", { targetActionId: fix.actionId });
    expect((await send(judge, race.raceUuid, undo))[0]).toMatchObject({ applied: true, reason: null });
    const after = await riderRow(race.raceUuid, r);
    expect(after.lapsCounter).toBe(2);
    expect(after.lapsDetails).toEqual(before.lapsDetails);
    expect(after.timeArrive).toBe(before.timeArrive);

    const log = await db.query<{ actionId: string; type: string; userId: string; applied: boolean }>(
      `SELECT "actionId", type, "userId", applied FROM race_events WHERE "actionId" = ANY($1::uuid[]) ORDER BY seq`, [[fix.actionId, undo.actionId]]);
    expect(log.map((e) => [e.type, e.userId, e.applied])).toEqual([["LapCountCorrection", judge.id, true], ["Undo", judge.id, true]]);
    // Undoing twice is refused.
    expect((await send(judge, race.raceUuid, action(race.raceUuid, "Undo", { targetActionId: fix.actionId })))[0].reason).toBe("invalid");
  });

  it("only roles that may correct can undo a correction; a results judge still can't undo a lap", async () => {
    const { race, judge, counterU, r } = await setup();
    const viewer = await newUser("P1UndoViewer");
    await addMember(owner, race.raceUuid, viewer, ["viewer"]);
    const fix = action(race.raceUuid, "LapCountCorrection", { riderUuid: r, laps: 1 });
    await send(judge, race.raceUuid, fix);
    expect((await send(viewer, race.raceUuid, action(race.raceUuid, "Undo", { targetActionId: fix.actionId })))[0].reason).toBe("forbidden");
    expect((await send(counterU, race.raceUuid, action(race.raceUuid, "Undo", { targetActionId: fix.actionId })))[0].applied).toBe(true);
    const lap = action(race.raceUuid, "AddLap", { riderUuid: race.riders[1].uuid }, { at: new Date(Date.now() - 60_000).toISOString() });
    await send(owner, race.raceUuid, lap);
    expect((await send(judge, race.raceUuid, action(race.raceUuid, "Undo", { targetActionId: lap.actionId })))[0].reason).toBe("forbidden");
  });

  it("a stale undo (a newer correction replaced the target) is refused — also when it arrives late from an offline device", async () => {
    const { race, judge, counterU, r } = await setup();
    const older = action(race.raceUuid, "LapCountCorrection", { riderUuid: r, laps: 1 });
    await send(judge, race.raceUuid, older);
    // Offline phone prepared this Undo of `older` before the counter's newer correction...
    const offlineUndo = action(race.raceUuid, "Undo", { targetActionId: older.actionId }, { at: new Date().toISOString() });
    const newer = action(race.raceUuid, "LapCountCorrection", { riderUuid: r, laps: 3 });
    await send(counterU, race.raceUuid, newer);
    // ...and delivers it afterwards: refused, the newer correction stands.
    expect((await send(judge, race.raceUuid, offlineUndo))[0]).toMatchObject({ applied: false, reason: "stale" });
    expect((await riderRow(race.raceUuid, r)).lapsCounter).toBe(3);
    // Once the newer one is undone, the older can be undone too (back to the recorded laps).
    expect((await send(counterU, race.raceUuid, action(race.raceUuid, "Undo", { targetActionId: newer.actionId })))[0].applied).toBe(true);
    expect((await riderRow(race.raceUuid, r)).lapsCounter).toBe(1);
    expect((await send(judge, race.raceUuid, action(race.raceUuid, "Undo", { targetActionId: older.actionId })))[0].applied).toBe(true);
    expect((await riderRow(race.raceUuid, r)).lapsCounter).toBe(2);
  });

  it("a correction of another race can't be undone through this race", async () => {
    const a = await setup();
    const b = await setup();
    const fixB = action(b.race.raceUuid, "LapCountCorrection", { riderUuid: b.r, laps: 1 });
    await send(owner, b.race.raceUuid, fixB);
    expect((await send(owner, a.race.raceUuid, action(a.race.raceUuid, "Undo", { targetActionId: fixB.actionId })))[0].reason).toBe("invalid");
    expect((await riderRow(b.race.raceUuid, b.r)).lapsCounter).toBe(1);
  });

  it("rider history (no Team access) gives the corrector actionId, laps and undone", async () => {
    const { race, judge, r } = await setup();
    const fix = action(race.raceUuid, "LapCountCorrection", { riderUuid: r, laps: 1 });
    await send(judge, race.raceUuid, fix);
    const h = await api().get(`/api/v1/races/${race.raceUuid}/history?riderUuid=${r}`).set(auth(judge.token));
    const ev = h.body.events.find((e: { type: string }) => e.type === "LapCountCorrection");
    expect(ev).toMatchObject({ actionId: fix.actionId, laps: 1, undone: false });
    expect(ev.userId).toBeUndefined(); // no authors/devices without Team
    await send(judge, race.raceUuid, action(race.raceUuid, "Undo", { targetActionId: fix.actionId }));
    const h2 = await api().get(`/api/v1/races/${race.raceUuid}/history?riderUuid=${r}`).set(auth(judge.token));
    expect(h2.body.events.find((e: { type: string }) => e.type === "LapCountCorrection").undone).toBe(true);
  });

  it("'newer' follows race order (event time), so an offline correction delivered late is judged by when it happened", async () => {
    const { race, judge, counterU, r } = await setup();
    const now = Date.now();
    // B was made later (event time) and arrives first; A was made earlier offline and arrives last.
    const b = action(race.raceUuid, "LapCountCorrection", { riderUuid: r, laps: 4 }, { at: new Date(now - 20_000).toISOString() });
    const a = action(race.raceUuid, "LapCountCorrection", { riderUuid: r, laps: 1 }, { at: new Date(now - 60_000).toISOString() });
    await send(counterU, race.raceUuid, b);
    await send(judge, race.raceUuid, a);
    expect((await riderRow(race.raceUuid, r)).lapsCounter).toBe(4); // B is the one in effect
    expect((await send(judge, race.raceUuid, action(race.raceUuid, "Undo", { targetActionId: a.actionId })))[0].reason).toBe("stale");
    expect((await send(judge, race.raceUuid, action(race.raceUuid, "Undo", { targetActionId: b.actionId })))[0].applied).toBe(true);
    expect((await riderRow(race.raceUuid, r)).lapsCounter).toBe(1); // back to A, which now counts
  });

  it("a judge can't undo a correction outside their waves", async () => {
    const { race, r } = await setup();
    const scoped = await newUser("P1Scoped");
    await addMember(owner, race.raceUuid, scoped, ["results"], { waves: [2] });
    const fix = action(race.raceUuid, "LapCountCorrection", { riderUuid: r, laps: 1 });
    await send(owner, race.raceUuid, fix);
    expect((await send(scoped, race.raceUuid, action(race.raceUuid, "Undo", { targetActionId: fix.actionId })))[0].reason).toBe("out_of_scope");
  });

  it("an amendment applies the same Undo checks and re-derives the rider (incl. a late lap and its Undo together)", async () => {
    const { race, r } = await setup();
    const fix = action(race.raceUuid, "LapCountCorrection", { riderUuid: r, laps: 0 });
    await send(owner, race.raceUuid, fix);
    expect((await api().post(`/api/v1/races/${race.raceUuid}/finalize`).set(auth(owner.token))).status).toBe(201);
    // Held back by the official result:
    const undo = action(race.raceUuid, "Undo", { targetActionId: fix.actionId });
    const undoAgain = action(race.raceUuid, "Undo", { targetActionId: fix.actionId });
    const r2 = race.riders[1].uuid;
    const lateLap = action(race.raceUuid, "AddLap", { riderUuid: r2 }, { at: new Date(Date.now() - 300_000).toISOString() });
    const undoLate = action(race.raceUuid, "Undo", { targetActionId: lateLap.actionId });
    const held = await send(owner, race.raceUuid, undo, undoAgain, lateLap, undoLate);
    expect(held.map((x) => x.reason)).toEqual(["race_official", "race_official", "race_official", "race_official"]);
    const amend = await api().post(`/api/v1/races/${race.raceUuid}/amend`).set(auth(owner.token))
      .send({ reason: "undo wrong correction", includeActionIds: [undo.actionId, undoAgain.actionId, lateLap.actionId, undoLate.actionId] });
    expect(amend.status).toBe(201);
    // The duplicate Undo is not included; the rest are.
    expect(amend.body.official.includeActionIds).toEqual([undo.actionId, lateLap.actionId, undoLate.actionId]);
    expect((await riderRow(race.raceUuid, r)).lapsCounter).toBe(2); // correction undone → recorded laps
    expect((await riderRow(race.raceUuid, r2)).lapsCounter).toBe(0); // late lap and its Undo cancel out
  });
});
