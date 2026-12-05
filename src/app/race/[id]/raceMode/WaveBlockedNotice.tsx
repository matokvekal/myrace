import React, { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Timer } from "lucide-react";
import { useTranslation } from "react-i18next";
import { useAppearance } from "@/stores/appearanceStore";
import tokens from "../../../main/modern/tokens.module.css";
import styles from "./waveBlockedNotice.module.css";

/**
 * Starting a wave while an earlier one is still on course: say which wave is
 * running and what to do — never a silent no-op. Friendly, not an error.
 * The rule itself is unchanged (StartManager + server engine "one wave at a time").
 */
interface Props {
  activeWave: number;
  wave: number;
  onBack: () => void;
  onGoToActive: () => void;
  /** Offered only where a start can follow: starts `wave` alongside the running one, after an explicit confirmation. */
  onStartAnyway?: () => void;
}

export default function WaveBlockedNotice({ activeWave, wave, onBack, onGoToActive, onStartAnyway }: Props) {
  const [confirming, setConfirming] = useState(false);
  // Modern: the app's metallic tokens and language. Classic keeps its look and English words.
  const modern = useAppearance((s) => s.appearance) === "modern";
  const { t } = useTranslation();
  const say = (key: string, english: string, values: Record<string, unknown> = {}) => {
    const plain = english.replace(/\{\{(\w+)\}\}/g, (_, name: string) => String(values[name] ?? ""));
    return modern ? t(key, { defaultValue: plain, ...values }) : plain;
  };
  const v = { wave, active: activeWave };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onBack(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onBack]);

  return createPortal(
    <div className={styles.overlay} onClick={onBack}>
      <div
        className={modern ? `${styles.card} ${tokens.theme} ${tokens.keepAppZoom} ${styles.modern}` : styles.card}
        role="dialog"
        aria-modal="true"
        aria-labelledby="wave-blocked-title"
        data-testid="wave-blocked-notice"
        onClick={(e) => e.stopPropagation()}
      >
        <div className={styles.badge} aria-hidden="true"><Timer size={22} /></div>
        {confirming ? (
          <>
            <h3 id="wave-blocked-title" className={styles.title}>{say("start.blocked.confirmTitle", "Start Wave {{wave}} now?", v)}</h3>
            <p className={styles.text} data-testid="wave-overlap-text">
              {say("start.blocked.confirmText", "Wave {{active}} still has riders on course. Wave {{wave}} will start alongside it. Riders of Wave {{active}} are not closed: record their crossings on the Wave {{active}} Live screen and finish that wave when it is done.", v)}
            </p>
            <div className={styles.actions}>
              <button type="button" className={styles.back} onClick={() => setConfirming(false)} data-testid="wave-overlap-cancel">{say("start.blocked.no", "No, go back")}</button>
              <button type="button" className={styles.go} onClick={() => onStartAnyway?.()} data-testid="wave-overlap-confirm">
                {say("start.blocked.yes", "Yes, start Wave {{wave}}", v)}
              </button>
            </div>
          </>
        ) : (
          <>
            <h3 id="wave-blocked-title" className={styles.title}>{say("start.blocked.title", "Wave {{active}} is still in progress", v)}</h3>
            <p className={styles.text} data-testid="wave-blocked-text">
              {say("start.blocked.text", "Wave {{active}} is still in progress. Please finish it before starting Wave {{wave}}.", v)}
            </p>
            <p className={styles.hint}>{say("start.blocked.hint", "Only one wave races at a time, so laps and results stay with the right wave.")}</p>
            <div className={styles.actions}>
              <button type="button" className={styles.back} onClick={onBack} data-testid="wave-blocked-back">{say("start.blocked.back", "Back to Race")}</button>
              <button type="button" className={styles.go} onClick={onGoToActive} data-testid="wave-blocked-go">
                {say("start.blocked.go", "Go to Active Wave {{active}}", v)}
              </button>
            </div>
            {onStartAnyway && (
              <button type="button" className={styles.overlapLink} onClick={() => setConfirming(true)} data-testid="wave-overlap-start">
                {say("start.blocked.anyway", "Riders are still racing: start Wave {{wave}} anyway…", v)}
              </button>
            )}
          </>
        )}
      </div>
    </div>,
    document.body,
  );
}
