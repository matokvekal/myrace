import React from "react";
import { formatMinLap, LEGACY_MIN_LAP_SECONDS, MIN_LAP_CHOICES, MIN_LAP_QUICK_SECONDS } from "@/utils/minLap";
import styles from "./categories.module.css";

/**
 * The race's minimum lap interval (feature 4): a compact row of quick choices (Off, 1, 3, 5, 10 min) in place of the
 * old drop-down. It edits the SAME race-level setting (`race.minLapSeconds`), validated by the same shared engine, so
 * every judge and device uses one value. Off (0) disables the restriction. A value outside the quick choices (30 s,
 * 90 s, 2 min, … or anything stored earlier) stays selected and is kept; the small "Other" list offers the rest.
 */
export function MinLapControl({ value, disabled, onChange }: { value: number | null | undefined; disabled?: boolean; onChange: (seconds: number) => void }) {
  const current = value ?? LEGACY_MIN_LAP_SECONDS;
  const quick: readonly number[] = MIN_LAP_QUICK_SECONDS;
  const custom = quick.includes(current) ? null : current;
  const others = [...new Set([...MIN_LAP_CHOICES, ...(custom !== null ? [custom] : [])])].filter((s) => !quick.includes(s)).sort((a, b) => a - b);
  const label = (s: number) => (s === 0 ? "Off" : formatMinLap(s));

  const move = (from: number, step: number) => {
    const list = custom !== null ? [...quick, custom].sort((a, b) => a - b) : [...quick];
    const next = list[(list.indexOf(from) + step + list.length) % list.length];
    onChange(next);
  };

  return (
    <span className={styles.minLap} data-testid="min-lap-seconds" data-value={current}>
      <span className={styles.minLapChips} role="radiogroup" aria-label="Minimum lap time">
        {(custom !== null ? [...quick, custom].sort((a, b) => a - b) : [...quick]).map((s) => (
          <button
            key={s}
            type="button"
            role="radio"
            aria-checked={current === s}
            tabIndex={current === s ? 0 : -1}
            disabled={disabled}
            className={`${styles.minLapChip} ${current === s ? styles.minLapChipOn : ""}`}
            data-testid={`min-lap-${s}`}
            title={s === 0 ? "No minimum: every tap counts" : `A rider's next passage counts only after ${formatMinLap(s)}`}
            onClick={() => onChange(s)}
            onKeyDown={(e) => {
              if (e.key === "ArrowRight" || e.key === "ArrowDown") { e.preventDefault(); move(s, 1); }
              if (e.key === "ArrowLeft" || e.key === "ArrowUp") { e.preventDefault(); move(s, -1); }
            }}
          >
            {label(s)}
          </button>
        ))}
      </span>
      <select
        className={styles.ruleSelect}
        aria-label="Other minimum lap times"
        data-testid="min-lap-other"
        disabled={disabled}
        value=""
        onChange={(e) => { if (e.target.value !== "") onChange(Number(e.target.value)); }}
      >
        <option value="">Other…</option>
        {others.map((s) => (
          <option key={s} value={s}>{label(s)}</option>
        ))}
      </select>
    </span>
  );
}
