/**
 * 1.2.1 — the ONE race-wide RESULTS status indicator, shown after Finish Race:
 * PROVISIONAL (awaiting approval) until the owner/admin approves, then OFFICIAL (approved at …).
 * Used by the public RESULTS tab and the app's Results screen. Derived from the server's
 * approval (valid only), never stored on the device.
 */
import React from "react";
import { BadgeCheck, Hourglass } from "lucide-react";
import type { ResultsApprovalView } from "../../../shared/race/approval";
import { finishedResultsTag, RESULTS_TAG_TEXT } from "./resultsTag";
import styles from "./results.module.css";

const hhmm = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

export function ResultsStatusBadge({ approval, raceFinished = true, testId = "results-status" }: { approval: ResultsApprovalView | null | undefined; raceFinished?: boolean; testId?: string }) {
  const tag = raceFinished ? finishedResultsTag(approval) : "live";
  const official = tag === "official";
  return (
    <p className={styles.status} data-status={official ? "official" : "provisional"} data-tag={tag} role="status" data-testid={testId}>
      {official ? <BadgeCheck size={15} aria-hidden="true" /> : <Hourglass size={14} aria-hidden="true" />}
      <b>{RESULTS_TAG_TEXT[tag]}</b>
      <span dir="auto">
        {official
          ? `Approved ${hhmm(approval!.approvedAt)}${approval!.approvedByName ? ` · ${approval!.approvedByName}` : ""}`
          : tag === "provisional"
            ? "Changed after approval · awaiting re-approval"
            : tag === "live"
              ? "Results may change until the race is approved"
              : "Results are not final yet"}
      </span>
    </p>
  );
}
