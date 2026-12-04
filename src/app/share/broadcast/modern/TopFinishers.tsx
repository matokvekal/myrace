/**
 * Sidebar "TOP 3 FINISHERS": one settled category at a time, positions 1–3 of the current classification, marked
 * provisional until approved. Not a podium and not a winners' announcement. It shares the partner zone (Partners.tsx),
 * so the sidebar never grows and the standings keep their room.
 */
import React from "react";
import type { ResultKind } from "../model/results";
import { catVars } from "./parts";
import styles from "./modern.module.css";

export interface FinishersCard {
  key: string;
  label: string;
  color: string | null;
  kind: ResultKind;
  riders: { uuid: string; position: number; bib: number | null; first: string; last: string }[];
}

const KIND_TEXT: Record<ResultKind, string> = { official: "Official", approved: "Approved", provisional: "Provisional" };

export function TopFinishers({ card }: { card: FinishersCard }) {
  return (
    <section className={styles.finishers} style={catVars(card.color)} data-testid="tv-top-finishers" aria-label={`Top 3 finishers, ${card.label}, ${KIND_TEXT[card.kind]}`}>
      <h2 className={styles.finishersTitle}>Top 3 finishers</h2>
      <div className={styles.finishersCat}><bdi>{card.label}</bdi></div>
      <span className={styles.kind} data-kind={card.kind} data-testid="tv-finishers-kind">{KIND_TEXT[card.kind]}</span>
      <ol>
        {card.riders.map((r) => (
          <li key={r.uuid} data-place={r.position} data-testid="tv-finisher">
            <span className={styles.finisherPos}>{r.position}</span>
            <span className={styles.finisherName}>
              <b><bdi>{r.last}</bdi></b>
              <span><bdi>{r.first}</bdi>{r.bib != null ? <i>#{r.bib}</i> : null}</span>
            </span>
          </li>
        ))}
      </ol>
    </section>
  );
}
