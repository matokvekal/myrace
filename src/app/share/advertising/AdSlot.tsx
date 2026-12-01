import React, { useCallback, useEffect, useState } from "react";
import { useAdCreatives, useAdvertising } from "./AdvertisingProvider";
import { PLACEMENTS } from "./placements";
import { CreativeView } from "./renderers";
import { rotationDelay } from "./select";
import type { PlacementId } from "./types";
import styles from "./ads.module.css";

/** Error isolation: anything advertising throws renders nothing — race data and results are never affected. */
export class AdBoundary extends React.Component<{ children: React.ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch() {
    /* swallowed on purpose: an ad must never take a screen down */
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}

function Slot({ placement, categoryUuid, className }: AdSlotProps) {
  const { config } = useAdvertising();
  const items = useAdCreatives(placement, { categoryUuid: categoryUuid ?? undefined });
  const [failed, setFailed] = useState<ReadonlySet<string>>(new Set());
  const usable = items.filter((c) => !failed.has(`${c.campaignId}:${c.id}`));
  const [i, setI] = useState(0);
  const current = usable.length ? usable[i % usable.length] : null;
  useEffect(() => {
    if (!current || usable.length <= 1) return;
    const t = setTimeout(() => setI((n) => n + 1), rotationDelay(current, config));
    return () => clearTimeout(t);
  }, [current, usable.length, config]);
  const key = current ? `${current.campaignId}:${current.id}` : "";
  const onError = useCallback(() => setFailed((s) => new Set(s).add(key)), [key]);
  if (!current) return null; // inactive: no element, no space
  const spec = PLACEMENTS[placement];
  return (
    <aside
      className={`${styles.slot} ${className ?? ""}`}
      data-placement={placement}
      data-surface={spec.surface}
      data-testid={`ad-${placement}`}
      aria-label="Sponsor"
      style={{ ["--ad-max-w" as string]: spec.maxWidth, ["--ad-max-h" as string]: spec.maxHeight }}
    >
      <CreativeView key={key} creative={current} onError={onError} />
    </aside>
  );
}

export interface AdSlotProps {
  placement: PlacementId;
  /** Category-specific campaigns (e.g. TV results of one category). */
  categoryUuid?: string | null;
  className?: string;
}

/** One advertising position. Empty (null, no space) unless advertising is on and a campaign targets it. */
export function AdSlot(props: AdSlotProps) {
  return (
    <AdBoundary>
      <Slot {...props} />
    </AdBoundary>
  );
}
