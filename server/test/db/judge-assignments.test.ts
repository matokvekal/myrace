/**
 * TEAM judge assignment (TASK-029, migration 021). NOT RUN when written: needs the test database
 * (see docs/server/testing.md, "Pending for final QA"). Must pass before release.
 */
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "../../src/db/pool";
import { addMember, api, auth, newUser, publishRace, startServer, stopServer, type TestUser } from "./helpers";

let owner: TestUser;
beforeAll(async () => {
  await startServer();
  owner = await newUser("JaOwner");
});
afterAll(stopServer);

const base = (r: string) => `/api/v1/races/${r}`;
const assign = (u: TestUser, r: string, people: unknown[], roles: string[], permissions: Record<string, unknown> = {}) =>
  api().post(`${base(r)}/assignments`).set(auth(u.token)).send({ people, roles, permissions });
const team = async (u: TestUser, r: string) => (await api().get(`${base(r)}/members`).set(auth(u.token))).body as {
  members: { userId: string; roles: string[]; revokedAt: string | null; synced: boolean }[];
  pending: { id: string; name: string; email: string; roles: string[] }[];
};
const roleOf = (r: string, u: TestUser) =>
  db.one<{ roles: string[]; revokedAt: Date | null; addedBy: string | null }>(`SELECT roles, "revokedAt", "addedBy" FROM race_members WHERE "raceUuid" = $1 AND "userId" = $2`, [r, u.id]);
async function link(u: TestUser, r: string) {
  const inv = await api().post(`${base(r)}/invitations`).set(auth(u.token)).send({ link: true, maxUses: 20, roles: ["viewer"], sendEmail: false });
  return inv.body.invitations[0].url.split("/invite/")[1] as string;
}
const join = (u: TestUser, token: string) => api().post(`/api/v1/invitations/${token}/accept`).set(auth(u.token));
async function registerWith(email: string, name: string): Promise<TestUser> {
  const r = await api().post("/api/v1/auth/register").send({ email, password: "password-123", name });
  expect(r.status).toBe(201);
  return { id: r.body.user.id, email, token: r.body.accessToken, refreshToken: r.body.refreshToken };
}
const verify = (u: TestUser) => db.query(`UPDATE user_identities SET "emailVerified" = true WHERE "userId" = $1`, [u.id]);

describe("add judges", () => {
  it("existing judges come only from races I manage, join with the prepared roles and never as viewer", async () => {
    const a = (await publishRace(owner, 1, 1)).raceUuid;
    const b = (await publishRace(owner, 1, 1)).raceUuid;
    const judge = await newUser("JaJudge");
    const stranger = await newUser("JaStranger");
    const other = await newUser("JaOtherOwner");
    const elsewhere = (await publishRace(other, 1, 1)).raceUuid;
    await addMember(owner, a, judge, ["counter"]);
    await addMember(other, elsewhere, stranger, ["counter"]);

    const list = (await api().get(`/api/v1/me/judges?race=${b}&q=jajudge`).set(auth(owner.token))).body.judges;
    expect(list.map((j: { userId: string }) => j.userId)).toEqual([judge.id]);
    const all = (await api().get("/api/v1/me/judges").set(auth(owner.token))).body.judges;
    expect(all.map((j: { userId: string }) => j.userId)).not.toContain(stranger.id); // no global directory

    const res = await assign(owner, b, [{ userId: judge.id }, { userId: stranger.id }], ["start", "checkin"]);
    expect(res.body.results).toEqual([{ ref: judge.id, status: "pending" }, { ref: stranger.id, status: "not_found" }]);
    expect((await team(owner, b)).pending.map((p) => p.roles)).toEqual([["start", "checkin"]]);
    expect(await roleOf(b, judge)).toBeNull(); // pending is not a membership

    expect((await join(judge, await link(owner, b))).status).toBe(200);
    expect(await roleOf(b, judge)).toMatchObject({ roles: ["start", "checkin"], revokedAt: null, addedBy: owner.id });
    expect((await team(owner, b)).pending).toEqual([]);
  });

  it("a judge added by email needs no account; a verified account is matched, an unverified one is not", async () => {
    const r = (await publishRace(owner, 1, 1)).raceUuid;
    const email = `dana.${Date.now()}@x.test`;
    const res = await assign(owner, r, [{ name: "Dana Levi", email }], ["counter"]);
    expect(res.body.results).toEqual([{ ref: email, status: "pending" }]);
    expect((await team(owner, r)).pending[0]).toMatchObject({ name: "Dana Levi", email, roles: ["counter"] });

    const dana = await registerWith(email, "Dana");
    const token = await link(owner, r);
    expect((await join(dana, token)).status).toBe(200);
    expect((await roleOf(r, dana))!.roles).toEqual(["viewer"]); // the address is typed, not verified: no privilege
    expect((await team(owner, r)).pending).toHaveLength(1);

    await verify(dana);
    expect((await join(dana, token)).status).toBe(200); // joined as viewer before verifying: the prepared roles now apply
    expect((await roleOf(r, dana))!.roles).toEqual(["counter"]);
    expect((await team(owner, r)).pending).toEqual([]);
  });

  it("no duplicates: the same person twice, an existing member, a verified account under another spelling", async () => {
    const r = (await publishRace(owner, 1, 1)).raceUuid;
    const email = `eli.${Date.now()}@x.test`;
    expect((await assign(owner, r, [{ name: "Eli", email }], ["viewer"])).body.results[0].status).toBe("pending");
    expect((await assign(owner, r, [{ name: "Eli C", email: email.toUpperCase() }], ["start"])).body.results[0].status).toBe("updated");
    expect((await team(owner, r)).pending).toHaveLength(1);
    expect((await team(owner, r)).pending[0].roles).toEqual(["start"]);

    const member = await newUser("JaMember");
    await addMember(owner, r, member, ["counter"]);
    expect((await assign(owner, r, [{ name: "M", email: member.email }], ["start"])).body.results[0].status).toBe("already_member");
    expect((await assign(owner, r, [{ userId: owner.id }], ["start"])).body.results[0].status).toBe("not_found");
    expect(await db.query(`SELECT 1 FROM race_members WHERE "raceUuid" = $1 AND "userId" = $2`, [r, member.id])).toHaveLength(1);
  });
});

describe("removal and restoration", () => {
  it("a removed judge stays removed: old links and older invitations do not bring them back; a manager can", async () => {
    const r = (await publishRace(owner, 1, 1)).raceUuid;
    const judge = await newUser("JaRemoved");
    const token = await link(owner, r);
    await addMember(owner, r, judge, ["counter"]);
    await api().post(`${base(r)}/invitations`).set(auth(owner.token)).send({ userIds: [judge.id], roles: ["start"], sendEmail: false });
    await assign(owner, r, [{ userId: judge.id }], ["start"]); // already a member: no-op
    expect((await api().delete(`${base(r)}/members/${judge.id}`).set(auth(owner.token))).status).toBe(200);

    const removed = (await team(owner, r)).members.find((m) => m.userId === judge.id)!;
    expect(removed.revokedAt).not.toBeNull();
    expect((await join(judge, token)).body.error.code).toBe("removed_from_race");
    const mine = (await api().get("/api/v1/me/invitations").set(auth(judge.token))).body.invitations;
    expect(mine).toEqual([]); // the invitation older than the removal is not offered
    expect((await roleOf(r, judge))!.revokedAt).not.toBeNull();

    expect((await assign(owner, r, [{ userId: judge.id }], ["counter"])).body.results[0].status).toBe("restored");
    expect(await roleOf(r, judge)).toMatchObject({ roles: ["counter"], revokedAt: null, addedBy: owner.id });
    // The restore endpoint does the same for the Removed row's button.
    await api().delete(`${base(r)}/members/${judge.id}`).set(auth(owner.token));
    expect((await api().post(`${base(r)}/members/${judge.id}/restore`).set(auth(owner.token)).send({})).status).toBe(200);
    expect((await roleOf(r, judge))!.revokedAt).toBeNull();
  });

  it("removing a judge withdraws what was waiting for them, and keeps their earlier actions", async () => {
    const f = await publishRace(owner, 1, 1);
    const judge = await newUser("JaKeep");
    await addMember(owner, f.raceUuid, judge, ["counter"]);
    await api().put(`${base(f.raceUuid)}/member-writes`).set(auth(owner.token)).send({ enabled: true });
    await assign(owner, f.raceUuid, [{ name: "Judge", email: judge.email }], ["start"]); // pending beside the membership
    await api().delete(`${base(f.raceUuid)}/members/${judge.id}`).set(auth(owner.token));
    expect((await team(owner, f.raceUuid)).pending).toEqual([]);
    const events = await db.query(`SELECT 1 FROM race_events WHERE "raceUuid" = $1 AND type = 'MemberChanged'`, [f.raceUuid]);
    expect(events.length).toBeGreaterThan(0); // the audit trail is untouched
  });
});

describe("status", () => {
  it("Joined becomes Synced only after the member's own device reports its cursor", async () => {
    const r = (await publishRace(owner, 1, 1)).raceUuid;
    const judge = await newUser("JaSync");
    await addMember(owner, r, judge, ["counter"]);
    const row = () => team(owner, r).then((t) => t.members.find((m) => m.userId === judge.id)!);
    expect((await row()).synced).toBe(false);
    expect((await api().post(`${base(r)}/sync`).set(auth(judge.token)).send({ deviceId: "d1", lastSeq: 0, pendingCount: 0 })).status).toBe(200);
    expect((await row()).synced).toBe(true);
    // A removal and restoration starts a new activation: not synced until the device reports again.
    await api().delete(`${base(r)}/members/${judge.id}`).set(auth(owner.token));
    await new Promise((res) => setTimeout(res, 20));
    await api().post(`${base(r)}/members/${judge.id}/restore`).set(auth(owner.token)).send({});
    expect((await row()).synced).toBe(false);
  });
});

describe("history and permissions", () => {
  it("shows invited → joined → participated → removed, only for races the requester manages", async () => {
    const mine = await publishRace(owner, 1, 1);
    const hidden = await publishRace(await newUser("JaHiddenOwner"), 1, 1);
    const judge = await newUser("JaHist");
    await assign(owner, mine.raceUuid, [{ name: "Hist", email: judge.email }], ["counter"]);
    await verify(judge);
    await join(judge, await link(owner, mine.raceUuid));
    const hiddenOwner = await db.one<{ ownerUserId: string }>(`SELECT "ownerUserId" FROM races WHERE uuid = $1`, [hidden.raceUuid]);
    await db.query(`INSERT INTO race_members ("raceUuid", "userId", roles) VALUES ($1, $2, '{counter}')`, [hidden.raceUuid, judge.id]);
    expect(hiddenOwner).not.toBeNull();

    const history = async () => (await api().get(`${base(mine.raceUuid)}/members/${judge.id}/history`).set(auth(owner.token))).body;
    let h = await history();
    expect(h.judge.userId).toBe(judge.id);
    expect(h.races.map((x: { raceUuid: string }) => x.raceUuid)).toEqual([mine.raceUuid]); // not the other organizer's race
    expect(h.races[0]).toMatchObject({ status: "joined", roles: ["counter"], actions: 0, invitedBy: "JaOwner" });
    expect(h.races[0].timeline.map((s: { kind: string }) => s.kind)).toEqual(["invited", "joined"]);

    await db.query(
      `INSERT INTO race_events ("actionId", "raceUuid", seq, type, payload, "deviceTime", "eventAt", "deviceId", "protocolVersion", "userId", applied)
       VALUES ($1, $2, 900000, 'AddLap', '{}', now(), now(), 'd', 1, $3, true)`,
      [randomUUID(), mine.raceUuid, judge.id],
    );
    expect((await history()).races[0].status).toBe("participated"); // an invitation alone never counted

    await api().delete(`${base(mine.raceUuid)}/members/${judge.id}`).set(auth(owner.token));
    h = await history();
    expect(h.races[0]).toMatchObject({ status: "removed", roles: [] });
    expect(h.races[0].timeline.map((s: { kind: string }) => s.kind)).toEqual(["invited", "joined", "removed"]);
  });

  it("only a manager adds judges or reads history; an admin cannot hand out admin", async () => {
    const r = (await publishRace(owner, 1, 1)).raceUuid;
    const counter = await newUser("JaCounter");
    const admin = await newUser("JaAdmin");
    const target = await newUser("JaTarget");
    await addMember(owner, r, counter, ["counter"]);
    await addMember(owner, r, admin, ["admin"]);
    await addMember(owner, r, target, ["viewer"]);
    await api().put(`${base(r)}/member-writes`).set(auth(owner.token)).send({ enabled: true });

    expect((await assign(counter, r, [{ name: "X", email: "x@x.test" }], ["viewer"])).status).toBe(403);
    expect((await api().get(`${base(r)}/members/${target.id}/history`).set(auth(counter.token))).status).toBe(403);
    expect((await api().get("/api/v1/me/judges").set(auth(counter.token))).body.judges).toEqual([]); // manages nothing
    expect((await assign(admin, r, [{ name: "Y", email: "y@x.test" }], ["admin"])).status).toBe(403);
    expect((await assign(admin, r, [{ name: "Y", email: "y@x.test" }], ["start"])).status).toBe(201);
    expect((await api().get(`${base(r)}/members/${randomUUID()}/history`).set(auth(owner.token))).status).toBe(404);
  });

  it("existing invitation links keep working: a plain link joiner is a viewer and an email invitation still activates", async () => {
    const r = (await publishRace(owner, 1, 1)).raceUuid;
    const plain = await newUser("JaPlain");
    expect((await join(plain, await link(owner, r))).status).toBe(200);
    expect((await roleOf(r, plain))!.roles).toEqual(["viewer"]);
    const invitee = await newUser("JaInvitee");
    const inv = await api().post(`${base(r)}/invitations`).set(auth(owner.token)).send({ userIds: [invitee.id], roles: ["start"], sendEmail: false });
    expect(inv.status).toBe(201);
    expect((await api().post(`/api/v1/me/invitations/${inv.body.invitations[0].id}/accept`).set(auth(invitee.token))).status).toBe(200);
    expect((await roleOf(r, invitee))!.roles).toEqual(["start"]);
  });
});
