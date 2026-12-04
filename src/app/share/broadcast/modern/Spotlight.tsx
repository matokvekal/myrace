/**
 * Rider Spotlight — an independent scene, OFF by default. Public race data only; photo, biography and achievements
 * appear only when a source supplies them (none does today), otherwise the bib is the portrait.
 */
import React, { useState } from "react";
import { formatRaceTime } from "../../live/liveRanking";
import { categoryLabel } from "../../waves/activeWaves";
import { catVars, CategoryPill, gapText, zoomStyle } from "./parts";
import { screenZoom, type Shell } from "./shell";
import { lapTimes, type SpotlightContent, type SpotlightSubject } from "./spotlightModel";
import styles from "./modern.module.css";

const ordinal = (n: number) => {
  const teen = n % 100 >= 11 && n % 100 <= 13;
  return `${n}${teen ? "th" : ["th", "st", "nd", "rd"][n % 10] ?? "th"}`;
};

export function RiderSpotlight({ subject, content, shell }: { subject: SpotlightSubject; content: SpotlightContent | null; shell: Shell }) {
  const { entry, category } = subject;
  const { rider } = entry;
  const [broken, setBroken] = useState<string | null>(null);
  const photo = content?.photoUrl && content.photoUrl !== broken ? content.photoUrl : null;
  const { lastMs, bestMs } = lapTimes(rider);
  const { upcoming } = subject;
  const facts: { label: string; value: string }[] = upcoming ? [
    { label: "Category", value: categoryLabel(category) },
    { label: "Bib", value: String(rider.bibNumber ?? "—") },
    { label: "Start", value: upcoming.startTime ?? "—" },
  ] : [
    { label: "Position", value: entry.position != null ? ordinal(entry.position) : "—" },
    { label: "Gap to leader", value: gapText(entry.gap) },
    { label: "Laps", value: entry.totalLaps ? `${entry.laps} / ${entry.totalLaps}` : String(entry.laps) },
    { label: "Race time", value: formatRaceTime(entry.elapsedMs) },
    ...(lastMs != null ? [{ label: "Last lap", value: formatRaceTime(lastMs) }] : []),
    ...(bestMs != null ? [{ label: "Fastest lap", value: formatRaceTime(bestMs) }] : []),
  ];
  return (
    <article className={styles.spotlight} style={{ ...catVars(category.color), ...zoomStyle(shell, screenZoom(shell, 1150, 660)) }} data-testid="tv-spotlight" data-photo={photo ? "true" : "false"} aria-label={`Rider spotlight, ${categoryLabel(category)}`}>
      <div className={styles.portrait}>
        <div className={styles.portraitHead}>
          <CategoryPill category={category} />
          {photo && <span className={styles.bib}>{rider.bibNumber ?? "—"}</span>}
        </div>
        {photo ? (
          <img className={styles.photo} src={photo} alt="" onError={() => setBroken(photo)} />
        ) : (
          <div className={styles.crest}>
            <span>Race bib</span>
            <b dir="ltr">{rider.bibNumber ?? "—"}</b>
          </div>
        )}
        {rider.flag && <span className={styles.country}>{rider.flag.toUpperCase()}</span>}
      </div>
      <div className={styles.profile}>
        <div className={styles.kicker}>{upcoming ? "Rider to watch" : "Meet the rider"}{content?.sample ? " · SAMPLE CONTENT" : ""}</div>
        <h2 className={styles.hero}><bdi>{[rider.firstName, rider.middleName, rider.lastName].filter(Boolean).join(" ")}</bdi></h2>
        {rider.team && <div className={styles.spotTeam}><bdi>{rider.team}</bdi></div>}
        <dl className={styles.facts} data-count={facts.length}>
          {facts.map((f) => (
            <div key={f.label}>
              <dt>{f.label}</dt>
              <dd dir="ltr">{f.value}</dd>
            </div>
          ))}
        </dl>
        {!!content?.achievements?.length && (
          <ul className={styles.achievements}>
            {content.achievements.slice(0, 3).map((a) => (
              <li key={a.title}>
                <bdi>{a.title}</bdi>
                {a.year && <span>{a.year}</span>}
              </li>
            ))}
          </ul>
        )}
        {content?.biography && <p className={styles.lead}><bdi>{content.biography}</bdi></p>}
      </div>
    </article>
  );
}
