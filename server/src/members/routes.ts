/**
 * Race members and invitations (FR-9–FR-13).
 *
 *  - Members: list, change roles/permissions/scope, revoke. The owner's
 *    membership is protected. Each change is a MemberChanged entry in the
 *    race's action log (audit) and reaches the member's open sockets at once.
 *  - Invitations: by email, existing user, directory contacts or groups, or an
 *    open link/QR. Access starts only when the invitee signs in and accepts;
 *    an email invitation must be accepted by an account that verified that email.
 *    Only a hash of the link secret is stored.
 */
import { Router } from "express";
import QRCode from "qrcode";
import { z } from "zod";
import { env } from "../config/env.js";
import { authed, loadUser, requireAuth } from "../auth/auth.js";
import { db, type Db, tx } from "../db/pool.js";
import { ApiError, normalizeEmail, randomToken, route, sha256 } from "../lib/core.js";
import { sendMail } from "../lib/messaging.js";
import { refreshMemberSockets } from "../realtime/socket.js";
import { delegationError, isAdminLike, validatePermissions, validateRoles, type MemberPermissions } from "../../../src/shared/race/access.js";
import { MEMBER_ROLES } from "../../../src/shared/race/roles.js";
import type { MemberRole } from "../../../src/shared/race/roles.js";
import { raceNotFound, requireMember } from "../races/access.js";
import { announceSeq, logServerEvent } from "../races/audit.js";
import { cancelAssignmentsFor, claimableBy, openAssignments, verifiedEmails } from "./judges.js";

const rolesSchema = z.array(z.string()).max(MEMBER_ROLES.length).superRefine((v, c) => {
  const e = validateRoles(v);
  if (e) c.addIssue({ code: "custom", message: e });
});
const permissionsSchema = z.unknown().superRefine((v, c) => {
  const e = validatePermissions(v);
  if (e) c.addIssue({ code: "custom", message: e });
});

/** Records a membership change in the race log (audit) without changing race data. */
const logMemberChange = (d: Db, raceUuid: string, actorId: string, payload: { userId: string; roles: MemberRole[] | null; permissions: MemberPermissions }) =>
  logServerEvent(d, raceUuid, actorId, "MemberChanged", payload);

export const membersRouter = Router({ mergeParams: true });
membersRouter.use(requireAuth);

const raceUuidOf = (req: { params: Record<string, unknown> }) => String(req.params.raceUuid);

membersRouter.get("/members", route(async (req, res) => {
  const m = await requireMember(db, raceUuidOf(req), authed(req).userId, ["team", "view"]);
  const members = await db.query(
    `SELECT m."userId", u.name, u.email, m.roles, m.permissions, m."createdAt", m."updatedAt", m."revokedAt", m."activatedAt",
            (r."ownerUserId" = m."userId") AS "isOwner", t."expiresAt" AS "trialUntil", t."revokedAt" AS "trialRevokedAt",
            -- Synced: a device of this user reported (POST /sync, after applying the data) since access started.
            EXISTS (SELECT 1 FROM sync_cursors c WHERE c."raceUuid" = m."raceUuid" AND c."userId" = m."userId"
                    AND c."lastSeenAt" >= COALESCE(m."activatedAt", m."createdAt")) AS synced
     FROM race_members m JOIN users u ON u.id = m."userId" JOIN races r ON r.uuid = m."raceUuid"
     LEFT JOIN temporary_users t ON t."userId" = m."userId"
     WHERE m."raceUuid" = $1 ORDER BY "isOwner" DESC, m."createdAt"`,
    [m.raceUuid],
  );
  // Judges assigned but not joined yet (an invitation addressed to an email / a user).
  const pending = await db.query(
    `SELECT i.id, COALESCE(i."displayName", u.name, i.email) AS name, COALESCE(i.email, u.email) AS email, i."userId",
            i.roles, i.permissions, i."createdAt", i."expiresAt"
     FROM invitations i LEFT JOIN users u ON u.id = i."userId"
     WHERE i."raceUuid" = $1 AND (i.email IS NOT NULL OR i."userId" IS NOT NULL)
       AND i."revokedAt" IS NULL AND i."declinedAt" IS NULL AND i."expiresAt" > now() AND i."useCount" < i."maxUses"
       AND NOT EXISTS (SELECT 1 FROM race_members x WHERE x."raceUuid" = i."raceUuid" AND x."userId" = i."userId" AND x."revokedAt" IS NULL)
     ORDER BY i."createdAt"`,
    [m.raceUuid],
  );
  res.json({ members, pending });
}));

membersRouter.patch("/members/:userId", route(async (req, res) => {
  const body = z.object({ roles: rolesSchema.optional(), permissions: permissionsSchema.optional() }).parse(req.body);
  const m = await requireMember(db, raceUuidOf(req), authed(req).userId, ["team", "update"]);
  const target = String(req.params.userId);
  const seq = await tx(async (d) => {
    const race = await d.one<{ ownerUserId: string }>(`SELECT "ownerUserId" FROM races WHERE uuid = $1 FOR UPDATE`, [m.raceUuid]);
    if (race!.ownerUserId === target) throw new ApiError(403, "owner_protected", "The race owner's access cannot be changed");
    const cur = await d.one<{ roles: MemberRole[]; permissions: MemberPermissions }>(
      `SELECT roles, permissions FROM race_members WHERE "raceUuid" = $1 AND "userId" = $2 AND "revokedAt" IS NULL`,
      [m.raceUuid, target],
    );
    if (!cur) throw new ApiError(404, "not_found", "No such member");
    const roles = (body.roles as MemberRole[] | undefined) ?? cur.roles;
    const permissions = (body.permissions as MemberPermissions | undefined) ?? cur.permissions;
    const denied = delegationError(m.isOwner, cur, { roles, permissions });
    if (denied) throw new ApiError(403, "owner_only_admin", denied);
    await d.query(
      `UPDATE race_members SET roles = $3, permissions = $4, "updatedAt" = now() WHERE "raceUuid" = $1 AND "userId" = $2`,
      [m.raceUuid, target, roles, JSON.stringify(permissions)],
    );
    return logMemberChange(d, m.raceUuid, m.userId, { userId: target, roles, permissions });
  });
  await refreshMemberSockets(m.raceUuid, target);
  await announceSeq(m.raceUuid, seq);
  res.json({ ok: true });
}));

membersRouter.delete("/members/:userId", route(async (req, res) => {
  const m = await requireMember(db, raceUuidOf(req), authed(req).userId, ["team", "update"]);
  const target = String(req.params.userId);
  const seq = await tx(async (d) => {
    const race = await d.one<{ ownerUserId: string }>(`SELECT "ownerUserId" FROM races WHERE uuid = $1 FOR UPDATE`, [m.raceUuid]);
    if (race!.ownerUserId === target) throw new ApiError(403, "owner_protected", "The race owner cannot be removed");
    const cur = await d.one<{ roles: MemberRole[]; permissions: MemberPermissions }>(
      `SELECT roles, permissions FROM race_members WHERE "raceUuid" = $1 AND "userId" = $2 AND "revokedAt" IS NULL`,
      [m.raceUuid, target],
    );
    const denied = cur ? delegationError(m.isOwner, cur, null) : null;
    if (denied) throw new ApiError(403, "owner_only_admin", denied);
    const n = await d.query(
      `UPDATE race_members SET "revokedAt" = now(), "updatedAt" = now() WHERE "raceUuid" = $1 AND "userId" = $2 AND "revokedAt" IS NULL RETURNING 1`,
      [m.raceUuid, target],
    );
    if (n.length === 0) throw new ApiError(404, "not_found", "No such member");
    // What was still waiting for this person must not bring them back (a later assignment can).
    await cancelAssignmentsFor(d, m.raceUuid, target);
    return logMemberChange(d, m.raceUuid, m.userId, { userId: target, roles: null, permissions: {} });
  });
  await refreshMemberSockets(m.raceUuid, target);
  await announceSeq(m.raceUuid, seq);
  res.status(204).end();
}));

// --- invitations ---

const inviteBody = z.object({
  emails: z.array(z.string().email()).max(200).default([]),
  userIds: z.array(z.string().uuid()).max(200).default([]),
  contactIds: z.array(z.string().uuid()).max(500).default([]),
  groupIds: z.array(z.string().uuid()).max(50).default([]),
  /** An open link/QR anyone signed in can use (up to maxUses times). */
  link: z.boolean().default(false),
  maxUses: z.number().int().min(1).max(500).default(1),
  roles: rolesSchema.default([]),
  permissions: permissionsSchema.default({}),
  expiresInDays: z.number().int().min(1).max(90).default(14),
  sendEmail: z.boolean().default(true),
  message: z.string().max(500).optional(),
});

const inviteUrl = (secret: string) => `${env.APP_URL.replace(/\/$/, "")}/invite/${secret}`;

membersRouter.post("/invitations", route(async (req, res) => {
  const body = inviteBody.parse(req.body);
  const m = await requireMember(db, raceUuidOf(req), authed(req).userId, ["team", "update"]);
  const denied = delegationError(m.isOwner, null, { roles: body.roles as MemberRole[], permissions: body.permissions as MemberPermissions });
  if (denied) throw new ApiError(403, "owner_only_admin", denied);
  const me = await loadUser(db, m.userId);
  const race = await db.one<{ name: string; date: string }>(`SELECT name, date FROM races WHERE uuid = $1`, [m.raceUuid]);

  // Resolve directory contacts and groups (the caller's own directory only).
  const contacts = await db.query<{ email: string | null; userId: string | null }>(
    `SELECT DISTINCT c.email, c."userId" FROM contacts c
     LEFT JOIN contact_group_members gm ON gm."contactId" = c.id
     LEFT JOIN contact_groups g ON g.id = gm."groupId"
     WHERE c."ownerUserId" = $1 AND (c.id = ANY($2::uuid[]) OR (g."ownerUserId" = $1 AND g.id = ANY($3::uuid[])))`,
    [m.userId, body.contactIds, body.groupIds],
  );
  const targets = new Map<string, { email: string | null; userId: string | null }>();
  for (const e of body.emails) targets.set(`e:${normalizeEmail(e)}`, { email: normalizeEmail(e), userId: null });
  for (const u of body.userIds) targets.set(`u:${u}`, { email: null, userId: u });
  for (const c of contacts) {
    if (c.userId) targets.set(`u:${c.userId}`, { email: null, userId: c.userId });
    else if (c.email) targets.set(`e:${c.email}`, { email: c.email, userId: null });
  }
  if (body.link) targets.set("link", { email: null, userId: null });
  if (targets.size === 0) throw new ApiError(400, "invalid", "Choose who to invite, or create a link");

  const expiresAt = new Date(Date.now() + body.expiresInDays * 86_400_000);
  let lastSeq: number | null = null;
  // All rows in one transaction under the race row lock (no foreign keys: a race
  // deleted meanwhile must not keep invitations); invited accounts must exist.
  const rows = await tx(async (d) => {
    // FOR UPDATE (not SHARE): each invitation's audit entry advances races."lastSeq".
    if (!(await d.one(`SELECT 1 FROM races WHERE uuid = $1 FOR UPDATE`, [m.raceUuid]))) throw raceNotFound();
    const out: { id: string; secret: string; key: string; t: { email: string | null; userId: string | null } }[] = [];
    for (const [key, t] of targets) {
      if (t.userId && !(await d.one(`SELECT 1 FROM users WHERE id = $1`, [t.userId]))) continue;
      const secret = randomToken(24);
      const row = await d.one<{ id: string }>(
        `INSERT INTO invitations ("raceUuid", email, "userId", "tokenHash", roles, permissions, "maxUses", "createdBy", "expiresAt")
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING id`,
        [m.raceUuid, t.email, t.userId, sha256(secret), body.roles, JSON.stringify(body.permissions), key === "link" ? body.maxUses : 1, m.userId, expiresAt],
      );
      out.push({ id: row!.id, secret, key, t });
      lastSeq = await logServerEvent(d, m.raceUuid, m.userId, "RaceAdmin", {
        op: "invitationCreated", invitationId: row!.id, email: t.email, userId: t.userId, link: key === "link",
        roles: body.roles as MemberRole[], waves: (body.permissions as MemberPermissions).waves ?? null,
      });
    }
    return out;
  });
  if (lastSeq) await announceSeq(m.raceUuid, lastSeq);
  const created = [];
  for (const { id, secret, key, t } of rows) {
    const url = inviteUrl(secret);
    let emailTo = t.email;
    if (!emailTo && t.userId) emailTo = (await db.one<{ email: string | null }>(`SELECT email FROM users WHERE id = $1`, [t.userId]))?.email ?? null;
    if (body.sendEmail && emailTo) {
      await sendMail(
        emailTo,
        `${me.name} invites you to ${race!.name}`,
        `${me.name} invited you to help run "${race!.name}" (${race!.date}) on Commissaire.${body.message ? `\n\n${body.message}` : ""}\n\nOpen this link, sign in, and accept:\n${url}\n\nThe invitation expires on ${expiresAt.toDateString()}.`,
      );
      await db.query(`UPDATE invitations SET "sentAt" = now() WHERE id = $1`, [id]);
    }
    created.push({ id, email: t.email, userId: t.userId, link: key === "link", url, qrSvg: await QRCode.toString(url, { type: "svg", margin: 1 }) });
  }
  res.status(201).json({ invitations: created });
}));

membersRouter.get("/invitations", route(async (req, res) => {
  const m = await requireMember(db, raceUuidOf(req), authed(req).userId, ["team", "view"]);
  const rows = await db.query(
    `SELECT i.id, i.email, i."userId", u.name AS "userName", i.roles, i.permissions, i."maxUses", i."useCount",
            i."createdAt", i."expiresAt", i."sentAt", i."revokedAt", i."declinedAt"
     FROM invitations i LEFT JOIN users u ON u.id = i."userId" WHERE i."raceUuid" = $1 ORDER BY i."createdAt" DESC`,
    [m.raceUuid],
  );
  res.json({ invitations: rows });
}));

membersRouter.delete("/invitations/:id", route(async (req, res) => {
  const m = await requireMember(db, raceUuidOf(req), authed(req).userId, ["team", "update"]);
  const id = String(req.params.id);
  const seq = await tx(async (d) => {
    const inv = await d.one<{ roles: MemberRole[]; permissions: MemberPermissions }>(
      `SELECT roles, permissions FROM invitations WHERE id = $1 AND "raceUuid" = $2 FOR UPDATE`, [id, m.raceUuid]);
    if (inv && !m.isOwner && isAdminLike(inv)) throw new ApiError(403, "owner_only_admin", "Only the race owner can withdraw an admin invitation");
    const n = await d.query(`UPDATE invitations SET "revokedAt" = now() WHERE id = $1 AND "raceUuid" = $2 AND "revokedAt" IS NULL RETURNING 1`, [id, m.raceUuid]);
    return n.length ? logServerEvent(d, m.raceUuid, m.userId, "RaceAdmin", { op: "invitationRevoked", invitationId: id }) : null;
  });
  if (seq) await announceSeq(m.raceUuid, seq);
  res.status(204).end();
}));

// --- the invitee side ---

interface InvitationRow {
  id: string;
  raceUuid: string;
  email: string | null;
  userId: string | null;
  roles: MemberRole[];
  permissions: MemberPermissions;
  maxUses: number;
  useCount: number;
  expiresAt: Date;
  revokedAt: Date | null;
  declinedAt: Date | null;
  createdBy: string;
  createdAt: Date;
  ownerUserId: string;
  raceName: string;
  raceDate: string;
  invitedBy: string;
}

const invitationStatus = (i: InvitationRow) =>
  i.declinedAt ? "declined" : i.revokedAt ? "revoked" : i.expiresAt < new Date() ? "expired" : i.useCount >= i.maxUses ? "used" : "valid";

const SELECT_INVITATION = `SELECT i.id, i."raceUuid", i.email, i."userId", i.roles, i.permissions, i."maxUses", i."useCount",
         i."expiresAt", i."revokedAt", i."declinedAt", i."createdBy", i."createdAt", r."ownerUserId", r.name AS "raceName", r.date AS "raceDate", u.name AS "invitedBy"
  FROM invitations i JOIN races r ON r.uuid = i."raceUuid" AND r."deletedAt" IS NULL JOIN users u ON u.id = i."createdBy"`;

/** May this user accept this invitation? Email invitations need that email verified on the account. */
async function canAccept(d: Db, i: InvitationRow, userId: string): Promise<boolean> {
  if (i.userId) return i.userId === userId;
  if (i.email) return !!(await d.one(`SELECT 1 FROM user_identities WHERE "userId" = $1 AND email = $2 AND "emailVerified"`, [userId, i.email]));
  return true; // open link
}

/** An open link (not addressed to anyone): whoever joins through it starts as a viewer. */
const isOpenLink = (i: { email: string | null; userId: string | null }) => !i.email && !i.userId;
/** A link joiner's wave / category limits are kept; nothing that grants a write. */
const scopeOnly = ({ waves, categories }: MemberPermissions): MemberPermissions => ({ ...(waves ? { waves } : {}), ...(categories ? { categories } : {}) });

async function accept(i: InvitationRow, userId: string) {
  const seq = await tx(async (d) => {
    const locked = await d.one<InvitationRow>(`${SELECT_INVITATION} WHERE i.id = $1 FOR UPDATE OF i`, [i.id]);
    if (!locked || invitationStatus(locked) !== "valid") throw new ApiError(410, "invitation_unavailable", "This invitation is no longer valid");
    if (!(await canAccept(d, locked, userId))) {
      throw new ApiError(403, "wrong_account", locked.email ? `This invitation is for ${locked.email}. Sign in with that email (verified) to accept.` : "This invitation is for another account");
    }
    // Race row lock: a race deleted meanwhile gets no member row (no foreign keys).
    const owner = await d.one<{ ownerUserId: string }>(`SELECT "ownerUserId" FROM races WHERE uuid = $1 FOR UPDATE`, [locked.raceUuid]);
    if (!owner) throw raceNotFound();
    if (owner.ownerUserId === userId) return null;
    // Accepting replaces the invitee's access. Only an invitation from the CURRENT owner may
    // replace an admin's access or grant admin (0.2: admin delegation is owner-only) — so a
    // delegated admin can't demote an admin, or hand out admin, through an invitation.
    const row = await d.one<{ roles: MemberRole[]; permissions: MemberPermissions; revokedAt: Date | null }>(
      `SELECT roles, permissions, "revokedAt" FROM race_members WHERE "raceUuid" = $1 AND "userId" = $2`,
      [locked.raceUuid, userId],
    );
    const cur = row && !row.revokedAt ? row : null;
    const open = isOpenLink(locked);
    // An open link: the assignment a manager prepared for this account (its user id, or an email the
    // account VERIFIED), else viewer. An unverified email never matches anything.
    const prepared = open ? claimableBy(await openAssignments(d, locked.raceUuid), userId, await verifiedEmails(d, userId)) : null;
    // Opening the link again never changes the roles a member already has (only a prepared assignment can,
    // e.g. a judge who joined as viewer before verifying their email).
    if (open && cur && !prepared) return null;
    // A removed judge comes back only through an assignment made AFTER the removal: never through a link
    // (old or new) and never through an older invitation.
    if (row?.revokedAt) {
      const after = (when: Date) => when.getTime() > row.revokedAt!.getTime();
      if (!(prepared ? after(prepared.createdAt) : !open && after(locked.createdAt))) {
        throw new ApiError(403, "removed_from_race", "You were removed from this race. Ask the organizer to add you again.");
      }
    }
    let roles: MemberRole[] = open ? ["viewer"] : locked.roles;
    let permissions = open ? scopeOnly(locked.permissions) : locked.permissions;
    let assignedBy: string | null = null;
    if (prepared && !delegationError(prepared.createdBy === owner.ownerUserId, cur, { roles: prepared.roles, permissions: prepared.permissions })) {
      roles = prepared.roles;
      permissions = { ...permissions, ...prepared.permissions };
      assignedBy = prepared.createdBy;
      await d.query(`UPDATE invitations SET "useCount" = "useCount" + 1 WHERE id = $1`, [prepared.id]);
    }
    const denied = delegationError((assignedBy ?? locked.createdBy) === owner.ownerUserId, cur, { roles, permissions });
    if (denied) throw new ApiError(403, "owner_only_admin", denied);
    await d.query(
      `INSERT INTO race_members ("raceUuid", "userId", roles, permissions, "invitationId", "addedBy", "activatedAt")
       VALUES ($1, $2, $3, $4, $5, $6, now())
       ON CONFLICT ("raceUuid", "userId") DO UPDATE SET roles = EXCLUDED.roles, permissions = EXCLUDED.permissions,
         "invitationId" = EXCLUDED."invitationId", "addedBy" = EXCLUDED."addedBy", "revokedAt" = NULL, "activatedAt" = now(), "updatedAt" = now()`,
      [locked.raceUuid, userId, roles, JSON.stringify(permissions), prepared?.id ?? locked.id, assignedBy ?? (open ? null : locked.createdBy)],
    );
    await d.query(`UPDATE invitations SET "useCount" = "useCount" + 1 WHERE id = $1`, [locked.id]);
    return logMemberChange(d, locked.raceUuid, userId, { userId, roles, permissions });
  });
  await refreshMemberSockets(i.raceUuid, userId);
  if (seq) await announceSeq(i.raceUuid, seq);
  return { raceUuid: i.raceUuid };
}

export const invitationsRouter = Router();
invitationsRouter.use(requireAuth);

/** GET /invitations/:token — what the invitation is for (race name, roles), before accepting. */
invitationsRouter.get("/:token", route(async (req, res) => {
  const i = await db.one<InvitationRow>(`${SELECT_INVITATION} WHERE i."tokenHash" = $1`, [sha256(String(req.params.token))]);
  if (!i) throw new ApiError(404, "not_found", "Invitation not found");
  res.json({
    id: i.id, raceUuid: i.raceUuid, raceName: i.raceName, raceDate: i.raceDate, invitedBy: i.invitedBy, roles: isOpenLink(i) ? ["viewer"] : i.roles,
    waves: i.permissions.waves ?? null, status: invitationStatus(i), forEmail: i.email,
    // An admin-like invitation from someone who is no longer the owner (e.g. after a transfer) can't be accepted.
    canAccept: isOpenLink(i) || (await canAccept(db, i, authed(req).userId)) && !delegationError(i.createdBy === i.ownerUserId, await db.one<{ roles: MemberRole[]; permissions: MemberPermissions }>(
      `SELECT roles, permissions FROM race_members WHERE "raceUuid" = $1 AND "userId" = $2 AND "revokedAt" IS NULL`,
      [i.raceUuid, authed(req).userId],
    ), i),
  });
}));

invitationsRouter.post("/:token/accept", route(async (req, res) => {
  const i = await db.one<InvitationRow>(`${SELECT_INVITATION} WHERE i."tokenHash" = $1`, [sha256(String(req.params.token))]);
  if (!i) throw new ApiError(404, "not_found", "Invitation not found");
  res.json(await accept(i, authed(req).userId));
}));

/** Invitations addressed to me (my user, or an email I verified), still valid. */
export const myInvitationsRouter = Router();
myInvitationsRouter.use(requireAuth);

myInvitationsRouter.get("/", route(async (req, res) => {
  const userId = authed(req).userId;
  const rows = await db.query<InvitationRow>(
    `${SELECT_INVITATION}
     WHERE i."revokedAt" IS NULL AND i."declinedAt" IS NULL AND i."expiresAt" > now() AND i."useCount" < i."maxUses"
       AND (i."userId" = $1 OR i.email IN (SELECT email FROM user_identities WHERE "userId" = $1 AND "emailVerified" AND email IS NOT NULL))
       AND NOT EXISTS (SELECT 1 FROM race_members m WHERE m."raceUuid" = i."raceUuid" AND m."userId" = $1 AND m."revokedAt" IS NULL)
       AND NOT EXISTS (SELECT 1 FROM race_members m WHERE m."raceUuid" = i."raceUuid" AND m."userId" = $1 AND m."revokedAt" > i."createdAt")`,
    [userId],
  );
  res.json({ invitations: rows.map((i) => ({ id: i.id, raceUuid: i.raceUuid, raceName: i.raceName, raceDate: i.raceDate, invitedBy: i.invitedBy, roles: i.roles, waves: i.permissions.waves ?? null, expiresAt: i.expiresAt })) });
}));

myInvitationsRouter.post("/:id/accept", route(async (req, res) => {
  const i = await db.one<InvitationRow>(`${SELECT_INVITATION} WHERE i.id = $1`, [String(req.params.id)]);
  if (!i || !(i.userId || i.email)) throw raceNotFound();
  res.json(await accept(i, authed(req).userId));
}));

myInvitationsRouter.post("/:id/decline", route(async (req, res) => {
  const i = await db.one<InvitationRow>(`${SELECT_INVITATION} WHERE i.id = $1`, [String(req.params.id)]);
  if (!i || !(await canAccept(db, i, authed(req).userId)) || !(i.userId || i.email)) throw raceNotFound();
  // Declined (0.2) is its own status — not the organizer's revoke. Audited by the invitee.
  const seq = await tx(async (d) => {
    const n = await d.query(
      `UPDATE invitations SET "declinedAt" = now()
       WHERE id = $1 AND "declinedAt" IS NULL AND "revokedAt" IS NULL AND "useCount" < "maxUses" AND "expiresAt" > now()
       RETURNING "raceUuid"`, [i.id]);
    return n.length ? logServerEvent(d, i.raceUuid, authed(req).userId, "RaceAdmin", { op: "invitationDeclined", invitationId: i.id }) : null;
  }).catch((e: { code?: string }) => {
    if (e?.code === "not_member") return null; // race gone meanwhile: nothing to decline
    throw e;
  });
  if (seq) await announceSeq(i.raceUuid, seq);
  res.status(204).end();
}));
