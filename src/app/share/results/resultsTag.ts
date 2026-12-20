import type { ResultsApprovalView } from "../../../shared/race/approval";

/** The four public results states, derived from the existing approval only. */
export type ResultsTag = "live" | "awaiting" | "official" | "provisional";

export const RESULTS_TAG_TEXT: Record<ResultsTag, string> = {
  live: "LIVE — Unofficial",
  awaiting: "Awaiting Approval",
  official: "Official Results",
  provisional: "Provisional Results",
};

/** After Finish Race: approved = official; approval invalidated by a change = provisional; else awaiting. */
export function finishedResultsTag(approval: ResultsApprovalView | null | undefined): ResultsTag {
  if (approval?.status === "approved") return "official";
  return approval?.status === "invalidated" ? "provisional" : "awaiting";
}
