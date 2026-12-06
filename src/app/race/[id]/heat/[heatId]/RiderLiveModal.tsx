import React, { useState } from "react";
import styles from "./riderLiveModal.module.css";
import { RiderProps } from "@/types/types";
import { riderTotalTime } from "@/utils/timeUtils";

interface Props {
  rider: RiderProps;
  catColor: string;
  /** "+M:SS" / "+NL" behind the category leader, or "—" for the leader themself. */
  gapToLeader?: string;
  onClose: () => void;
  onRevertLap: (rider: RiderProps) => void;
  onStatusChange: (rider: RiderProps, status: RiderProps["status"]) => void;
  /** UCI rules enabled for the rider's category: each shows its removal button. Absent / both off = no UCI buttons. */
  uciRules?: { rule80: boolean; ruleLapped: boolean };
  /** The rule the detection suggests (highlights that button); the commissaire still decides. */
  uciAlert?: "pct80" | "lapped" | null;
  /** Remove under a rule, or reinstate (null). */
  onUciRemove?: (rider: RiderProps, rule: "pct80" | "lapped" | null) => void;
  onSaveComment: (rider: RiderProps, comment: string) => void;
  /** Manually finish just this rider (no lap added, no category-wide effect). */
  onFinishRace?: (rider: RiderProps) => void;
  /** The rider's wave has started: DNS no longer applies. */
  waveStarted?: boolean;
  /** The rider's race is over: lap history and timing are shown at once. */
  raceOver?: boolean;
}

const RiderLiveModal: React.FC<Props> = ({
  rider,
  catColor,
  gapToLeader,
  onClose,
  onRevertLap,
  onStatusChange,
  uciRules,
  uciAlert = null,
  onUciRemove,
  onSaveComment,
  onFinishRace,
  waveStarted = false,
  raceOver = false,
}) => {
  const [comment, setComment] = useState(rider.comment ?? "");
  const [commentSaved, setCommentSaved] = useState(false);
  const [more, setMore] = useState(false);
  const showDetails = raceOver || more;

  const isOut = ["DNF", "DSQ", "DNS"].includes(rider.status);
  const hasLaps = (rider.lapsDetails ?? []).length > 0;
  const hasSpeed = (rider.lapsDetails ?? []).some((l) => l.speed_kph != null);

  const handleSaveComment = () => {
    onSaveComment(rider, comment);
    setCommentSaved(true);
    setTimeout(() => setCommentSaved(false), 1500);
  };

  const actionBlock = (
        <div className={raceOver ? styles.actions : `${styles.actions} ${styles.actionsTop}`}>
          {/* Order (left → right): DSQ · DNF, DNF (the most used) on the right; DNS only before the wave starts.
              Their own line, so a narrow phone never wraps one under another. */}
          <div className={styles.statusRow} data-testid="live-status-row">
          {rider.status !== "DSQ" && (
            <button data-lv="action" className={`${styles.actionBtn} ${styles.dsq}`} onClick={() => { onStatusChange(rider, "DSQ"); onClose(); }}>
              DSQ
            </button>
          )}
          {rider.status !== "DNS" && !waveStarted && (
            <button data-lv="action" className={`${styles.actionBtn} ${styles.dns}`} onClick={() => { onStatusChange(rider, "DNS"); onClose(); }}>
              DNS
            </button>
          )}
          {rider.status !== "DNF" && (
            <button data-lv="action" className={`${styles.actionBtn} ${styles.dnf}`} onClick={() => { onStatusChange(rider, "DNF"); onClose(); }}>
              DNF
            </button>
          )}
          </div>
          {onUciRemove && !isOut && (rider.removedRule || (rider.raceStatus === "running" && (uciRules?.rule80 || uciRules?.ruleLapped))) && (
            <div className={styles.statusRow} data-testid="live-uci-row">
              {rider.removedRule ? (
                <button type="button" data-lv="action" className={`${styles.actionBtn} ${styles.clear}`} data-testid="uci-reinstate" onClick={() => onUciRemove(rider, null)}>
                  ↩ Reinstate ({rider.removedRule === "pct80" ? "80%" : "LAPPED"})
                </button>
              ) : (
                <>
                  {uciRules?.rule80 && (
                    <button type="button" data-lv="action" className={`${styles.actionBtn} ${styles.uci}`} data-testid="uci-remove-80" data-suggested={uciAlert === "pct80" ? "true" : undefined} title="Remove under the UCI 80% rule" onClick={() => onUciRemove(rider, "pct80")}>
                      80%
                    </button>
                  )}
                  {uciRules?.ruleLapped && (
                    <button type="button" data-lv="action" className={`${styles.actionBtn} ${styles.uci}`} data-testid="uci-remove-lapped" data-suggested={uciAlert === "lapped" ? "true" : undefined} title="Remove a lapped rider" onClick={() => onUciRemove(rider, "lapped")}>
                      LAPPED
                    </button>
                  )}
                </>
              )}
            </div>
          )}
          {isOut && (
            <button data-lv="action" className={`${styles.actionBtn} ${styles.clear}`} onClick={() => { onStatusChange(rider, "standing"); onClose(); }}>
              ✓ Clear
            </button>
          )}
          {(rider.lapsCounter ?? 0) > 0 && (
            <button data-lv="action" className={styles.revertBtn} onClick={() => { onRevertLap(rider); onClose(); }}>
              ↩ Revert Last Lap
            </button>
          )}
          {onFinishRace && !isOut && rider.raceStatus === "running" && (
            <button data-lv="action" className={`${styles.actionBtn} ${styles.clear}`} onClick={() => { onFinishRace(rider); onClose(); }}>
              🏁 Finish Race
            </button>
          )}
        </div>
  );

  return (
    <div className={styles.overlay} onClick={onClose}>
      <div data-lv="sheet" className={styles.modal} data-testid="rider-modal" data-over={raceOver ? "true" : undefined} onClick={(e) => e.stopPropagation()}>

        {/* ── Header ── */}
        <div data-lv="head" className={styles.header} style={{ borderTopColor: catColor }}>
          <div className={styles.headerLeft}>
            <span data-lv="title" className={styles.bib}>{rider.bibNumber}</span>
            <div className={styles.identity}>
              <span data-lv="title" className={styles.name}>
                {rider.lastName} {rider.firstName}
              </span>
              <span data-lv="muted" className={styles.catTag}>
                <span className={styles.catDot} style={{ background: catColor }} />
                {rider.category}
                {rider.subCategory && <span className={styles.sub}> · {rider.subCategory}</span>}
              </span>
              {isOut && <span className={styles.outTag} data-testid="rider-modal-status">{rider.status}</span>}
              {rider.team && (
                <span data-lv="muted" className={styles.club} dir="auto">🏳️ {rider.team}</span>
              )}
            </div>
          </div>
          <button data-lv="btn" className={styles.closeBtn} onClick={onClose}>✕</button>
        </div>

        {/* During the race: judging actions first, everything else under MORE.
            Once it is over: history and timing first, corrections after. */}
        {raceOver ? null : actionBlock}
        {!raceOver && (
          <button
            type="button"
            data-lv="btn"
            className={styles.moreBtn}
            aria-expanded={more}
            data-testid="rider-modal-more"
            onClick={() => setMore((m) => !m)}
          >
            {more ? "LESS ▲" : "MORE ▼"}
          </button>
        )}
        {showDetails && (
          <>
        {/* ── Race stats ── */}
        <div className={styles.statsRow}>
          <div data-lv="band" className={styles.stat}>
            <span data-lv="muted" className={styles.statLabel}>Laps</span>
            <span data-lv="title" className={styles.statVal}>{rider.lapsCounter ?? 0} / {rider.totalLaps ?? "?"}</span>
          </div>
          <div data-lv="band" className={styles.stat}>
            <span data-lv="muted" className={styles.statLabel}>Position</span>
            <span data-lv="title" className={styles.statVal}>P{rider.position_category ?? "—"}</span>
          </div>
          {gapToLeader && (
            <div data-lv="band" className={styles.stat}>
              <span data-lv="muted" className={styles.statLabel}>Gap</span>
              <span data-lv="title" className={styles.statVal}>{gapToLeader}</span>
            </div>
          )}
          <div data-lv="band" className={styles.stat}>
            <span data-lv="muted" className={styles.statLabel}>Last lap</span>
            <span data-lv="title" className={styles.statVal}>{rider.elapsedLastLap || "—"}</span>
          </div>
          <div data-lv="band" className={styles.stat}>
            <span data-lv="muted" className={styles.statLabel}>Total</span>
            <span data-lv="title" className={styles.statVal}>{riderTotalTime(rider)}</span>
          </div>
          {isOut && (
            <div data-lv="band" className={`${styles.stat} ${styles.statOut}`}>
              <span data-lv="muted" className={styles.statLabel}>Status</span>
              <span data-lv="title" className={styles.statVal}>{rider.status}</span>
            </div>
          )}
        </div>

        {/* ── Lap history ── */}
        {hasLaps && (
          <div className={styles.section}>
            <div data-lv="muted" className={styles.sectionTitle}>Lap History</div>
            <div className={styles.lapTable}>
              <div data-lv="band" className={styles.lapHead}>
                <span>#</span>
                <span>Time</span>
                <span>Pos</span>
                {hasSpeed && <span>km/h</span>}
              </div>
              {(rider.lapsDetails ?? []).map((l) => (
                <div key={l.lap} data-lv="row" className={styles.lapRow}>
                  <span className={styles.lapNum}>{l.lap}</span>
                  <span data-lv="ink" className={styles.lapTime}>{l.lapTime}</span>
                  <span className={styles.lapPos}>{l.position != null ? `P${l.position}` : "—"}</span>
                  {hasSpeed && (
                    <span className={styles.lapSpeed}>
                      {l.speed_kph != null ? l.speed_kph.toFixed(1) : "—"}
                    </span>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        {/* ── Comment ── */}
        <div className={styles.section}>
          <div data-lv="muted" className={styles.sectionTitle}>Note / Comment</div>
          <textarea
            data-lv="input" className={styles.commentBox}
            value={comment}
            onChange={(e) => { setComment(e.target.value); setCommentSaved(false); }}
            placeholder="Add a note about this rider…"
            rows={2}
          />
          <button
            data-lv="primary" className={`${styles.saveComment} ${commentSaved ? styles.saved : ""}`}
            onClick={handleSaveComment}
          >
            {commentSaved ? "✓ Saved" : "Save Note"}
          </button>
        </div>

          </>
        )}
        {raceOver ? actionBlock : null}
      </div>
    </div>
  );
};

export default RiderLiveModal;
