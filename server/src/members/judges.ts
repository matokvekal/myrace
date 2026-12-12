/**
 * TEAM judge assignment (TASK-029): add judges before they join, status, restore, history.
 *
 * One identity: `users.id`. A judge is never copied per organizer or race. A PENDING assignment is an
 * `invitations` row addressed to an email or a user (its link secret is discarded: it is claimed by
 * opening the race's ordinary invitation link, see accept() in routes.ts). Verified email only MATCHES
 * a pending assignment to an account; it never replaces the user id.
 *
 * Who may be offered / seen is decided in ONE place, `managedRaceUuids`. Today that is the races the
 * requester owns or administers. Organization support later widens only that function (races of an
 * organization the requester manages, through races."accountId" + account_members); nothing else here
 * knows about organizers.
 */
import { Router } from "express";
import { z } from "zod";
import { authed, requireAuth } from "../auth/auth.js";
import { db, type Db, tx } from "../db/pool.js";
import { ApiError, normalizeEmail, randomToken, route, sha256 } from "../lib/core.js";
import { refreshMemberSockets } from "../realtime/socket.js";
import { delegationError, validatePermissions, validateRoles, type MemberPermissions } from "../../../src/shared/race/access.js";
import { MEMBER_ROLES } from "../../../src/shared/race/roles.js";
import type { MemberRole } from "../../../src/shared/race/roles.js";
import { raceNotFound, requireMember } from "../races/access.js";
import { announceSeq, logServerEvent } from "../races/audit.js";
import type { AssignmentRow } from "./claim.js";

const ASSIGNMENT_DAYS = 90;

const rolesSchema = z.array(z.string()).min(1).max(MEMBER_ROLES.length).superRefine((v, c) => {
  const e = validateRoles(v);
  if (e) c.addIssue({ code: "custom", message: e });
});
const permissionsSchema = z.unknown().superRefine((v, c) => {
  const e = validatePermissions(v);
  if (e) c.addIssue({ code: "custom", message: e });
});

const raceUuidOf = (req: { params: Record<string, unknown> }) => String(req.params.raceUuid);

/** The ONLY definition of "races this person manages" (see the file comment: the organization seam). */
export async function managedRaceUuids(d: Db, userId: string): Promise<string[]> {
  const rows = await d.query<{ uuid: string }>(
    `SELECT r.uuid FROM races r
     LEFT JOIN race_members m ON m."raceUuid" = r.uuid AND m."userId" = $1 AND m."revokedAt" IS NULL
     WHERE r."deletedAt" IS NULL AND (r."ownerUserId" = $1 OR 'admin' = ANY(m.roles))`,
    [userId],
  );
  return rows.map((r) => r.uuid);
}

export const verifiedEmails = async (d: Db, userId: string): Promise<string[]> =>
  (await d.query<{ email: string }>(`SELECT DISTINCT email FROM user_identities WHERE "userId" = $1 AND "emailVerified" AND email IS NOT NULL`, [userId])).map((r) => r.email);

export { claimableBy, type AssignmentRow } from "./claim.js";

/** Open (unused, unexpired, not withdrawn) assignments of a race, locked for the caller's transaction. */
export const openAssignments = (d: Db, raceUuid: string) =>
  d.query<AssignmentRow>(
    `SELECT i.id, i.email, i."userId", i.roles, i.permissions, i."createdBy", i."createdAt" FROM invitations i
     WHERE i."raceUuid" = $1 AND (i.email IS NOT NULL OR i."userId" IS NOT NULL)
       AND i."revokedAt" IS NULL AND i."declinedAt" IS NULL AND i."expiresAt" > now() AND i."useCount" < i."maxUses"
     FOR UPDATE`,
    [raceUuid],
  );

/** Withdraws what is still waiting for this person (used when they are removed). */
export async function cancelAssignmentsFor(d: Db, raceUuid: string, userId: string): Promise<void> {
  const emails = await verifiedEmails(d, userId);
  await d.query(
    `UPDATE invitations SET "revokedAt" = now()
     WHERE "raceUuid" = $1 AND "revokedAt" IS NULL AND "useCount" < "maxUses" AND (email IS NOT NULL OR "userId" IS NOT NULL)
       AND ("userId" = $2 OR email = ANY($3::text[]))`,
    [raceUuid, userId, emails],
  );
}

const like = (q: string) => `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;

// --- /me/judges: people from races I manage (never a global directory) -----------------------------

export const judgeDirectoryRouter = Router();
judgeDirectoryRouter.use(requireAuth);

judgeDirectoryRouter.get("/", route(async (req, res) => {
  const me = authed(req).userId;
  const q = z.string().max(80).default("").parse(req.query.q ?? "").trim();
  const race = req.query.race ? z.string().uuid().parse(req.query.race) : null;
  if (race) await requireMember(db, race, me, ["team", "update"]);
  const managed = await managedRaceUuids(db, me);
  const rows = managed.length
    ? await db.query(
        `SELECT u.id AS "userId", u.name, u.email, count(DISTINCT m."raceUuid")::int AS races, max(m."updatedAt") AS "lastAt"
         FROM race_members m JOIN users u ON u.id = m."userId"
         WHERE m."raceUuid" = ANY($1::uuid[]) AND m."userId" <> $2
           AND NOT EXISTS (SELECT 1 FROM temporary_users t WHERE t."userId" = m."userId")
           AND ($3 = '' OR u.name ILIKE $4 OR u.email ILIKE $4)
           AND ($5::uuid IS NULL OR NOT EXISTS (SELECT 1 FROM race_members x WHERE x."raceUuid" = $5 AND x."userId" = m."userId" AND x."revokedAt" IS NULL))
         GROUP BY u.id ORDER BY max(m."updatedAt") DESC LIMIT 50`,
        [managed, me, q, like(q), race],
      )
    : [];
  res.json({ judges: rows });
}));

// --- race-scoped ------------------------------------------------------------------------------

export const judgesRouter = Router({ mergeParams: true });
judgesRouter.use(requireAuth);

const person = z.union([
  z.object({ userId: z.string().uuid() }).strict(),
  z.object({ name: z.string().trim().min(1).max(120), email: z.string().trim().email().max(254) }).strict(),
]);
const assignBody = z.object({ people: z.array(person).min(1).max(50), roles: rolesSchema, permissions: permissionsSchema.default({}) });

type AssignStatus = "pending" | "updated" | "already_member" | "restored" | "not_found";

/** POST /races/:uuid/assignments — add judges with their roles before they join. */
judgesRouter.post("/assignments", route(async (req, res) => {
  const body = assignBody.parse(req.body);
  const roles = body.roles as MemberRole[];
  const permissions = body.permissions as MemberPermissions;
  const m = await requireMember(db, raceUuidOf(req), authed(req).userId, ["team", "update"]);
  const denied = delegationError(m.isOwner, null, { roles, permissions });
  if (denied) throw new ApiError(403, "owner_only_admin", denied);
  const managed = new Set(await managedRaceUuids(db, m.userId));

  let lastSeq: number | null = null;
  const restored: string[] = [];
  const results = await tx(async (d) => {
    const race = await d.one<{ ownerUserId: string }>(`SELECT "ownerUserId" FROM races WHERE uuid = $1 FOR UPDATE`, [m.raceUuid]);
    if (!race) throw raceNotFound();
    const out: { ref: string; status: AssignStatus }[] = [];
    const expiresAt = new Date(Date.now() + ASSIGNMENT_DAYS * 86_400_000);

    for (const p of body.people) {
      let userId: string | null = null;
      let email: string | null = null;
      let name: string | null = null;
      if ("userId" in p) {
        // Only people who worked on a race this requester manages (no global directory).
        const known = await d.one<{ name: string; email: string | null }>(
          `SELECT u.name, u.email FROM users u
           WHERE u.id = $1 AND EXISTS (SELECT 1 FROM race_members x WHERE x."userId" = u.id AND x."raceUuid" = ANY($2::uuid[]))
             AND NOT EXISTS (SELECT 1 FROM temporary_users t WHERE t."userId" = u.id)`,
          [p.userId, [...managed]],
        );
        if (!known) { out.push({ ref: p.userId, status: "not_found" }); continue; }
        userId = p.userId; email = known.email ? normalizeEmail(known.email) : null; name = known.name;
      } else {
        email = normalizeEmail(p.email); name = p.name;
        // A verified account for this email: associate the assignment with that user id (same answer either way).
        const idn = await d.one<{ userId: string }>(`SELECT "userId" FROM user_identities WHERE email = $1 AND "emailVerified" LIMIT 1`, [email]);
        userId = idn?.userId ?? null;
        if (!userId) {
          // An account that registered with this address but never verified it can't be matched safely;
          // if it is already a member, that is still the same person: don't add a second identity.
          userId = (await d.one<{ id: string }>(
            `SELECT u.id FROM users u JOIN race_members x ON x."userId" = u.id AND x."raceUuid" = $2 AND x."revokedAt" IS NULL WHERE lower(u.email) = $1 LIMIT 1`,
            [email, m.raceUuid],
          ))?.id ?? null;
          if (userId) { out.push({ ref: email, status: "already_member" }); continue; }
        }
      }
      // Echo what the caller sent: the user id for a picked judge, the address for a typed one.
      const ref = "userId" in p ? p.userId : email!;

      if (userId) {
        if (userId === race.ownerUserId) { out.push({ ref, status: "already_member" }); continue; }
        const cur = await d.one<{ roles: MemberRole[]; permissions: MemberPermissions; revokedAt: Date | null }>(
          `SELECT roles, permissions, "revokedAt" FROM race_members WHERE "raceUuid" = $1 AND "userId" = $2 FOR UPDATE`, [m.raceUuid, userId]);
        if (cur && !cur.revokedAt) { out.push({ ref, status: "already_member" }); continue; }
        if (cur) {
          // Removed earlier: only an explicit assignment by a manager brings them back.
          const why = delegationError(m.isOwner, cur, { roles, permissions });
          if (why) throw new ApiError(403, "owner_only_admin", why);
          await d.query(
            `UPDATE race_members SET roles = $3, permissions = $4, "revokedAt" = NULL, "activatedAt" = now(), "addedBy" = $5, "updatedAt" = now()
             WHERE "raceUuid" = $1 AND "userId" = $2`,
            [m.raceUuid, userId, roles, JSON.stringify(permissions), m.userId],
          );
          lastSeq = await logServerEvent(d, m.raceUuid, m.userId, "MemberChanged", { userId, roles, permissions });
          restored.push(userId);
          out.push({ ref, status: "restored" });
          continue;
        }
      }

      // Pending: one open assignment per person and race (no duplicates).
      const same = (await openAssignments(d, m.raceUuid)).find((a) => (userId && a.userId === userId) || (email && a.email === email));
      if (same) {
        const why = delegationError(m.isOwner, same, { roles, permissions });
        if (why) throw new ApiError(403, "owner_only_admin", why);
        await d.query(
          `UPDATE invitations SET roles = $2, permissions = $3, "displayName" = COALESCE($4, "displayName"), "expiresAt" = $5 WHERE id = $1`,
          [same.id, roles, JSON.stringify(permissions), name, expiresAt],
        );
        lastSeq = await logServerEvent(d, m.raceUuid, m.userId, "RaceAdmin", { op: "assignmentChanged", invitationId: same.id, roles });
        out.push({ ref, status: "updated" });
        continue;
      }
      const row = await d.one<{ id: string }>(
        `INSERT INTO invitations ("raceUuid", email, "userId", "displayName", "tokenHash", roles, permissions, "maxUses", "createdBy", "expiresAt")
         VALUES ($1, $2, $3, $4, $5, $6, $7, 1, $8, $9) RETURNING id`,
        [m.raceUuid, email, userId, name, sha256(randomToken(24)), roles, JSON.stringify(permissions), m.userId, expiresAt],
      );
      lastSeq = await logServerEvent(d, m.raceUuid, m.userId, "RaceAdmin", {
        op: "invitationCreated", invitationId: row!.id, email, userId, link: false, roles, waves: permissions.waves ?? null, assignment: true,
      });
      out.push({ ref, status: "pending" });
    }
    return out;
  });
  for (const u of restored) await refreshMemberSockets(m.raceUuid, u);
  if (lastSeq) await announceSeq(m.raceUuid, lastSeq);
  res.status(201).json({ results });
}));

/** PATCH /races/:uuid/assignments/:id — roles of a judge who has not joined yet. */
judgesRouter.patch("/assignments/:id", route(async (req, res) => {
  const body = z.object({ roles: rolesSchema.optional(), permissions: permissionsSchema.optional() }).parse(req.body);
  const m = await requireMember(db, raceUuidOf(req), authed(req).userId, ["team", "update"]);
  const id = z.string().uuid().parse(req.params.id);
  const seq = await tx(async (d) => {
    const cur = (await openAssignments(d, m.raceUuid)).find((a) => a.id === id);
    if (!cur) throw new ApiError(404, "not_found", "No such pending judge");
    const roles = (body.roles as MemberRole[] | undefined) ?? cur.roles;
    const permissions = (body.permissions as MemberPermissions | undefined) ?? cur.permissions;
    const denied = delegationError(m.isOwner, cur, { roles, permissions });
    if (denied) throw new ApiError(403, "owner_only_admin", denied);
    await d.query(`UPDATE invitations SET roles = $2, permissions = $3 WHERE id = $1`, [id, roles, JSON.stringify(permissions)]);
    return logServerEvent(d, m.raceUuid, m.userId, "RaceAdmin", { op: "assignmentChanged", invitationId: id, roles });
  });
  await announceSeq(m.raceUuid, seq);
  res.json({ ok: true });
}));

/** POST /races/:uuid/members/:userId/restore — a manager explicitly brings a removed judge back. */
judgesRouter.post("/members/:userId/restore", route(async (req, res) => {
  const body = z.object({ roles: rolesSchema.optional(), permissions: permissionsSchema.optional() }).default({}).parse(req.body ?? {});
  const m = await requireMember(db, raceUuidOf(req), authed(req).userId, ["team", "update"]);
  const target = z.string().uuid().parse(req.params.userId);
  const seq = await tx(async (d) => {
    if (!(await d.one(`SELECT 1 FROM races WHERE uuid = $1 FOR UPDATE`, [m.raceUuid]))) throw raceNotFound();
    const cur = await d.one<{ roles: MemberRole[]; permissions: MemberPermissions; revokedAt: Date | null }>(
      `SELECT roles, permissions, "revokedAt" FROM race_members WHERE "raceUuid" = $1 AND "userId" = $2 FOR UPDATE`, [m.raceUuid, target]);
    if (!cur || !cur.revokedAt) throw new ApiError(404, "not_found", "No removed judge with this id");
    const roles = (body.roles as MemberRole[] | undefined) ?? (cur.roles.length ? cur.roles : ["viewer"]);
    const permissions = (body.permissions as MemberPermissions | undefined) ?? cur.permissions;
    const denied = delegationError(m.isOwner, cur, { roles, permissions });
    if (denied) throw new ApiError(403, "owner_only_admin", denied);
    await d.query(
      `UPDATE race_members SET roles = $3, permissions = $4, "revokedAt" = NULL, "activatedAt" = now(), "addedBy" = $5, "updatedAt" = now()
       WHERE "raceUuid" = $1 AND "userId" = $2`,
      [m.raceUuid, target, roles, JSON.stringify(permissions), m.userId],
    );
    return logServerEvent(d, m.raceUuid, m.userId, "MemberChanged", { userId: target, roles, permissions });
  });
  await refreshMemberSockets(m.raceUuid, target);
  await announceSeq(m.raceUuid, seq);
  res.json({ ok: true });
}));

type Kind = "invited" | "joined" | "restored" | "roles" | "removed" | "assignment";
interface Step { at: string; kind: Kind; roles: string[] | null; by: string | null }

/** GET /races/:uuid/members/:userId/history — this judge's races, limited to races the requester manages. */
judgesRouter.get("/members/:userId/history", route(async (req, res) => {
  const m = await requireMember(db, raceUuidOf(req), authed(req).userId, ["team", "update"]);
  const target = z.string().uuid().parse(req.params.userId);
  const judge = await db.one<{ userId: string; name: string; email: string | null }>(
    `SELECT u.id AS "userId", u.name, u.email FROM users u
     WHERE u.id = $1 AND (EXISTS (SELECT 1 FROM race_members x WHERE x."userId" = u.id AND x."raceUuid" = $2)
                       OR EXISTS (SELECT 1 FROM invitations i WHERE i."userId" = u.id AND i."raceUuid" = $2))`,
    [target, m.raceUuid],
  );
  if (!judge) throw new ApiError(404, "not_found", "No such judge in this race");
  const managed = await managedRaceUuids(db, m.userId);
  const emails = await verifiedEmails(db, target);

  const members = await db.query<{ raceUuid: string; roles: MemberRole[]; createdAt: Date; activatedAt: Date | null; revokedAt: Date | null; addedByName: string | null }>(
    `SELECT x."raceUuid", x.roles, x."createdAt", x."activatedAt", x."revokedAt", ab.name AS "addedByName"
     FROM race_members x LEFT JOIN users ab ON ab.id = x."addedBy"
     WHERE x."userId" = $1 AND x."raceUuid" = ANY($2::uuid[])`,
    [target, managed],
  );
  const invites = await db.query<{ raceUuid: string; roles: MemberRole[]; createdAt: Date; byName: string }>(
    `SELECT i."raceUuid", i.roles, i."createdAt", u.name AS "byName" FROM invitations i JOIN users u ON u.id = i."createdBy"
     WHERE i."raceUuid" = ANY($2::uuid[]) AND (i.email IS NOT NULL OR i."userId" IS NOT NULL)
       AND (i."userId" = $1 OR i.email = ANY($3::text[])) ORDER BY i."createdAt"`,
    [target, managed, emails],
  );
  const raceIds = [...new Set([...members.map((x) => x.raceUuid), ...invites.map((x) => x.raceUuid)])].slice(0, 100);
  if (!raceIds.length) return res.json({ judge, races: [] });
  const races = await db.query<{ uuid: string; name: string; date: string; location: string }>(
    `SELECT uuid, name, date, location FROM races WHERE uuid = ANY($1::uuid[]) AND "deletedAt" IS NULL`, [raceIds]);
  const events = await db.query<{ raceUuid: string; type: string; payload: Record<string, unknown>; eventAt: Date; actor: string | null; actorName: string | null }>(
    `SELECT e."raceUuid", e.type, e.payload, e."eventAt", e."userId" AS actor, a.name AS "actorName"
     FROM race_events e LEFT JOIN users a ON a.id = e."userId"
     WHERE e."raceUuid" = ANY($1::uuid[]) AND e.applied
       AND ((e.type = 'MemberChanged' AND e.payload->>'userId' = $2)
         OR (e.type = 'RaceAdmin' AND e.payload->>'op' IN ('invitationCreated', 'assignmentChanged')
             AND (e.payload->>'userId' = $2 OR e.payload->>'email' = ANY($3::text[]))))
     ORDER BY e.seq`,
    [raceIds, target, emails],
  );
  const work = await db.query<{ raceUuid: string; n: number }>(
    `SELECT "raceUuid", count(*)::int AS n FROM race_events
     WHERE "raceUuid" = ANY($1::uuid[]) AND "userId" = $2 AND applied AND type NOT IN ('MemberChanged', 'RaceAdmin') GROUP BY "raceUuid"`,
    [raceIds, target],
  );

  const out = races.map((r) => {
    const mem = members.find((x) => x.raceUuid === r.uuid);
    const inv = invites.filter((x) => x.raceUuid === r.uuid);
    const actions = work.find((w) => w.raceUuid === r.uuid)?.n ?? 0;
    let active = false;
    let everActive = false;
    const timeline: Step[] = [];
    for (const e of events.filter((x) => x.raceUuid === r.uuid)) {
      const at = e.eventAt.toISOString();
      if (e.type === "RaceAdmin") {
        const roles = (e.payload.roles as string[] | undefined) ?? null;
        timeline.push({ at, kind: e.payload.op === "assignmentChanged" ? "assignment" : "invited", roles, by: e.actorName });
        continue;
      }
      const roles = e.payload.roles as string[] | null;
      if (roles === null) { active = false; timeline.push({ at, kind: "removed", roles: null, by: e.actorName }); continue; }
      timeline.push({ at, kind: !active ? (everActive ? "restored" : "joined") : "roles", roles, by: e.actorName });
      active = true; everActive = true;
    }
    const status = mem?.revokedAt ? "removed" : mem && actions > 0 ? "participated" : mem ? "joined" : "invited";
    return {
      raceUuid: r.uuid, name: r.name, date: r.date, location: r.location,
      roles: mem?.revokedAt ? [] : mem?.roles ?? inv.at(-1)?.roles ?? [],
      status,
      invitedAt: inv[0]?.createdAt ?? null,
      invitedBy: inv[0]?.byName ?? null,
      joinedAt: mem?.createdAt ?? null,
      assignedBy: mem?.addedByName ?? null,
      removedAt: mem?.revokedAt ?? null,
      actions,
      timeline,
    };
  }).sort((a, b) => String(b.date).localeCompare(String(a.date)));
  res.json({ judge, races: out });
}));
