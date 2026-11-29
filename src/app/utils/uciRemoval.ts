import type { CategoryProps, RiderProps } from "@/types/types";
import { NOT_REMOVED, removalPatch } from "../../shared/race/classification/removal";
import type { RemovalRule } from "../../shared/race/classification/types";

/**
 * The commissaire's UCI 80% / LAPPED decision on the app side (Live double-tap menu): what the rider
 * becomes when removed or reinstated. Pure. The server's rules engine applies the same definition
 * (shared `removalPatch` / `NOT_REMOVED`), so a shared race converges on exactly this.
 */
export type RemovalDecision =
  | { ok: true; rider: RiderProps }
  | { ok: false; reason: "rule_off" | "not_racing" | "not_removed" };

export function decideRemoval(args: {
  rider: RiderProps;
  category: Pick<CategoryProps, "rule80" | "ruleLapped"> | undefined;
  /** `null` = reinstate. */
  rule: RemovalRule | null;
  /** The other removed riders of the same category (their earliest removal fixes the policy version). */
  removedInCategory: readonly RiderProps[];
  /** Highest local removal sequence in the race; ignored when `shared` (the server stamps the event sequence). */
  maxLocalSeq: number;
  shared: boolean;
  nowMs: number;
}): RemovalDecision {
  const { rider, category, rule } = args;

  if (rule === null) {
    if (!rider.removedRule) return { ok: false, reason: "not_removed" };
    const complete = rider.totalLaps > 0 && rider.lapsCounter >= rider.totalLaps;
    return { ok: true, rider: { ...rider, ...NOT_REMOVED, raceStatus: complete ? "finished" : "running" } };
  }

  if (!category || (rule === "pct80" ? !category.rule80 : !category.ruleLapped)) return { ok: false, reason: "rule_off" };
  if (["DNF", "DSQ", "DNS"].includes(rider.status) || (!rider.removedRule && rider.raceStatus !== "running")) return { ok: false, reason: "not_racing" };

  // Correcting the rule of an existing removal keeps its time and its place in the order.
  if (rider.removedRule) return { ok: true, rider: { ...rider, removedRule: rule } };

  const seq = args.shared ? null : args.maxLocalSeq + 1;
  return {
    ok: true,
    rider: { ...rider, ...removalPatch(rule, { atMs: args.nowMs, lapsCounter: rider.lapsCounter, seq }, args.removedInCategory), raceStatus: "finished" },
  };
}
