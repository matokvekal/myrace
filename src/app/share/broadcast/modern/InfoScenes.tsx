/**
 * Modern screens designed from the Stitch system for what it did not draw: Race Schedule, Before Race, Coming Up Next
 * (also between waves). Same facts and wording rules as the Classic scenes.
 */
import React, { useEffect, useState } from "react";
import type { SharedRace } from "../../../../shared/race/state";
import { STATUS_LABEL } from "@/utils/statusLabels";
import { categoryLabel, waveLabel, type WaveSummary } from "../../waves/activeWaves";
import { startClock } from "../../waves/ActiveWaveStrip";
import { countdown, nextPhase, waveStartMs } from "../NextWaveCallout";
import { catVars, CategoryPill, toDisplayDate, u, zoomStyle } from "./parts";
import { scheduleCardHeight, scheduleColumns } from "./pages";
import { screenZoom, type Shell } from "./shell";
import styles from "./modern.module.css";

const shortTime = (t: string | null | undefined) => /^(\d{1,2}):(\d{2})/.exec(String(t ?? "").trim())?.[0] ?? null;

export function Schedule({ waves, nextKey, shell }: { waves: WaveSummary[]; nextKey: string | null; shell: Shell }) {
  const needed = waves.reduce((n, w) => n + scheduleCardHeight(w, shell) + shell.gap, 0);
  const zoom = Math.min(1.5, Math.max(1, Math.min(shell.stageH / Math.max(1, needed), shell.stageW / (scheduleColumns(shell) * 340))));
  const perLine = scheduleColumns(shell);
  return (
    <ol className={styles.schedule} data-testid="tv-race" style={zoomStyle(shell, zoom)}>
      {waves.map((w) => {
        const next = w.key === nextKey && w.state !== "running";
        const time = w.startedAt ? startClock(w.startedAt) : shortTime(w.scheduledStart);
        return (
          <li key={w.key} className={styles.wave} data-state={w.state} data-next={next ? "true" : undefined} data-testid="tv-schedule-row">
            <div className={styles.waveTime}>
              <b dir="ltr">{time ?? "—"}</b>
              <span>{w.startedAt ? "started" : "scheduled"}</span>
            </div>
            <div className={styles.waveBody}>
              <div className={styles.waveHead}>
                <span className={styles.waveName}>{waveLabel(w.key)}</span>
                <span className={styles.stateChip} data-state={next ? "next" : w.state}>{next ? "NEXT" : STATUS_LABEL[w.state]}</span>
                <span className={styles.waveCount}>{w.state === "running" ? `${w.onCourse} on course · ${w.finished} finished` : `${w.total} riders`}</span>
              </div>
              <ul className={styles.waveCats}>
                {w.categories.map((c) => (
                  <li key={c.uuid} style={{ ...catVars(c.color), flexBasis: `calc(${100 / Math.min(perLine, w.categories.length || 1)}% - ${u(20)})` }}>
                    <span className={styles.catBar} aria-hidden="true" />
                    <bdi className={styles.waveCatName}>{categoryLabel(c)}</bdi>
                    <span className={styles.waveCatTime} dir="ltr">{c.startedAt ? startClock(c.startedAt) : shortTime(c.startTime)}</span>
                  </li>
                ))}
              </ul>
            </div>
          </li>
        );
      })}
    </ol>
  );
}

function useServerNow(offsetMs: number) {
  const [now, setNow] = useState(() => Date.now() + offsetMs);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now() + offsetMs), 1000);
    return () => clearInterval(t);
  }, [offsetMs]);
  return now;
}

/** The countdown line, with the same claims as Classic: "starting soon" only within 15 minutes, never "at the line". */
function Countdown({ race, wave, offsetMs }: { race: Partial<SharedRace>; wave: WaveSummary; offsetMs: number }) {
  const now = useServerNow(offsetMs);
  const start = waveStartMs(race, wave);
  const phase = nextPhase(start, now);
  return (
    <div className={styles.countdown} data-phase={phase} data-testid="tv-next-state">
      <span className={styles.countBadge}>
        {phase === "soon" ? "Starting soon" : phase === "later" ? "Scheduled" : phase === "due" ? "Ready to start · awaiting the start" : "Start time to be announced"}
      </span>
      {(phase === "soon" || phase === "later") && start != null && <span className={styles.countValue} dir="ltr">{countdown(start - now)}</span>}
    </div>
  );
}

export function UpNext({ race, wave, completed, offsetMs, shell }: { race: Partial<SharedRace>; wave: WaveSummary; completed: WaveSummary | null; offsetMs: number; shell: Shell }) {
  const zoom = zoomStyle(shell, screenZoom(shell, 900, 560));
  return (
    <div className={styles.center} data-testid="tv-next-wave" style={zoom}>
      {completed && <div className={styles.done}>✓ {waveLabel(completed.key)} completed</div>}
      <div className={styles.kicker}>Coming up next</div>
      <h2 className={styles.hero}>{waveLabel(wave.key)}</h2>
      {wave.scheduledStart && <div className={styles.bigTime} dir="ltr">{shortTime(wave.scheduledStart)}</div>}
      <Countdown race={race} wave={wave} offsetMs={offsetMs} />
      <div className={styles.pills}>
        {wave.categories.map((c) => (
          <CategoryPill key={c.uuid} category={c} />
        ))}
      </div>
      <div className={styles.lead}>{wave.total - wave.out} riders registered</div>
    </div>
  );
}

export function Preview({ race, waves, categories, offsetMs, shell }: { race: Partial<SharedRace>; waves: WaveSummary[]; categories: number; offsetMs: number; shell: Shell }) {
  const first = waves.find((w) => w.state === "upcoming") ?? waves[0] ?? null;
  const riders = waves.reduce((n, w) => n + w.total, 0);
  const shown = waves.slice(0, shell.stageW >= 900 ? 4 : 3);
  return (
    <div className={styles.preview} data-testid="tv-before-race" style={zoomStyle(shell, screenZoom(shell, 1040, 700, 1.4))}>
      <div className={styles.center}>
        <div className={styles.kicker}>{[toDisplayDate(race.date), race.location].filter(Boolean).join(" · ") || "Race day"}</div>
        <h2 className={styles.hero}><bdi>{race.name ?? "Race"}</bdi></h2>
        {first?.scheduledStart && (
          <>
            <div className={styles.lead}>First start · {waveLabel(first.key)}</div>
            <div className={styles.bigTime} dir="ltr">{shortTime(first.scheduledStart)}</div>
          </>
        )}
        {first && <Countdown race={race} wave={first} offsetMs={offsetMs} />}
        <div className={styles.lead}>{waves.length} wave{waves.length === 1 ? "" : "s"} · {categories} categories · {riders} riders</div>
      </div>
      <ol className={styles.previewWaves} style={{ gridTemplateColumns: `repeat(${Math.max(1, shown.length)}, minmax(0, 1fr))`, gap: u(shell.gap) }}>
        {shown.map((w) => (
          <li key={w.key} className={styles.previewWave}>
            <b>{waveLabel(w.key)}</b>
            <span className={styles.previewTime} dir="ltr">{shortTime(w.scheduledStart) ?? "—"}</span>
            {w.categories.slice(0, 4).map((c) => (
              <span key={c.uuid} className={styles.previewCat} style={catVars(c.color)}>
                <span className={styles.catBar} aria-hidden="true" />
                <bdi>{categoryLabel(c)}</bdi>
              </span>
            ))}
            {w.categories.length > 4 && <span className={styles.previewCat}>+{w.categories.length - 4} more</span>}
          </li>
        ))}
      </ol>
    </div>
  );
}
