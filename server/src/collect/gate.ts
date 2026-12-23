/**
 * VISION COLLECT private beta. All of these, on every request, or 404 as if the module did not exist:
 *   1. the module's own switch (VISION_COLLECT_ENABLED, default off; independent of VISION_ENABLED);
 *   2. the user is a platform administrator (granted from the command line only);
 *   3. the user has a VERIFIED GOOGLE identity with an email in VISION_COLLECT_USERS (default: the platform owner only).
 */
import { isPlatformAdmin } from "../admin/platformAdmin.js";
import { env } from "../config/env.js";
import type { Db } from "../db/pool.js";
import { ApiError } from "../lib/core.js";

export async function isCollector(d: Db, userId: string): Promise<boolean> {
  if (!env.VISION_COLLECT_ENABLED || !(await isPlatformAdmin(d, userId))) return false;
  return !!(await d.one(
    `SELECT 1 FROM user_identities WHERE "userId" = $1 AND provider = 'google' AND "emailVerified" AND email = ANY($2::text[])`,
    [userId, env.VISION_COLLECT_USERS],
  ));
}

export async function requireCollector(d: Db, userId: string): Promise<void> {
  if (!(await isCollector(d, userId))) throw new ApiError(404, "not_found", "Not found");
}
