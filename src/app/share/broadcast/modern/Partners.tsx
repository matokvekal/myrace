/**
 * Partners (federations, clubs, organizers, sponsors) on Modern TV, quietly: one rotating spotlight in the sidebar
 * (placement TV_SIDE) and an optional logo strip above the ticker (TV_PARTNER_STRIP). Everything comes from the shared
 * advertising engine (selection, safety, renderers); nothing configured = nothing on screen. Fades only: creative
 * animations (pulse, zoom, slide) are not used here.
 */
import React, { useEffect, useState } from "react";
import { AdBoundary } from "../../advertising/AdSlot";
import { useAdvertising } from "../../advertising/AdvertisingProvider";
import { CreativeView } from "../../advertising/renderers";
import { rotationDelay } from "../../advertising/select";
import type { PartnerType, SelectedCreative } from "../../advertising/types";
import styles from "./modern.module.css";

const LABEL: Record<PartnerType, string> = { federation: "Federation partner", club: "Club partner", organizer: "Organizer", sponsor: "Sponsor" };
export const partnerLabel = (type: PartnerType | undefined) => (type ? LABEL[type] : "Partner");
const keyOf = (c: SelectedCreative) => `${c.campaignId}:${c.id}`;
const quiet = (c: SelectedCreative): SelectedCreative => ({ ...c, animation: undefined });

/** Distinct creatives (the rotation list repeats weighted campaigns). */
export const distinct = (list: SelectedCreative[]) => [...new Map(list.map((c) => [keyOf(c), c])).values()];

function useTurn(count: number, ms: number) {
  const [turn, setTurn] = useState(0);
  useEffect(() => {
    if (count <= 1) return;
    const t = setTimeout(() => setTurn((n) => n + 1), ms);
    return () => clearTimeout(t);
  }, [turn, count, ms]);
  return turn;
}

function useUsable(items: SelectedCreative[]) {
  const [failed, setFailed] = useState<ReadonlySet<string>>(new Set());
  return {
    usable: items.filter((c) => !failed.has(keyOf(c))),
    fail: (c: SelectedCreative) => setFailed((f) => new Set(f).add(keyOf(c))),
  };
}

function Spotlight({ items }: { items: SelectedCreative[] }) {
  const { config } = useAdvertising();
  const { usable, fail } = useUsable(items);
  const current = usable.length ? usable[0] : null;
  const turn = useTurn(usable.length, current ? rotationDelay(usable[0], config) : 8000);
  const shown = usable.length ? usable[turn % usable.length] : null;
  if (!shown) return null;
  return (
    <aside className={styles.partner} data-testid="ad-TV_SIDE" data-placement="TV_SIDE" aria-label="Partner">
      <span className={styles.partnerLabel}>{partnerLabel(shown.partnerType)}</span>
      <div key={`${keyOf(shown)}:${turn}`} className={styles.partnerBody}>
        <CreativeView creative={quiet(shown)} onError={() => fail(shown)} />
      </div>
    </aside>
  );
}

const PER_STRIP = 5;

function Strip({ items }: { items: SelectedCreative[] }) {
  const { config } = useAdvertising();
  const { usable, fail } = useUsable(items);
  const pages = Math.ceil(usable.length / PER_STRIP);
  const turn = useTurn(pages, config.rotationMs);
  if (!usable.length) return null;
  const start = (turn % pages) * PER_STRIP;
  return (
    <div className={styles.strip} data-testid="ad-TV_PARTNER_STRIP" data-placement="TV_PARTNER_STRIP" aria-label="Partners">
      <span className={styles.partnerLabel}>Partners</span>
      <div key={turn} className={styles.stripItems}>
        {usable.slice(start, start + PER_STRIP).map((c) => (
          <span key={keyOf(c)} className={styles.stripItem}>
            <CreativeView creative={quiet(c)} onError={() => fail(c)} />
          </span>
        ))}
      </div>
    </div>
  );
}

export interface RaceFact {
  label: string;
  value: string;
}

/** The side partner zone. With no partner configured it carries race facts instead — never a placeholder. */
export const PartnerZone = ({ items, facts }: { items: SelectedCreative[]; facts: RaceFact[] }) => (
  <div className={styles.zone} data-testid="tv-side-zone">
    <AdBoundary>
      {items.length ? (
        <Spotlight items={items} />
      ) : (
        <dl className={styles.raceFacts} data-testid="tv-race-facts">
          {facts.map((f) => (
            <div key={f.label}>
              <dt>{f.label}</dt>
              <dd dir="ltr">{f.value}</dd>
            </div>
          ))}
        </dl>
      )}
    </AdBoundary>
  </div>
);

export const PartnerStrip = ({ items }: { items: SelectedCreative[] }) => (
  <AdBoundary>
    <Strip items={items} />
  </AdBoundary>
);
