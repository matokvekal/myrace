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
import { TopFinishers, type FinishersCard } from "./TopFinishers";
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

/** `at`: which creative to show when the zone is shared and the parent counts the turns. */
function Spotlight({ items, at }: { items: SelectedCreative[]; at?: number }) {
  const { config } = useAdvertising();
  const { usable, fail } = useUsable(items);
  const current = usable.length ? usable[0] : null;
  const own = useTurn(at == null ? usable.length : 0, current ? rotationDelay(usable[0], config) : 8000);
  const turn = at ?? own;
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

/** How long each card of a shared zone stays. */
export const SLOT_MS = 9_000;

/**
 * The side zone. With settled categories it rotates their TOP 3 FINISHERS, taking turns with the partners when there are
 * any (category, partner, next category, next partner…). Otherwise: the partners, or race facts — never a placeholder.
 */
export function PartnerZone({ items, facts, finishers = [] }: { items: SelectedCreative[]; facts: RaceFact[]; finishers?: FinishersCard[] }) {
  const shared = finishers.length > 0 && items.length > 0;
  const turn = useTurn(finishers.length * (shared ? 2 : 1), SLOT_MS);
  const partnerTurn = shared && turn % 2 === 1;
  const card = finishers.length && !partnerTurn ? finishers[(shared ? turn / 2 : turn) % finishers.length] : null;
  return (
    <div className={styles.zone} data-testid="tv-side-zone">
      <AdBoundary>
        {card ? (
          <TopFinishers key={card.key} card={card} />
        ) : items.length ? (
          <Spotlight items={items} at={shared ? (turn - 1) / 2 : undefined} />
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
}

export const PartnerStrip = ({ items }: { items: SelectedCreative[] }) => (
  <AdBoundary>
    <Strip items={items} />
  </AdBoundary>
);
