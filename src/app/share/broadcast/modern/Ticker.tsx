/**
 * Modern news ticker: a permanent full-width footer scrolling continuously. New content is taken over at the end of a
 * loop, so a refresh never makes the line jump. Under reduced motion it shows one message at a time instead.
 */
import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { prefersReducedMotion } from "../../live/useRankFlip";
import type { TickerItem } from "../core/types";
import styles from "./modern.module.css";

export function tickerTag(id: string): string {
  if (id.startsWith("ad-")) return "Sponsor";
  if (id.startsWith("lap-")) return "Lap update";
  if (id.startsWith("win-")) return "Winner";
  if (id.startsWith("run-")) return "On course";
  if (id.startsWith("done-")) return "Wave update";
  if (id.startsWith("next-")) return "Next start";
  if (id === "approved" || id === "finished") return "Results";
  if (id.startsWith("msg-")) return "Notice";
  return "Race";
}

const signature = (items: TickerItem[]) => items.map((i) => `${i.id}:${i.text}`).join("|");

function Line({ items }: { items: TickerItem[] }) {
  return (
    <>
      {items.map((i) => (
        <span key={i.id} className={styles.tickerItem}>
          <span className={styles.tickerTag} data-sponsor={i.id.startsWith("ad-") ? "true" : undefined}>{tickerTag(i.id)}</span>
          <bdi>{i.text}</bdi>
        </span>
      ))}
    </>
  );
}

export function ModernTicker({ items, pxPerSec, right }: { items: TickerItem[]; pxPerSec: number; right: React.ReactNode }) {
  const reduced = prefersReducedMotion();
  const [shown, setShown] = useState(items);
  const latest = useRef(items);
  latest.current = items;
  const box = useRef<HTMLDivElement>(null);
  const copy = useRef<HTMLSpanElement>(null);
  const [size, setSize] = useState({ min: 0, seconds: 40 });
  const [turn, setTurn] = useState(0);
  // Nothing on screen yet (or no animation to wait for): take the content at once.
  const empty = shown.length === 0;
  useEffect(() => {
    if (empty || reduced) setShown(latest.current);
  }, [signature(items), empty, reduced]); // eslint-disable-line react-hooks/exhaustive-deps
  useLayoutEffect(() => {
    const width = box.current?.clientWidth ?? 0;
    const text = copy.current?.scrollWidth ?? 0;
    setSize({ min: width, seconds: Math.max(12, Math.round(Math.max(width, text) / Math.max(20, pxPerSec))) });
  }, [signature(shown), pxPerSec]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!reduced) return;
    const t = setInterval(() => setTurn((n) => n + 1), 8000);
    return () => clearInterval(t);
  }, [reduced]);

  return (
    <footer className={styles.ticker} data-testid="tv-footer">
      <div className={styles.tickerBox} ref={box} data-testid="tv-ticker" aria-live="off">
        {reduced ? (
          shown.length > 0 && <span className={styles.tickerCopy}><Line items={[shown[turn % shown.length]]} /></span>
        ) : (
          <div className={styles.marquee} style={{ animationDuration: `${size.seconds}s` }} onAnimationIteration={() => setShown(latest.current)} data-testid="tv-marquee">
            <span className={styles.tickerCopy} ref={copy} style={{ minWidth: size.min }}><Line items={shown} /></span>
            <span className={styles.tickerCopy} style={{ minWidth: size.min }} aria-hidden="true"><Line items={shown} /></span>
          </div>
        )}
      </div>
      <span className={styles.tickerRight} data-testid="tv-freshness">{right}</span>
    </footer>
  );
}
