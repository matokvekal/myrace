/**
 * Modern RESULTS (also the finished wave's approved results): one column per category with the podium (only when the
 * judges approved it) and the leading finishers — six riders at most, never the whole field. Order, positions, approval and podium rules are
 * the shared ones (model/results.ts).
 */
import React from "react";
import type { SharedCategory } from "../../../../shared/race/state";
import type { CategoryApprovalView } from "../../../../shared/race/approval";
import { lapsDownText, removalLabel } from "../../../../shared/race/classification/labels";
import { categoryLabel, isOutRider } from "../../waves/activeWaves";
import type { PublicRider } from "../../usePublicRaceFeed";
import { AdSlot } from "../../advertising/AdSlot";
import { useAdCreatives } from "../../advertising/AdvertisingProvider";
import { categoryResult, resultKind } from "../model/results";
import { catVars, RiderName, u, zoomStyle } from "./parts";
import { columnsFor, liveColumns, MAX_ROWS, nameWidth, panelBoxes, panelHeadHeight, rowPlan, zoomFor, type Shell } from "./shell";
import { plateStyle } from "../../bibPlate";
import styles from "./modern.module.css";

const KIND_TEXT = { official: "Official", approved: "Approved", provisional: "Provisional" } as const;
const PODIUM_ORDER = [1, 0, 2];
const PODIUM_H = 200;
const SPONSOR_H = 56;
/** Narrower columns list riders 1–6 instead of drawing a cramped podium. */
const PODIUM_MIN_W = 330;

function Podium({ riders, time, color }: { riders: PublicRider[]; time: (r: PublicRider) => string; color: string | null | undefined }) {
  return (
    <div className={styles.podium} data-testid="tv-podium" aria-label="Podium">
      {PODIUM_ORDER.filter((i) => riders[i]).map((i) => {
        const r = riders[i];
        return (
          <div key={r.uuid} className={styles.step} data-place={i + 1} data-testid="tv-podium-rider">
            <span className={styles.stepName}>
              <bdi>{r.firstName}</bdi>
              <b><bdi>{r.lastName}</bdi></b>
            </span>
            <span className={styles.stepTime} dir="ltr"><span className={styles.stepPlate} style={plateStyle(color)}>{r.bibNumber ?? "—"}</span>{time(r)}</span>
            <span className={styles.stepBlock}>{i + 1}</span>
          </div>
        );
      })}
    </div>
  );
}

/** A square plate in the category colour, as large as its column and row allow; four digits fit. */
export function squarePlate(color: string | null | undefined, column: number, rowH: number): React.CSSProperties {
  const side = Math.min(column, rowH - 6);
  return { ...plateStyle(color), width: u(side), height: u(side), fontSize: u(Math.round(side * 0.38)) };
}

/** Time of a finisher; "-1 LAP" when classified behind in laps; the removal label for a removed rider. */
export function resultTime(r: PublicRider, winnerLaps: number, categoryLaps: number | null | undefined): string {
  if (!isOutRider(r) && r.removedRule) return removalLabel(r, categoryLaps || r.totalLaps) ?? "—";
  const down = lapsDownText(Math.max(0, winnerLaps - (r.lapsCounter ?? 0)));
  return down || r.elapsedTimeFromStart || "—";
}

export function ResultsColumns({
  categories,
  ridersByCat,
  approvals,
  official,
  shell,
  topOnly,
}: {
  categories: SharedCategory[];
  ridersByCat: Map<string, PublicRider[]>;
  approvals: Map<string, CategoryApprovalView>;
  official: boolean;
  shell: Shell;
  /** Wave results: the podium places only. */
  topOnly?: number;
}) {
  const layout = panelBoxes(categories.length, shell);
  const box = layout.boxes[0];
  const results = categories.map((c) => categoryResult(c, ridersByCat, approvals));
  const limit = topOnly ?? MAX_ROWS;
  const wide = box.w >= PODIUM_MIN_W && box.h >= 560;
  const anyPodium = wide && results.some((r) => r.podium?.length);
  const riders = Math.min(limit, Math.max(0, ...results.map((r) => r.ranked.length))) - (anyPodium ? 3 : 0);
  const sponsorH = useAdCreatives("TV_RESULTS_SPONSOR").length ? SPONSOR_H : 0;
  const chrome = panelHeadHeight(shell) + (anyPodium ? PODIUM_H : 0) + sponsorH;
  const zoom = zoomFor(box.w, box.h, shell, riders, chrome);
  const width = box.w / zoom;
  const cols = columnsFor(width);
  const { before } = liveColumns(cols);
  const after = [cols.tight ? 72 : cols.stacked ? 84 : 120];
  const grid = [...before.map(u), "minmax(0, 1fr)", ...after.map(u)].join(" ");
  const name = { width: nameWidth(width, [...before, ...after], cols.tight), base: cols.stacked ? 23 : 25 };
  return (
    <div
      className={styles.grid}
      style={{ gridTemplateColumns: `repeat(${layout.columns}, minmax(0, 1fr))`, gridTemplateRows: `repeat(${layout.rows}, minmax(0, 1fr))` }}
      data-testid="tv-results"
    >
      {categories.map((c, i) => {
        const { podium, ranked } = results[i];
        const kind = resultKind(approvals, c.uuid, official);
        const winnerLaps = ranked[0]?.lapsCounter ?? 0;
        const time = (r: PublicRider) => resultTime(r, winnerLaps, c.laps);
        const showPodium = wide && !!podium?.length;
        const plan = rowPlan(box.h / zoom, shell, riders, panelHeadHeight(shell) + (showPodium ? PODIUM_H : 0) + sponsorH);
        const rest = showPodium ? ranked.filter((r) => !podium!.some((p) => p.uuid === r.uuid)) : ranked;
        const rows = rest.slice(0, Math.max(0, Math.min(plan.rows, limit - (showPodium ? podium!.length : 0))));
        const shown = rows.length + (showPodium ? podium!.length : 0);
        return (
          <section key={c.uuid} className={styles.panel} style={{ ...catVars(c.color), ...zoomStyle(shell, zoom) }} data-tight={cols.tight ? "true" : undefined} data-testid="tv-result-category">
            <header className={styles.panelHead}>
              <span className={styles.catName}><bdi>{categoryLabel(c)}</bdi></span>
              <span className={styles.panelMeta}>
                <span className={styles.kind} data-kind={kind} data-testid="tv-results-kind">{KIND_TEXT[kind]}</span>
                {!podium && <span data-testid="tv-podium-pending">Podium after approval</span>}
              </span>
            </header>
            {showPodium && <Podium riders={podium!} time={time} color={c.color} />}
            <ol className={styles.rows} aria-label={`${categoryLabel(c)} results`}>
              {rows.map((r) => (
                <li
                  key={r.uuid}
                  className={styles.row}
                  style={{ gridTemplateColumns: grid, height: u(plan.rowH) }}
                  data-podium={r.position_category && r.position_category <= 3 ? String(r.position_category) : undefined}
                  data-testid="tv-result-row"
                >
                  <span className={styles.posCell}><span className={styles.pos}>{isOutRider(r) ? "–" : r.position_category || "–"}</span></span>
                  <span className={`${styles.bib} ${styles.bibSquare}`} style={squarePlate(c.color, before[1], plan.rowH)} data-testid="tv-bib-plate">{r.bibNumber ?? "—"}</span>
                  <RiderName rider={r} stacked={cols.stacked} team={cols.team} width={name.width} base={name.base} />
                  <span className={`${styles.num} ${styles.gap}`} dir="ltr">{time(r)}</span>
                </li>
              ))}
            </ol>
            {ranked.length > shown && <div className={styles.more}>Top {shown} of {ranked.length} finishers</div>}
            <AdSlot placement="TV_RESULTS_SPONSOR" categoryUuid={c.uuid} className={styles.sponsorStrip} />
          </section>
        );
      })}
    </div>
  );
}
