/**
 * TV RACE — event overview: the running wave(s) as a hero panel (actual start, categories,
 * on course / finished) and the day's schedule as a TV timeline: each wave's time on the left, a
 * rail with its state (finished ✓ / running / next / later), and its categories with their own
 * start times.
 */
import React, { useCallback, useMemo, useState } from "react";
import { STATUS_LABEL } from "@/utils/statusLabels";
import { activeWaves, categoryLabel, nextWave, waveLabel, type WaveSummary } from "../waves/activeWaves";
import { startClock } from "../waves/ActiveWaveStrip";
import { BroadcastHeader } from "./BroadcastHeader";
import { BroadcastFooter } from "./BroadcastPagination";
import { headerStatus, StaleFlag, type BroadcastCommon } from "./BroadcastLeaderboard";
import { useAutoScroll, useFitRows, usePager, useTabletTv } from "./useBroadcast";
import styles from "./broadcast.module.css";

/**
 * Timeline paging. One unit = one category line (TL_UNIT_EM). A wave takes a header line plus
 * one line per TL_COLS categories, and a small gap. Waves are never split across pages.
 */
const TL_UNIT_EM = 2.05;
const TL_COLS = 3;
const waveUnits = (w: WaveSummary) => 1.35 + Math.ceil(Math.max(1, w.categories.length) / TL_COLS) + 0.45;
function timelinePages(waves: WaveSummary[], budget: number): WaveSummary[][] {
  const pages: WaveSummary[][] = [];
  let cur: WaveSummary[] = [];
  let used = 0;
  for (const w of waves) {
    const u = waveUnits(w);
    if (cur.length && used + u > budget) {
      pages.push(cur);
      cur = [];
      used = 0;
    }
    cur.push(w);
    used += u;
  }
  if (cur.length) pages.push(cur);
  return pages;
}
/** "HH:MM" or "HH:MM:SS" → shown without ":00" seconds. */
const shortTime = (t: string | null | undefined) => {
  const m = /^(\d{1,2}):(\d{2})(?::(\d{2}))?/.exec(String(t ?? "").trim());
  if (!m) return null;
  return `${m[1].padStart(2, "0")}:${m[2]}${m[3] && m[3] !== "00" ? `:${m[3]}` : ""}`;
};

export function BroadcastRace(props: BroadcastCommon) {
  const { race, waves, clockOffsetMs, freshness, updatedAt, raceFinished } = props;
  const active = useMemo(() => activeWaves(waves), [waves]);
  const next = nextWave(waves);
  const [fitRef, units] = useFitRows(TL_UNIT_EM, 14);
  // Tablet: the whole schedule in one list that scrolls slowly up (pages cut the bottom off there).
  const tablet = useTabletTv();
  const [scrollEl, setScrollEl] = useState<HTMLElement | null>(null);
  useAutoScroll(scrollEl, tablet);
  const tableRef = useCallback((el: HTMLElement | null) => {
    fitRef(el);
    setScrollEl(el);
  }, [fitRef]);
  const budget = Math.max(3, units);
  const pages = useMemo(() => (tablet ? [waves] : timelinePages(waves, budget)), [waves, budget, tablet]);
  // A wave alone taller than the screen: as many category lines as fit, then "+N more".
  const maxCats = tablet ? Infinity : Math.max(TL_COLS, Math.floor(budget - 1.8) * TL_COLS);
  const page = usePager(pages.length, undefined, String(pages.length));
  const lead = active[0] ?? null;
  const status = headerStatus(freshness, raceFinished, active.length > 0);

  return (
    <>
      <BroadcastHeader
        race={race}
        status={status}
        tag={null}
        context={[race.date, race.location, lead ? `${waveLabel(lead.key)} running` : null].filter(Boolean).join(" · ") || null}
        clock={
          lead
            ? { kind: "wave", startedAt: lead.startedAt, finishedAt: null }
            : next?.scheduledStart
              ? { kind: "text", label: "Next start", text: next.scheduledStart }
              : { kind: "text", label: "Race time", text: raceFinished || waves.every((w) => w.state === "finished") ? "Finished" : "—" }
        }
        clockOffsetMs={clockOffsetMs}
      />
      <div className={styles.rule} aria-hidden="true" />
      <main className={`${styles.main} ${styles.raceGrid}`} data-testid="tv-race" data-tablet={tablet ? "true" : undefined}>
        {freshness !== "fresh" && <StaleFlag freshness={freshness} updatedAt={updatedAt} />}
        <section className={styles.hero} aria-label="Wave status">
          {active.length > 0 ? (
            active.slice(0, 2).map((w) => <HeroWave key={w.key} wave={w} />)
          ) : (
            <div className={styles.heroCard} data-state="idle" data-testid="tv-race-idle">
              <div className={styles.heroKicker}>{raceFinished ? "Race" : next ? "Next start" : "Waves"}</div>
              <div className={styles.heroTitle}>{raceFinished ? "Finished" : next ? waveLabel(next.key) : "All waves finished"}</div>
              {!raceFinished && next && (
                <>
                  <div className={styles.heroBig}>{next.scheduledStart ?? "—"}</div>
                  <div className={styles.heroCats} dir="auto">{next.categories.map(categoryLabel).join(" · ")}</div>
                </>
              )}
            </div>
          )}
        </section>
        <section className={styles.schedule} ref={tableRef} aria-label="Schedule" data-autoscroll={tablet ? "true" : undefined}>
          <ol key={page} className={`${styles.timeline} ${styles.pageIn}`}>
            {(pages[page] ?? []).map((w) => {
              const isNext = !!next && w.key === next.key && w.state !== "running";
              const time = w.startedAt ? startClock(w.startedAt) : shortTime(w.scheduledStart);
              return (
                <li key={w.key} className={styles.tlWave} data-state={w.state} data-next={isNext ? "true" : undefined} data-testid="tv-schedule-row">
                  <div className={styles.tlTime}>
                    <span className={styles.tlClock} data-long={time && time.length > 5 ? "true" : undefined}>{time ?? "—"}</span>
                    <span className={styles.startKind}>{w.startedAt ? "started" : "scheduled"}</span>
                  </div>
                  <div className={styles.tlRail} aria-hidden="true">
                    <span className={styles.tlNode}>{w.state === "finished" ? "✓" : null}</span>
                  </div>
                  <div className={styles.tlCard}>
                    <div className={styles.tlHead}>
                      <span className={styles.tlWaveName}>{waveLabel(w.key)}</span>
                      <span className={styles.chip} data-wave-state={w.state}>{isNext ? "NEXT" : STATUS_LABEL[w.state]}</span>
                      <span className={styles.tlRiders}>{w.total} riders</span>
                    </div>
                    <ul className={styles.tlCats}>
                      {(w.categories.length > maxCats ? w.categories.slice(0, maxCats - 1) : w.categories).map((c) => {
                        const catTime = c.startedAt ? startClock(c.startedAt) : shortTime(c.startTime);
                        return (
                          <li key={c.uuid} className={styles.tlCat}>
                            <span className={styles.catBar} style={{ background: c.color ?? "#5d6b82" }} aria-hidden="true" />
                            <span className={styles.tlCatName} dir="auto">{categoryLabel(c)}</span>
                            {catTime && <span className={styles.tlCatTime}>{catTime}</span>}
                          </li>
                        );
                      })}
                      {w.categories.length > maxCats && <li className={`${styles.tlCat} ${styles.tlMore}`}>+{w.categories.length - maxCats + 1} more categories</li>}
                    </ul>
                  </div>
                </li>
              );
            })}
          </ol>
        </section>
      </main>
      <BroadcastFooter note={raceFinished ? "Race finished" : "Race overview"} page={page} pages={pages.length} freshness={freshness} updatedAt={updatedAt} />
    </>
  );
}

function HeroWave({ wave }: { wave: WaveSummary }) {
  return (
    <div className={styles.heroCard} data-state="running" data-testid="tv-active-wave">
      <div className={styles.heroKicker}><span className={styles.liveDot} aria-hidden="true" /> {STATUS_LABEL.running}</div>
      <div className={styles.heroTitle}>{waveLabel(wave.key)}</div>
      {startClock(wave.startedAt) && <div className={styles.heroSub}>Started {startClock(wave.startedAt)}</div>}
      <div className={styles.heroCats} dir="auto">{wave.categories.map(categoryLabel).join(" · ")}</div>
      <div className={styles.heroStats}>
        <span><b>{wave.onCourse}</b> on course</span>
        <span><b>{wave.finished}</b> finished</span>
        {wave.out > 0 && <span><b>{wave.out}</b> DNF/DSQ/DNS</span>}
      </div>
    </div>
  );
}
