import React, { useEffect, useState } from "react";
import type { SlotConfig, TickerItem } from "./types";
import { CreativeView } from "../../advertising/renderers";
import { validateCreative } from "../../advertising/safety";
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

/**
 * Legacy Race TV sponsor slot (`BroadcastConfig.slots`): rotates its configured items; renders nothing when it
 * has none. Drawn by the SHARED advertising renderer (advertising/renderers.tsx) after the shared safety check,
 * so TV slots and the new placements behave the same. New work should use `<AdSlot placement="TV_SIDE" />`.
 */
export function SponsorSlot({ slot }: { slot: SlotConfig }) {
  const items = slot.items
    .map((it, n) => validateCreative({ ...it, id: `${slot.id}-${n}` }))
    .filter((c): c is NonNullable<typeof c> => !!c);
  const [i, setI] = useState(0);
  useEffect(() => {
    if (items.length <= 1) return;
    const t = setTimeout(() => setI((n) => (n + 1) % items.length), items[i % items.length].durationMs ?? slot.rotationMs);
    return () => clearTimeout(t);
  }, [i, items.length, slot.rotationMs]); // eslint-disable-line react-hooks/exhaustive-deps -- items derived from slot
  if (items.length === 0) return null;
  const item = items[i % items.length];
  return (
    <div className={styles.sponsor} data-slot={slot.position} data-testid={`tv-slot-${slot.id}`}>
      <CreativeView key={item.id} creative={item} onError={() => setI((n) => n + 1)} />
    </div>
  );
}
