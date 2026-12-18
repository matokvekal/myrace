/**
 * The one definition of "remove" and "reinstate", shared by the rules engine (server) and the app
 * (local races, optimistic shared races), so the two can never disagree.
 */
import { CURRENT_CLASSIFICATION_POLICY } from "./policy";
import { categoryPolicyVersion } from "./rankWithRemovals";
import type { RemovalFields, RemovalRule } from "./types";

/** The fields of a rider who is not removed (also what a reinstatement writes). */
export const NOT_REMOVED: Required<RemovalFields> = { removedRule: null, removedAt: null, removedLaps: null, removedSeq: null, removedPolicy: null };

/**
 * The fields to set when a rider is removed. `categoryRemoved` = the category's riders already removed
 * (their earliest removal decides the policy version, so a category never changes policy midway).
 * `removedSeq` is filled by the server with the event sequence; locally it is a monotonic counter.
 */
export function removalPatch(
  rule: RemovalRule,
  at: { atMs: number; lapsCounter: number; seq?: number | null },
  categoryRemoved: readonly (RemovalFields & { lapsCounter: number })[] = [],
): Required<RemovalFields> {
  return {
    removedRule: rule,
    removedAt: at.atMs,
    removedLaps: at.lapsCounter,
    removedSeq: at.seq ?? null,
    removedPolicy: categoryRemoved.length ? categoryPolicyVersion(categoryRemoved) : CURRENT_CLASSIFICATION_POLICY,
  };
}
