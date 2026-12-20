/** Platform administrators: identified by users.id. Granted from the command line only. */
import type { Request } from "express";
import { logAudit } from "../accounts/accounts.js";
import { authed } from "../auth/auth.js";
import type { Db } from "../db/pool.js";
import { ApiError } from "../lib/core.js";

export async function isPlatformAdmin(d: Db, userId: string): Promise<boolean> {
  return !!(await d.one(
    `SELECT 1 FROM platform_admins p JOIN users u ON u.id = p."userId"
     WHERE p."userId" = $1 AND p."revokedAt" IS NULL AND u."isActive"`,
    [userId],
  ));
}

/** Anyone else gets 404, as if the admin area did not exist. */
export async function requirePlatformAdmin(d: Db, req: Request): Promise<string> {
  const userId = authed(req).userId;
  if (!(await isPlatformAdmin(d, userId))) throw new ApiError(404, "not_found", "Not found");
  return userId;
}

/**
 * Grant platform admin to an EXISTING, active user whose primary email is verified.
 * Never creates users. Returns false when the email doesn't qualify.
 */
export async function grantPlatformAdmin(d: Db, email: string): Promise<boolean> {
  const u = await d.one<{ id: string }>(
    `SELECT u.id FROM users u
     WHERE u.email = lower($1) AND u."isActive"
       AND EXISTS (SELECT 1 FROM user_identities i WHERE i."userId" = u.id AND i.email = u.email AND i."emailVerified")`,
    [email.trim()],
  );
  if (!u) return false;
  await d.query(
    `INSERT INTO platform_admins ("userId", "grantedBy") VALUES ($1, $1)
     ON CONFLICT ("userId") DO UPDATE SET "revokedAt" = NULL`,
    [u.id],
  );
  await logAudit(d, { actorUserId: u.id, action: "platformAdminGranted", entityType: "user", entityId: u.id, data: { via: "cli" } });
  return true;
}
