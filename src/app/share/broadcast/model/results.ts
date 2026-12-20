/**
 * TV RESULTS rules, shared by every Race TV layout (same as the RESULTS tab): before Finish Race only APPROVED
 * categories are published; a podium only for an approved category; only finishers listed; order and positions from
 * results/officialOrder.ts, never recalculated.
 */
import type { SharedCategory } from "../../../../shared/race/state";
import type { CategoryApprovalView } from "../../../../shared/race/approval";
import { categoryKey, isOutRider } from "../../waves/activeWaves";
import { filterResultCategories, filterResultRiders } from "../../results/resultFilterRules";
import { rankRiders } from "../../results/officialOrder";
import type { PublicRider } from "../../usePublicRaceFeed";

const TV_FILTER = { onlyFinishers: true, byWave: false, wave: null };

export type ResultKind = "official" | "approved" | "provisional";

export const isApproved = (approvals: Map<string, CategoryApprovalView>, categoryUuid: string) => approvals.get(categoryUuid)?.status === "approved";

export const resultKind = (approvals: Map<string, CategoryApprovalView>, categoryUuid: string, official: boolean): ResultKind =>
  official ? "official" : isApproved(approvals, categoryUuid) ? "approved" : "provisional";

export function publishedResultCategories(
  categories: SharedCategory[],
  ridersByCat: Map<string, PublicRider[]>,
  approvals: Map<string, CategoryApprovalView>,
  raceFinished: boolean,
): SharedCategory[] {
  const withRiders = categories.filter(
    (c) => (raceFinished || isApproved(approvals, c.uuid)) && (ridersByCat.get(categoryKey(c.name, c.subCategory)) ?? []).length > 0,
  );
  return filterResultCategories(withRiders, ridersByCat, TV_FILTER);
}

export function categoryResult(category: SharedCategory, ridersByCat: Map<string, PublicRider[]>, approvals: Map<string, CategoryApprovalView>) {
  const all = rankRiders(ridersByCat.get(categoryKey(category.name, category.subCategory)) ?? []);
  // Same podium rule as RESULTS: approved category, classified riders, top 3.
  const podium = isApproved(approvals, category.uuid) ? all.filter((r) => !isOutRider(r) && r.position_category).slice(0, 3) : null;
  return { podium, ranked: filterResultRiders(all, TV_FILTER) };
}
