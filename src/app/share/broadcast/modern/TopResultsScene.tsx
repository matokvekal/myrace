/**
 * TOP N RESULTS of one category whose places are settled: the current LIVE classification (never recalculated), marked
 * provisional until the judges approve it. A classification, not a podium.
 */
import React from "react";
import { categoryLabel } from "../../waves/activeWaves";
import type { CategoryFight } from "../model/decided";
import { resultKind } from "../model/results";
import type { CategoryApprovalView } from "../../../../shared/race/approval";
import { catVars, RiderName, u, zoomStyle } from "./parts";
import { columnsFor, liveColumns, nameWidth, panelBoxes, panelHeadHeight, rowMinHeight, zoomFor, type Shell } from "./shell";
import { resultTime, squarePlate } from "./ResultsScene";
import styles from "./modern.module.css";

const KIND_TEXT = { official: "Official", approved: "Approved", provisional: "Provisional" } as const;

export function TopResultsScene({ fight, topN, approvals, official, shell }: { fight: CategoryFight; topN: number; approvals: Map<string, CategoryApprovalView>; official: boolean; shell: Shell }) {
  const { category, top, total } = fight;
  const box = panelBoxes(1, shell).boxes[0];
  const count = Math.max(1, top.length);
  const zoom = zoomFor(box.w, box.h, shell, count, panelHeadHeight(shell));
  const cols = columnsFor(box.w / zoom);
  const { before } = liveColumns(cols);
  const after = [cols.tight ? 72 : cols.stacked ? 84 : 150];
  const grid = [...before.map(u), "minmax(0, 1fr)", ...after.map(u)].join(" ");
  const name = { width: nameWidth(box.w / zoom, [...before, ...after], cols.tight), base: cols.stacked ? 23 : 28 };
  // Ten rows must still fit: rows shrink below the usual minimum rather than being cut.
  const room = box.h / zoom - panelHeadHeight(shell);
  const rowH = Math.min(100, Math.max(Math.round(rowMinHeight(shell) * 0.7), Math.floor(room / count)));
  const kind = resultKind(approvals, category.uuid, official);
  const winnerLaps = top[0]?.laps ?? 0;
  return (
    <div className={styles.grid} style={{ gridTemplateColumns: "minmax(0, 1fr)", gridTemplateRows: "minmax(0, 1fr)" }} data-testid="tv-top-results">
      <section className={styles.panel} style={{ ...catVars(category.color), ...zoomStyle(shell, zoom) }}>
        <header className={styles.panelHead}>
          <span className={styles.catName}><bdi>{categoryLabel(category)}</bdi></span>
          <span className={styles.panelMeta}>
            <span>Top {topN} results · {total} riders</span>
            <span className={styles.kind} data-kind={kind} data-testid="tv-results-kind">{KIND_TEXT[kind]}</span>
          </span>
        </header>
        <ol className={styles.rows} aria-label={`${categoryLabel(category)} top ${topN}`}>
          {top.map((e) => (
            <li key={e.uuid} className={styles.row} style={{ gridTemplateColumns: grid, height: u(rowH) }} data-podium={e.position! <= 3 ? String(e.position) : undefined} data-testid="tv-top-row">
              <span className={styles.posCell}><span className={styles.pos}>{e.position}</span></span>
              <span className={`${styles.bib} ${styles.bibSquare}`} style={squarePlate(category.color, before[1], rowH)} data-testid="tv-bib-plate">{e.rider.bibNumber ?? "—"}</span>
              <RiderName rider={e.rider} stacked={cols.stacked} team={cols.team} width={name.width} base={name.base} />
              <span className={`${styles.num} ${styles.gap}`} dir="ltr">{resultTime(e.rider, winnerLaps, category.laps)}</span>
            </li>
          ))}
        </ol>
      </section>
    </div>
  );
}
