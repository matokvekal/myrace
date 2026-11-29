/**
 * 0.3.5 — official podium approval per category. Pure (server + app).
 *
 * An approval is tied to the category's results EXACTLY as they were when the judge typed
 * APPROVED: the server stores a hash of `categoryResultFingerprint` and treats the approval
 * as invalid the moment the fingerprint changes (a lap, an Undo, a correction, a status, a
 * name or bib fix, a rider added/removed, the category's laps…) — whatever path changed it.
 */
import { categoryKey } from "./engine";
import type { CategoryUuid, RaceState } from "./state";

export const APPROVAL_CONFIRM_WORD = "APPROVED";

export type ApprovalStatus = "approved" | "invalidated";

/** What members and guests receive about a category's approval. Guests get no judge identity. */
export interface CategoryApprovalView {
  categoryUuid: CategoryUuid;
  status: ApprovalStatus;
  approvedAt: string;
  approvedByName?: string | null;
  invalidatedAt?: string | null;
  invalidatedReason?: string | null;
}

/** Canonical text of everything that makes up a category's published result. null = no such category. */
export function categoryResultFingerprint(state: RaceState, categoryUuid: CategoryUuid): string | null {
  const c = state.categories[categoryUuid];
  if (!c) return null;
  const key = categoryKey(c.name, c.subCategory);
  const riders = Object.values(state.riders)
    .filter((r) => categoryKey(r.category, r.subCategory) === key)
    .sort((a, b) => (a.uuid < b.uuid ? -1 : a.uuid > b.uuid ? 1 : 0))
    .map((r) => [
      r.uuid, r.bibNumber ?? null, r.firstName ?? "", r.middleName ?? "", r.lastName ?? "", r.team ?? "",
      r.status, r.raceStatus, r.lapsCounter ?? 0, r.elapsedTimeFromStart ?? null, r.position_category ?? null,
      (r.lapsDetails ?? []).map((l) => [l.lap, l.endTime ?? null]),
      // UCI removal: part of the result ONLY when present, so every approval made before the feature still verifies.
      ...(r.removedRule ? [[r.removedRule, r.removedLaps ?? null, r.removedAt ?? null, r.removedPolicy ?? null]] : []),
    ]);
  return JSON.stringify({ c: [c.uuid, c.name, c.subCategory ?? null, c.laps ?? null, c.ignored ?? false], riders });
}

/** Approve only a finished category that really ran (not one closed as "not started"). */
export function approvalBlocker(state: RaceState, categoryUuid: CategoryUuid): string | null {
  const c = state.categories[categoryUuid];
  if (!c || c.ignored) return "Category not found";
  if (c.status !== "finished" || c.startedAt == null) return "Only a finished category can be approved";
  return null;
}

/**
 * Race-wide APPROVE RESULTS (1.2.1). After Finish Race the results are PROVISIONAL until the
 * owner or an admin approves them; then OFFICIAL. Any later change of any category's result
 * (an amendment) withdraws the approval — same hash rule as the per-category approval, over
 * every category. Stored as the race's own row in `category_approvals` (categoryUuid = race
 * uuid), so it shares that table's audit and invalidation path; no migration.
 */
export type ResultsStatus = "provisional" | "official";

export interface ResultsApprovalView {
  status: ApprovalStatus;
  approvedAt: string;
  /** Members only (guests never get judge identity). */
  approvedByName?: string | null;
  invalidatedAt?: string | null;
}

/** Canonical text of every category's result (ignored categories left out). */
export function raceResultFingerprint(state: RaceState): string {
  const cats = Object.values(state.categories)
    .filter((c) => !c.ignored)
    .map((c) => c.uuid)
    .sort();
  return JSON.stringify(cats.map((u) => categoryResultFingerprint(state, u)));
}

/** The race's results are OFFICIAL only with a valid (unchanged) approval. */
export const resultsStatusOf = (a: ResultsApprovalView | null | undefined): ResultsStatus => (a?.status === "approved" ? "official" : "provisional");
