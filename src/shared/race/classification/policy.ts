/**
 * Classification policy for riders REMOVED under the UCI 80% / LAPPED rules.
 *
 * This is Commissaire's product policy, NOT a claim of an official UCI interpretation (the UCI text
 * lists pulled riders "in the order in which they are pulled out"; see docs/uci/IMPLEMENTATION-PLAN.md).
 * It is the ONLY place that encodes the order of removed riders. The existing ranking is not touched:
 * it ranks everybody as before, and this module only re-orders the removed riders of a category.
 *
 * Policies are VERSIONED and FROZEN: a change is a NEW entry (v2...) next to v1; v1 is never edited.
 * A removal carries the version it was recorded under (`removedPolicy`) and a category keeps the version
 * of its earliest removal, so results already approved or signed never change order when the default moves.
 */
import type { RemovalRule } from "./types";

/** The fields of a rider the policy looks at (server rider, client rider and public rider all fit). */
export interface RemovalRankable {
  uuid?: string | null;
  id?: number | null;
  /** Laps completed (derived; for a removed rider = laps up to the removal). */
  lapsCounter: number;
  removedRule?: RemovalRule | null;
  removedAt?: number | null;
  removedSeq?: number | null;
  removedPolicy?: string | null;
}

export interface RemovalPolicy {
  version: string;
  /** Orders two REMOVED riders of one category: negative = a ranks above b. Must be a total order. */
  compareRemoved(a: RemovalRankable, b: RemovalRankable): number;
}

export const CLASSIFICATION_POLICY_V1 = "commissaire-removal-v1";
/** The policy a NEW removal is recorded under (unless its category already has one). */
export const CURRENT_CLASSIFICATION_POLICY = CLASSIFICATION_POLICY_V1;

const tieKey = (r: RemovalRankable): string => String(r.uuid ?? r.id ?? "");

/**
 * v1 (approved 2026-11-29):
 *   1. completed laps, descending;
 *   2. equal laps: the rider removed LATER ranks higher (`removedAt`, descending);
 *   3. equal time: the later event ranks higher (`removedSeq`, descending), deterministic;
 *   4. last resort (identical in everything): rider id, so the order is always total.
 * Normal finishers are not handled here: they always rank before every removed rider.
 */
const v1: RemovalPolicy = {
  version: CLASSIFICATION_POLICY_V1,
  compareRemoved: (a, b) =>
    b.lapsCounter - a.lapsCounter ||
    (b.removedAt ?? 0) - (a.removedAt ?? 0) ||
    (b.removedSeq ?? 0) - (a.removedSeq ?? 0) ||
    tieKey(a).localeCompare(tieKey(b)),
};

export const CLASSIFICATION_POLICIES: Readonly<Record<string, RemovalPolicy>> = { [v1.version]: v1 };

/**
 * The policy for a recorded version. A version this build does not know (written by a newer app) is
 * ranked with the newest policy it does know, rather than failing: the order is still deterministic.
 */
export const policyFor = (version: string | null | undefined): RemovalPolicy =>
  CLASSIFICATION_POLICIES[version ?? CURRENT_CLASSIFICATION_POLICY] ?? CLASSIFICATION_POLICIES[CURRENT_CLASSIFICATION_POLICY];
