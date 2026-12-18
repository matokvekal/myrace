/**
 * The TEAM table: six simple columns mapped onto the stored member roles. The roles stay the
 * authorization architecture (access.ts); this only translates a ticked box into them.
 *
 *   ADMIN (ALL) → admin        VIEWER → viewer          START → start + checkin
 *   FINISH      → counter      STANDINGS → results      APPROVE → approve
 *
 * ADMIN includes every operational column. VIEWER alone is read-only. Wave limits and older screen
 * overrides in `permissions` are never touched here. Pure TypeScript.
 */
import type { MemberPermissions } from "./access";
import type { MemberRole } from "./roles";

export const TEAM_COLUMNS = ["admin", "viewer", "start", "finish", "standings", "approve"] as const;
export type TeamColumn = (typeof TEAM_COLUMNS)[number];

/** "partial": the member has part of what the column gives (set before this table existed). */
export type CellState = "on" | "off" | "partial";

const ROLES_OF: Record<TeamColumn, readonly MemberRole[]> = {
  admin: ["admin"],
  viewer: ["viewer"],
  start: ["start", "checkin"],
  finish: ["counter"],
  standings: ["results"],
  approve: ["approve"],
};
const OPERATIONAL: readonly MemberRole[] = ["start", "checkin", "counter", "results", "approve"];

export interface TeamAccess {
  roles: MemberRole[];
  permissions: MemberPermissions;
}

export function cellState(member: TeamAccess, column: TeamColumn): CellState {
  const has = (r: MemberRole) => member.roles.includes(r);
  if (column === "admin") return has("admin") ? "on" : "off";
  const working = has("admin") || OPERATIONAL.some(has);
  if (column === "viewer") return !working && has("viewer") ? "on" : "off";
  if (has("admin")) return "on";
  const roles = ROLES_OF[column];
  const held = roles.filter(has).length;
  if (held === roles.length) return "on";
  if (held > 0) return "partial";
  // Judges from before 019 may still approve categories (see MemberPermissions.approveCategories).
  if (column === "approve" && member.permissions.approveCategories && (has("counter") || has("results"))) return "partial";
  return "off";
}

/** The member's roles and permissions after ticking or unticking one box. */
export function setColumn(member: TeamAccess, column: TeamColumn, on: boolean): TeamAccess {
  const { approveCategories, ...rest } = member.permissions;
  // The old approval right goes only when approval itself (or the whole role set) is decided here.
  const permissions: MemberPermissions =
    column === "admin" || column === "viewer" || column === "approve" || approveCategories === undefined
      ? rest
      : { ...rest, approveCategories };
  if (column === "admin") return { roles: on ? ["admin"] : ["viewer"], permissions };
  if (column === "viewer") return { roles: on ? ["viewer"] : [], permissions };
  const keep = member.roles.filter((r) => r !== "viewer" && !ROLES_OF[column].includes(r));
  const roles = on ? [...keep, ...ROLES_OF[column]] : keep;
  return { roles: roles.length ? roles : ["viewer"], permissions };
}
