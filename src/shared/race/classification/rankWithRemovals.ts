/**
 * The isolated ranking extension for removed riders. Called from the existing rankings with ONE guarded
 * call per category; when nobody in the list is removed it returns the very same array untouched, so a
 * category without removals ranks exactly as before (proved by the 1,000-scenario differential test).
 */
import { CURRENT_CLASSIFICATION_POLICY, policyFor, type RemovalRankable } from "./policy";
import type { RemovalFields } from "./types";

export const isRemoved = (r: Pick<RemovalFields, "removedRule"> | null | undefined): boolean => !!r?.removedRule;

/**
 * The policy version of a category: the one recorded on its EARLIEST removal (lowest event sequence,
 * then earliest time). A category keeps it, so later policies never reorder results already approved.
 */
export function categoryPolicyVersion(removed: readonly RemovalRankable[]): string {
  let first: RemovalRankable | null = null;
  const rank = (r: RemovalRankable): [number, number] => [r.removedSeq ?? Infinity, r.removedAt ?? Infinity];
  for (const r of removed) {
    if (!first) {
      first = r;
      continue;
    }
    const [s1, t1] = rank(r);
    const [s0, t0] = rank(first);
    if (s1 < s0 || (s1 === s0 && t1 < t0)) first = r;
  }
  return first?.removedPolicy ?? CURRENT_CLASSIFICATION_POLICY;
}

/**
 * Re-orders ONE category's riders, which must already be sorted by the existing comparator:
 * normal riders keep that order and come first; removed riders follow in the policy's order.
 */
export function orderWithRemovals<T extends RemovalRankable>(sorted: T[]): T[] {
  if (!sorted.some(isRemoved)) return sorted;
  const normal = sorted.filter((r) => !isRemoved(r));
  const removed = sorted.filter(isRemoved);
  const policy = policyFor(categoryPolicyVersion(removed));
  return [...normal, ...removed.slice().sort(policy.compareRemoved)];
}
