/** TEAM roles (019): link joiners start as viewers, admins publish and finish, the backfill widens nobody. */
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "../../src/db/pool";
import { addMember, api, auth, newUser, publishRace, snapshot, startServer, stopServer, type TestUser } from "./helpers";

let owner: TestUser;
beforeAll(async () => {
  await startServer();
  owner = await newUser("TrOwner");
});
afterAll(stopServer);

const member = (r: string, u: TestUser) =>
  db.one<{ roles: string[]; permissions: Record<string, unknown> }>(`SELECT roles, permissions FROM race_members WHERE "raceUuid" = $1 AND "userId" = $2`, [r, u.id]);

async function link(r: string, roles: string[], permissions: Record<string, unknown> = {}) {
  const inv = await api().post(`/api/v1/races/${r}/invitations`).set(auth(owner.token)).send({ link: true, maxUses: 5, roles, permissions, sendEmail: false });
  return inv.body.invitations[0].url.split("/invite/")[1] as string;
}
const accept = (u: TestUser, token: string) => api().post(`/api/v1/invitations/${token}/accept`).set(auth(u.token));

describe("TEAM roles", () => {
  it("a link joiner starts as viewer (wave limit kept); opening the link again keeps the roles given since", async () => {
    const { raceUuid: r } = await publishRace(owner, 2, 1);
    const judge = await newUser("TrJudge");
    // An older app's link still asks for working roles.
    const token = await link(r, ["start", "counter", "checkin"], { waves: [1], screens: { live: { view: true, update: true } } });
    expect((await api().get(`/api/v1/invitations/${token}`).set(auth(judge.token))).body.roles).toEqual(["viewer"]);
    expect((await accept(judge, token)).status).toBe(200);
    expect(await member(r, judge)).toEqual({ roles: ["viewer"], permissions: { waves: [1] } });

    await api().patch(`/api/v1/races/${r}/members/${judge.id}`).set(auth(owner.token)).send({ roles: ["counter"] });
    expect((await accept(judge, token)).status).toBe(200);
    expect((await member(r, judge))!.roles).toEqual(["counter"]);
  });

  it("an admin publishes and finishes the race but cannot appoint or remove admins or delete it; a judge can do none of it", async () => {
    const { raceUuid: r } = await publishRace(owner, 1, 1);
    const admin = await newUser("TrAdmin");
    const other = await newUser("TrAdmin2");
    const judge = await newUser("TrStart");
    await addMember(owner, r, admin, ["admin"]);
    await addMember(owner, r, other, ["admin"]);
    await addMember(owner, r, judge, ["start", "checkin", "counter", "results", "approve"]);
    await api().put(`/api/v1/races/${r}/member-writes`).set(auth(owner.token)).send({ enabled: true });
    const publish = (u: TestUser) => api().put(`/api/v1/races/${r}/publication`).set(auth(u.token)).send({ published: true });
    const finalize = (u: TestUser) => api().post(`/api/v1/races/${r}/finalize`).set(auth(u.token));

    expect((await publish(judge)).status).toBe(403);
    expect((await finalize(judge)).status).toBe(403);
    expect((await api().patch(`/api/v1/races/${r}/members/${judge.id}`).set(auth(admin.token)).send({ roles: ["admin"] })).status).toBe(403);
    expect((await api().delete(`/api/v1/races/${r}/members/${other.id}`).set(auth(admin.token))).status).toBe(403);
    expect((await publish(admin)).status).toBe(200);
    expect((await finalize(admin)).status).toBe(201);
    // "Delete" by anyone but the creator only hides the race for them.
    await api().delete(`/api/v1/races/${r}`).set(auth(admin.token));
    expect((await snapshot(owner, r)).race.uuid).toBe(r);
  });

  it("019 keeps what counter and results judges could do, once", async () => {
    const { raceUuid: r } = await publishRace(owner, 1, 1);
    const counter = await newUser("TrOldCounter");
    const later = await newUser("TrNewCounter");
    await addMember(owner, r, counter, ["counter"]);
    // Put the pre-019 constraint back, as on a database that has not had the migration (no 'approve' rows).
    await db.query(`UPDATE race_members SET roles = array_remove(roles, 'approve')`);
    await db.query(`ALTER TABLE race_members DROP CONSTRAINT race_members_roles_known`);
    await db.query(`ALTER TABLE race_members ADD CONSTRAINT race_members_roles_known CHECK (roles <@ ARRAY['admin','start','counter','checkin','results','viewer']::text[])`);
    const migration = readFileSync(new URL("../../sql/019-team-roles.sql", import.meta.url), "utf8");
    await db.query(migration);
    expect(await member(r, counter)).toEqual({ roles: ["counter", "results"], permissions: { approveCategories: true } });

    await addMember(owner, r, later, ["counter"]);
    await db.query(migration); // again: a judge set up since is not widened
    expect(await member(r, later)).toEqual({ roles: ["counter"], permissions: {} });
  });
});
