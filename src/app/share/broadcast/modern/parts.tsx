/**
 * Small presentation pieces of the Modern layout. Names and category labels are isolated (<bdi>) so Hebrew keeps its own
 * direction inside the left-to-right layout without jumping to the far edge of its column.
 */
import { publicDisplayName } from "../../../../shared/race/publicNames";
import React from "react";
import type { SharedCategory } from "../../../../shared/race/state";
import { lapsDownText } from "../../../../shared/race/classification/labels";
import { contrastText } from "@/utils/bibColors";
import { formatGap, type LiveGap } from "../../live/liveRanking";
import type { PublicRider } from "../../usePublicRaceFeed";
import { categoryLabel } from "../../waves/activeWaves";
import { fitLine, fitStack, textWidth } from "./nameFit";
import styles from "./modern.module.css";

export const NO_COLOR = "#5d6b82";

/** Design units → CSS length. */
export const u = (n: number) => `calc(${n} * var(--u))`;

/** Re-bases the design unit inside an element that has room to grow. */
export const zoomStyle = (shell: { scale: number }, zoom: number): React.CSSProperties => ({ "--u": `${shell.scale * zoom}px` }) as React.CSSProperties;

/** The real category colour of the race plus a readable ink for text on it. */
export const catVars = (color: string | null | undefined): React.CSSProperties =>
  ({ "--cat": color || NO_COLOR, "--cat-ink": contrastText(color || NO_COLOR) }) as React.CSSProperties;

export function CategoryPill({ category }: { category: SharedCategory }) {
  return (
    <span className={styles.pill} style={catVars(category.color)}>
      <bdi>{categoryLabel(category)}</bdi>
    </span>
  );
}

/**
 * A rider's name, never cut: stacked (surname over first name · team) in narrow panels, one line with the team after it
 * in wide ones. `width` is the name column in design units; the team is the only part allowed to shorten.
 */
export function RiderName({ rider, stacked, team, width, base }: { rider: PublicRider; stacked: boolean; team: boolean; width: number; base: number }) {
  const first = [rider.firstName, rider.middleName].filter(Boolean).join(" ");
  const last = rider.lastName || (first ? "" : publicDisplayName(rider));
  const club = team ? rider.team?.trim() : null;
  const size = (n: number, wrap: boolean): React.CSSProperties => ({ fontSize: u(n), whiteSpace: wrap ? "normal" : "nowrap" });
  if (stacked) {
    const f = fitStack(first, last, width, base);
    return (
      <span className={styles.nameStack}>
        <span className={styles.surname} style={size(f.size, f.wrap)}><bdi>{f.surname}</bdi></span>
        {!f.wrap && (club || f.given) && (
          <span className={styles.nameSub}>
            {f.given ? <bdi className={styles.given}>{f.given}</bdi> : null}
            {club && <bdi className={styles.team}>{club}</bdi>}
          </span>
        )}
      </span>
    );
  }
  const f = fitLine(first, last, width, base);
  return (
    <span className={styles.nameLine}>
      <span className={styles.fullName} style={size(f.size, f.wrap)}><bdi>{f.text}</bdi></span>
      {club && width - textWidth(f.text, f.size) >= 110 && <bdi className={styles.team}>{club}</bdi>}
    </span>
  );
}

/** Gap to the leader: "LEADER", "+0:14", or "-1 LAP" / "-2 LAPS" (presentation only; the ranking is unchanged). */
export function gapText(gap: LiveGap, narrow = false): string {
  if (gap.kind === "leader") return narrow ? "LDR" : "LEADER";
  if (gap.kind === "laps") return lapsDownText(gap.laps);
  return formatGap(gap);
}

export const toDisplayDate = (date: string | null | undefined): string | null => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date ?? "");
  if (!m) return date || null;
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", year: "numeric" });
};

export function Card({ kicker, title, text, testId }: { kicker: string; title: string; text?: string | null; testId?: string }) {
  return (
    <div className={styles.center} data-testid={testId}>
      <div className={styles.kicker}>{kicker}</div>
      <h2 className={styles.hero}><bdi>{title}</bdi></h2>
      {text && <p className={styles.lead}>{text}</p>}
    </div>
  );
}
