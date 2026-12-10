/**
 * Studio permissions: an ACTIVE member of an ACTIVE organization with `canAdvertise` and/or
 * `canRiderContent` (both off by default, granted by hand in the database). Owners and admins
 * need them too. Anyone else gets 404, as for organizations (orgAccess.ts).
 */
import type { Request } from "express";
import { isUuid } from "../accounts/orgAccess.js";
import { authed } from "../auth/auth.js";
import type { Db } from "../db/pool.js";
import { ApiError } from "../lib/core.js";

export interface StudioMember {
  accountId: string;
  userId: string;
  name: string;
  canAdvertise: boolean;
  canRiderContent: boolean;
}

const MINE = `SELECT m."accountId", m."userId", a.name, m."canAdvertise", m."canRiderContent"
  FROM account_members m JOIN accounts a ON a.id = m."accountId"
  WHERE m."userId" = $1 AND m.status = 'active' AND a.status = 'active' AND a.type = 'organization'
    AND (m."canAdvertise" OR m."canRiderContent")`;

export const studioMemberships = (d: Db, userId: string) => d.query<StudioMember>(`${MINE} ORDER BY a.name`, [userId]);

export async function studioMember(d: Db, req: Request, need: "ads" | "riders" | "any" = "any"): Promise<StudioMember> {
  const org = req.params.org;
  const m = isUuid(org) ? await d.one<StudioMember>(`${MINE} AND m."accountId" = $2`, [authed(req).userId, org]) : null;
  if (!m) throw new ApiError(404, "not_found", "No such organization");
  requirePermission(m, need);
  return m;
}

export function requirePermission(m: StudioMember, need: "ads" | "riders" | "any"): void {
  if (need === "ads" && !m.canAdvertise) throw new ApiError(403, "forbidden", "You don't have advertising permission");
  if (need === "riders" && !m.canRiderContent) throw new ApiError(403, "forbidden", "You don't have rider content permission");
}
