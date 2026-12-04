/**
 * TV "Coming up next" — the next wave's call-up, used between waves (LIVE) and in the
 * automatic "coming up next" scene. Claims only what the public data supports:
 *  - the public feed has no check-in data, so it never says riders are "at the start line";
 *  - "STARTING SOON" only within SOON_MS of the scheduled start (never for a wave much later);
 *  - after the scheduled time with no GO yet: "Ready to start · awaiting the start";
 *  - no scheduled time: "Start time to be announced".
 * The countdown uses the server-aligned clock (feed clockOffsetMs) and ticks in this component only.
 */
import React, { useEffect, useState } from "react";
import type { SharedRace } from "../../../shared/race/state";
import { scheduledStartMs } from "../../../shared/race/guestPolling";
import { categoryLabel, waveLabel, type WaveSummary } from "../waves/activeWaves";
import styles from "./broadcast.module.css";

/** Within this of the scheduled start the wave is "starting soon". */
export const SOON_MS = 15 * 60_000;

export type NextPhase = "tba" | "later" | "soon" | "due";

/** The wave's scheduled start as an instant (race date + earliest category start, race time zone), or null. */
export function waveStartMs(race: Partial<SharedRace>, wave: WaveSummary): number | null {
  if (!wave.scheduledStart || !race.date) return null;
  return scheduledStartMs({ date: race.date, time: null, createdAt: null }, wave.categories);
}

export function nextPhase(startMs: number | null, now: number): NextPhase {
  if (startMs == null) return "tba";
  const left = startMs - now;
  if (left <= 0) return "due";
  return left <= SOON_MS ? "soon" : "later";
}

/** "1:05:09" / "12:04" — a countdown, never negative. */
export function countdown(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = String(s % 60).padStart(2, "0");
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${sec}` : `${m}:${sec}`;
}

export function NextWaveCallout({
  race,
  wave,
  clockOffsetMs,
  completed,
}: {
  race: Partial<SharedRace>;
  wave: WaveSummary;
  clockOffsetMs: number;
  /** The wave that just finished, when there is one ("WAVE 1 COMPLETED"). */
  completed?: WaveSummary | null;
}) {
  const [now, setNow] = useState(() => Date.now() + clockOffsetMs);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now() + clockOffsetMs), 1000);
    return () => clearInterval(t);
  }, [clockOffsetMs]);
  const startMs = waveStartMs(race, wave);
  const phase = nextPhase(startMs, now);
  const riders = wave.total - wave.out;
  return (
    <div className={styles.nextCall} data-phase={phase} data-testid="tv-next-wave">
      {completed && <div className={styles.nextDone}>✓ {waveLabel(completed.key)} completed</div>}
      <div className={styles.nextKicker}>Coming up next</div>
      <div className={styles.nextTitle}>
        {waveLabel(wave.key)}
        {wave.scheduledStart && <span className={styles.nextTime}> — {wave.scheduledStart}</span>}
      </div>
      <div className={styles.nextState} data-testid="tv-next-state">
        {phase === "soon" && startMs != null && (
          <>
            <span className={styles.nextBadge}>Starting soon</span>
            <span className={styles.nextCount}>{countdown(startMs - now)}</span>
          </>
        )}
        {phase === "later" && startMs != null && (
          <>
            <span className={styles.nextBadge}>Scheduled</span>
            <span className={styles.nextCount}>starts in {countdown(startMs - now)}</span>
          </>
        )}
        {phase === "due" && <span className={styles.nextBadge}>Ready to start · awaiting the start</span>}
        {phase === "tba" && <span className={styles.nextBadge}>Start time to be announced</span>}
      </div>
      <div className={styles.nextCats} dir="auto">
        {wave.categories.map((c) => (
          <span key={c.uuid} className={styles.contextCat}>
            <span className={styles.catBar} style={{ background: c.color ?? "#5d6b82" }} aria-hidden="true" />
            {categoryLabel(c)}
          </span>
        ))}
      </div>
      <div className={styles.nextRiders}>{riders} riders registered</div>
    </div>
  );
}
