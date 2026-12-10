/**
 * Side column: compact broadcast rundown, the reserved partner zone and the spectator QR. The list is the engine's real rotation (every scene
 * page in airing order) windowed around the one on air, so it always matches the stage.
 */
import React, { useEffect, useState } from "react";
import { ShareQr } from "../../ShareQr";
import { useAdCreatives } from "../../advertising/AdvertisingProvider";
import { distinct, PartnerZone, type RaceFact } from "./Partners";
import type { Shell } from "./shell";
import type { FinishersCard } from "./TopFinishers";
import styles from "./modern.module.css";

export interface RundownStep {
  key: string;
  label: string;
  sub: string | null;
}

/** The window of steps that fits: the one before the active step (context), the active step, then what follows. */
export function rundownWindow(count: number, active: number, size: number): number[] {
  if (count <= 0) return [];
  if (count <= size) return Array.from({ length: count }, (_, i) => i);
  const n = Math.max(1, size);
  const start = n > 1 ? (active - 1 + count) % count : active;
  return Array.from({ length: n }, (_, i) => (start + i) % count);
}

function Remaining({ durationMs }: { durationMs: number }) {
  const [left, setLeft] = useState(Math.ceil(durationMs / 1000));
  useEffect(() => {
    const end = Date.now() + durationMs;
    const t = setInterval(() => setLeft(Math.max(0, Math.ceil((end - Date.now()) / 1000))), 500);
    return () => clearInterval(t);
  }, [durationMs]);
  return <span className={styles.stepLeft}>{String(left).padStart(2, "0")}s</span>;
}

/** Compact: never more than this many rundown lines. */
const MAX_STEPS = 4;

export function Sidebar({
  steps,
  active,
  durationMs,
  timerKey,
  rotating,
  shell,
  facts,
  finishers,
}: {
  facts: RaceFact[];
  finishers?: FinishersCard[];
  steps: RundownStep[];
  active: number;
  durationMs: number;
  /** Changes with every page on air: restarts the countdown. */
  timerKey: string;
  rotating: boolean;
  shell: Shell;
}) {
  const partners = distinct(useAdCreatives("TV_SIDE"));
  // Small, but scannable from a distance: never below 112 px on screen.
  const qr = Math.max(112, Math.round((shell.tier === "tv" ? 128 : 112) * shell.scale));
  const visible = rundownWindow(steps.length, active, MAX_STEPS);
  return (
    <aside className={styles.sidebar} aria-label="Broadcast rundown">
      <ol className={styles.steps} data-testid="tv-rundown">
        {visible.map((i) => {
          const s = steps[i];
          const on = i === active;
          return (
            <li key={s.key} className={styles.stepItem} data-active={on ? "true" : undefined} aria-current={on ? "step" : undefined}>
              <span className={styles.stepRow}>
                <span className={styles.stepLabel}>{s.label}</span>
                {on && rotating && <Remaining key={timerKey} durationMs={durationMs} />}
              </span>
              {on && s.sub && <span className={styles.stepSub}><bdi>{s.sub}</bdi></span>}
              {on && rotating && <span key={timerKey} className={styles.progress} style={{ animationDuration: `${durationMs}ms` }} aria-hidden="true" />}
            </li>
          );
        })}
      </ol>
      <PartnerZone items={partners} facts={facts} finishers={finishers} />
      <div className={styles.qrCard} data-testid="tv-qr">
        <ShareQr size={qr} />
        <span>Follow on your phone</span>
      </div>
    </aside>
  );
}
