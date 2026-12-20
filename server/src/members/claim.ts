/** Matching a pending assignment to an account. Pure: no database, no imports from the server. */
import type { MemberPermissions } from "../../../src/shared/race/access.js";
import type { MemberRole } from "../../../src/shared/race/roles.js";

/** A pending assignment: an invitation addressed to someone (not an open link). */
export interface AssignmentRow {
  id: string;
  email: string | null;
  userId: string | null;
  roles: MemberRole[];
  permissions: MemberPermissions;
  createdBy: string;
  createdAt: Date;
}

/**
 * The assignment this account may claim: addressed to its user id, or to an email the account has
 * VERIFIED. An assignment with a user id is claimed by that user only. An unverified email never
 * matches. The newest wins.
 */
export function claimableBy(rows: AssignmentRow[], userId: string, verified: string[]): AssignmentRow | null {
  return (
    rows
      .filter((r) => (r.userId ? r.userId === userId : !!r.email && verified.includes(r.email)))
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())[0] ?? null
  );
}
