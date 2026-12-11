import React, { useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { Printer, Share2, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { CheckInChange, CheckInChangeKind } from "@/stores/checkInChangesStore";
import type { RiderProps } from "@/types/types";
import { printDoc, shareDoc } from "@/utils/shareTable";
import { clockOf, dnsRows, reportDoc, startRows, withWaves, type ReportSchedule } from "./organizerReport";
import styles from "./checkInChanges.module.css";

const KIND_LABEL: Record<CheckInChangeKind, string> = {
  status: "Status", bib: "Bib", added: "Added", name: "Name", removed: "Removed", category: "Category", details: "Details",
};

interface Props {
  /** The wave whose card opened the report. */
  wave: number;
  raceName: string;
  changes: CheckInChange[];
  schedule: ReportSchedule;
  riders: RiderProps[];
  onClose: () => void;
  /** Opened from the Schedule menu rather than a wave card. */
  startAllWaves?: boolean;
}

/** The organizer's report: start times, DNS and what changed on the start list; share or print it. */
const CheckInChanges: React.FC<Props> = ({ wave, raceName, changes, schedule, riders, onClose, startAllWaves = false }) => {
  const { t } = useTranslation();
  const [allWaves, setAllWaves] = useState(startAllWaves);
  const kindLabel = (k: CheckInChangeKind) => t(`organizer.kind.${k}`, KIND_LABEL[k]);
  const all = useMemo(
    () => ({ starts: startRows(schedule, riders), dns: dnsRows(schedule, riders), changes: withWaves(changes, schedule) }),
    [changes, schedule, riders],
  );
  const shown = allWaves ? all : {
    starts: all.starts.filter((s) => s.wave === wave),
    dns: all.dns.filter((d) => d.wave === wave),
    changes: all.changes.filter((c) => c.wave === wave),
  };
  const doc = () => reportDoc(raceName, shown, kindLabel, (key, fallback) => t(key, fallback));
  const title = t("organizer.title", "Organizer report");

  return createPortal(
    <div className={styles.overlay} onClick={onClose}>
      <div className={styles.modal} role="dialog" aria-label={`${title}, wave ${wave}`} data-testid="checkin-changes" onClick={(e) => e.stopPropagation()}>
        <header className={styles.head}>
          <span className={styles.headText}>
            <b>{title}</b>
            <span>
              {allWaves ? t("organizer.allWaves", "All waves") : `${t("riderList.wave", "Wave")} ${wave}`} · {shown.changes.length} change{shown.changes.length === 1 ? "" : "s"}
            </span>
          </span>
          <button type="button" className={styles.scope} aria-pressed={allWaves} onClick={() => setAllWaves((v) => !v)} data-testid="organizer-all-waves">
            {t("organizer.allWaves", "All waves")}
          </button>
          <button type="button" className={styles.close} onClick={onClose} aria-label="Close">
            <X size={18} />
          </button>
        </header>
        <div className={styles.list}>
          <h3 className={styles.section}>{t("organizer.starts", "Start times")}</h3>
          {shown.starts.map((s) => (
            <div key={`${s.wave}-${s.category}`} className={styles.startRow} data-testid="organizer-start">
              <span className={styles.who} dir="auto">{allWaves ? `${s.wave} · ` : ""}{s.category}</span>
              <span className={styles.text}>{t("organizer.scheduled", "Scheduled")} {s.scheduled || "—"}</span>
              <span className={styles.text}>{t("organizer.actual", "Actual")} {s.actual || "—"}</span>
            </div>
          ))}

          <h3 className={styles.section}>{t("organizer.dns", "Did not start")} ({shown.dns.length})</h3>
          {shown.dns.map((d) => (
            <div key={d.riderId} className={styles.row} data-testid="organizer-dns">
              <span className={`${styles.kind} ${styles.kind_status}`}>DNS</span>
              <span className={styles.main}>
                <span className={styles.who} dir="auto">{d.bib} · {d.name}</span>
                <span className={styles.text} dir="auto">{d.category}</span>
              </span>
            </div>
          ))}

          <h3 className={styles.section}>{t("organizer.changes", "Changes")} ({shown.changes.length})</h3>
          {shown.changes.map((c, i) => (
            <div key={`${c.timestamp}-${i}`} className={styles.row} data-testid="checkin-change">
              <span className={`${styles.kind} ${styles[`kind_${c.kind}`] ?? styles.kind_bib}`}>{kindLabel(c.kind)}</span>
              <span className={styles.main}>
                <span className={styles.who} dir="auto">{c.bib} · {c.riderName}</span>
                <span className={styles.text} dir="auto">{c.text}</span>
              </span>
              <span className={styles.when}>
                {clockOf(c.timestamp)}
                {c.by !== "UNKNOWN" && <span dir="auto">{c.by}</span>}
              </span>
            </div>
          ))}
        </div>
        <footer className={styles.foot}>
          <button type="button" className={styles.action} onClick={() => void shareDoc(doc())} data-testid="organizer-share">
            <Share2 size={16} aria-hidden="true" /> {t("riderList.share", "Share")}
          </button>
          <button type="button" className={styles.action} onClick={() => printDoc(doc())} data-testid="organizer-print">
            <Printer size={16} aria-hidden="true" /> {t("riderList.print", "Print / PDF")}
          </button>
        </footer>
      </div>
    </div>,
    document.body
  );
};

export default CheckInChanges;
