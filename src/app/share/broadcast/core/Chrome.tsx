import React, { useEffect, useState } from "react";
import type { SlotConfig, TickerItem } from "./types";
import styles from "../broadcast.module.css";

/** The news ticker: one line, scrolling; nothing is rendered (no space taken) when there is nothing to say. */
export function Ticker({ items, speedPxPerSec }: { items: TickerItem[]; speedPxPerSec: number }) {
  if (items.length === 0) return null;
  const text = items.map((i) => i.text).join("   ·   ");
  const seconds = Math.max(12, Math.round((text.length * 16) / Math.max(20, speedPxPerSec)));
  return (
    <div className={styles.ticker} data-testid="tv-ticker" aria-live="off">
      <span className={styles.tickerTrack} style={{ animationDuration: `${seconds}s` }}>{text}</span>
    </div>
  );
}

/** A sponsor slot: rotates its configured items; renders nothing when it has none (config-driven, static assets only). */
export function SponsorSlot({ slot }: { slot: SlotConfig }) {
  const [i, setI] = useState(0);
  useEffect(() => {
    if (slot.items.length <= 1) return;
    const t = setTimeout(() => setI((n) => (n + 1) % slot.items.length), slot.items[i % slot.items.length].durationMs ?? slot.rotationMs);
    return () => clearTimeout(t);
  }, [i, slot]);
  if (slot.items.length === 0) return null;
  const item = slot.items[i % slot.items.length];
  return (
    <div className={styles.sponsor} data-slot={slot.position} data-testid={`tv-slot-${slot.id}`}>
      {item.kind === "image" && item.src ? <img src={item.src} alt={item.alt ?? ""} /> : item.kind === "video" && item.src ? <video src={item.src} muted autoPlay loop playsInline /> : <span dir="auto">{item.text ?? ""}</span>}
    </div>
  );
}
