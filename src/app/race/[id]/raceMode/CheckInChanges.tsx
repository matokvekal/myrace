import React, { useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { Printer, Share2, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { CheckInChange } from "@/stores/checkInChangesStore";
import type { RiderProps } from "@/types/types";
import { printDoc, shareDoc } from "@/utils/shareTable";
import { EVENT_LABEL, eventBlocks, isStatusKind, reportDoc, reportEvents, waveHeading, waveSummaries, type ReportSchedule } from "./organizerReport";
import styles from "./checkInChanges.module.css";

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

/** The organizer's report, wave by wave: times, counts and rider events by type; share or print it. */
const CheckInChanges: React.FC<Props> = ({ wave, raceName, changes, schedule, riders, onClose, startAllWaves = false }) => {
  const { t } = useTranslation();
  const [allWaves, setAllWaves] = useState(startAllWaves);
  const tr = (key: string, fallback: string) => t(key, fallback);
  const all = useMemo(
    () => ({ waves: waveSummaries(schedule, riders), events: reportEvents(schedule, riders, changes) }),
    [changes, schedule, riders],
  );
  const shown = allWaves ? all : {
    waves: all.waves.filter((w) => w.wave === wave),
    events: all.events.filter((e) => e.wave === wave),
  };
  const changeCount = shown.events.filter((e) => !isStatusKind(e.kind)).length;
  const doc = () => reportDoc(raceName, shown.waves, shown.events, tr);
  const title = t("organizer.title", "Organizer report");

  return createPortal(
    <div className={styles.overlay} onClick={onClose}>
      <div className={styles.modal} role="dialog" aria-label={`${title}, wave ${wave}`} data-testid="checkin-changes" onClick={(e) => e.stopPropagation()}>
        <header className={styles.head}>
          <span className={styles.headText}>
            <b>{title}</b>
            <span>
              {allWaves ? t("organizer.allWaves", "All waves") : `${t("riderList.wave", "Wave")} ${wave}`} · {t("organizer.changes", "Changes")} ({changeCount})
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
          {eventBlocks(shown.waves, shown.events).map(({ wave: n, summary, events }) => (
            <section key={n} className={styles.wave} data-testid="organizer-wave">
              <h3 className={styles.waveTitle}>{waveHeading(n, summary, tr)}</h3>
              {summary && (
                <p className={styles.summary} data-testid="organizer-start">
                  {([
                    [t("organizer.scheduled", "Scheduled"), summary.scheduled || "—"],
                    [t("organizer.actual", "Actual"), summary.actual || "—"],
                    ...(summary.finish ? [[t("organizer.finish", "Finish"), summary.finish], [t("organizer.duration", "Duration"), summary.duration || "—"]] : []),
                    [t("raceReport.registered", "Registered"), summary.registered],
                    [t("raceReport.starters", "Starters"), summary.starters],
                    [t("raceReport.finishers", "Finishers"), summary.finishers],
                  ] as [string, string | number][]).map(([label, value]) => (
                    <span key={label}>{label} <b>{value}</b></span>
                  ))}
                </p>
              )}
              {events.map(([kind, list]) => (
                <div key={kind}>
                  <h4 className={styles.section}>{t(`organizer.event.${kind}`, EVENT_LABEL[kind])} ({list.length})</h4>
                  {list.map((e, i) => (
                    <div key={`${e.bib}-${e.at}-${i}`} className={styles.line} data-testid={isStatusKind(kind) ? `organizer-${kind}` : "checkin-change"}>
                      <span dir="auto"><b>{e.bib}</b> | {e.name} | {e.category}</span>
                      {e.time && <small dir="auto">{[e.time, e.by].filter(Boolean).join(" · ")}</small>}
                    </div>
                  ))}
                </div>
              ))}
            </section>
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
