/**
 * TV LIVE — by category (the default LIVE view on TV). Spectators and riders follow THEIR
 * category, not the wave's overall leader (that board stays: BroadcastLive, "Overall").
 *
 * The screen is split into one panel per category of the running wave(s). Each panel lists
 * only that category's riders, ranked by the same rule as LIVE (liveRanking.ts, "category"
 * mode: the server's position_category first) — a TV shows the leaders, never the whole field.
 * Panel grid by count: 1 · 2 · 3 · 2×2 · 3×2; never more than 6 panels at once — 7+ categories
 * rotate over balanced pages (7 → 4 + 3). Tablet-sized screens: at most 3 panels per page. Rows per panel come from the screen height: max 10, or
 * 5 with more than 4 categories; a small category simply shows fewer rows (no placeholders).
 * Rank changes glide (useRankFlip, as the overall board).
 */
import React, { useMemo, useRef } from "react";
import type { SharedCategory } from "../../../shared/race/state";
import { activeWaves, categoryKey, categoryLabel, waveLabel } from "../waves/activeWaves";
import { formatGap, lapsText, rankLive, type LiveEntry } from "../live/liveRanking";
import { useLiveTrend } from "../live/useLiveTrend";
import { useRankFlip } from "../live/useRankFlip";
import type { PublicRider } from "../usePublicRaceFeed";
import { BroadcastHeader } from "./BroadcastHeader";
import { BroadcastFooter } from "./BroadcastPagination";
import { BroadcastLive, headerStatus, StaleFlag, type BroadcastCommon } from "./BroadcastLeaderboard";
import { useFitRows, usePager, usePortrait, useTabletTv } from "./useBroadcast";
import styles from "./broadcast.module.css";

/** Most riders a category panel ever shows: 10, or 5 when more than 4 categories share the screen. */
export const TOP_PER_CATEGORY = 10;
export const TOP_PER_CATEGORY_CROWDED = 5;
export const topPerCategory = (panelsOnScreen: number) => (panelsOnScreen > 4 ? TOP_PER_CATEGORY_CROWDED : TOP_PER_CATEGORY);
/** Most panels on one screen (3 × 2); more categories rotate over balanced pages. */
export const MAX_PANELS = 6;
/** Tablet-sized screen held upright: at most 3 panels, stacked. Landscape tablets keep 6 (3 × 2). */
export const MAX_PANELS_TABLET = 3;
/** Panels per page on this screen. */
export const maxPanelsFor = (tablet: boolean, portrait: boolean) => (tablet && portrait ? MAX_PANELS_TABLET : MAX_PANELS);
/** One panel row (CSS .catRow height + gap), in em of the board font. */
const CAT_ROW_EM = 2.15;
/** A panel's title bar + column header, in rows. */
const PANEL_CHROME_ROWS = 2;

/** Columns × rows of the panel grid for `n` panels on a 16:9 screen. */
export function panelGrid(n: number, portrait = false): { cols: number; rows: number } {
  if (n <= 1) return { cols: 1, rows: 1 };
  if (portrait && n <= 3) return { cols: 1, rows: n };
  if (n === 2) return { cols: 2, rows: 1 };
  if (n === 3) return { cols: 3, rows: 1 };
  if (n === 4) return { cols: 2, rows: 2 };
  return { cols: 3, rows: 2 };
}

/** Split panels into the fewest pages of at most MAX_PANELS, as even as possible (7 → 4 + 3). */
export function panelPages<T>(items: T[], max = MAX_PANELS): T[][] {
  if (!items.length) return [];
  const count = Math.ceil(items.length / max);
  const per = Math.ceil(items.length / count);
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += per) out.push(items.slice(i, i + per));
  return out;
}

interface Panel {
  category: SharedCategory;
  waveKey: string;
  ranking: LiveEntry[];
  /** Riders who crossed the line at least once (have a position). */
  racing: number;
  total: number;
}

export function BroadcastLiveByCategory(props: BroadcastCommon) {
  const { race, waves, categoriesByKey, clockOffsetMs, freshness, updatedAt, raceFinished } = props;
  const active = useMemo(() => activeWaves(waves), [waves]);

  const panels: Panel[] = useMemo(
    () =>
      active.flatMap((w) => {
        const byCat = new Map<string, PublicRider[]>();
        for (const r of w.riders) {
          const k = categoryKey(r.category, r.subCategory);
          (byCat.get(k) ?? byCat.set(k, []).get(k)!).push(r);
        }
        return w.categories
          .map((c) => {
            const riders = byCat.get(categoryKey(c.name, c.subCategory)) ?? [];
            const ranking = rankLive(riders, categoriesByKey, "category");
            return { category: c, waveKey: w.key, ranking, racing: ranking.filter((e) => e.position != null).length, total: riders.length };
          })
          .filter((p) => p.total > 0);
      }),
    [active, categoriesByKey],
  );

  const tablet = useTabletTv();
  const portrait = usePortrait();
  const maxPanels = maxPanelsFor(tablet, portrait);
  const pages = useMemo(() => panelPages(panels, maxPanels), [panels, maxPanels]);
  const page = usePager(pages.length, undefined, `${panels.map((p) => p.category.uuid).join(",")}`);
  const shown = useMemo(() => pages[page] ?? [], [pages, page]);
  const grid = panelGrid(shown.length, tablet && portrait);

  const [boardRef, fitRows] = useFitRows(CAT_ROW_EM, 20);
  const top = topPerCategory(Math.min(panels.length, maxPanels));
  const perPanel = Math.max(3, Math.min(top, Math.floor(fitRows / grid.rows) - PANEL_CHROME_ROWS));

  // Rank changes glide inside their own category (motion is compared per category only).
  const combined = useMemo(() => shown.flatMap((p) => p.ranking), [shown]);
  const viewKey = `${page}:${shown.map((p) => p.category.uuid).join(",")}`;
  const trend = useLiveTrend(combined, viewKey, (e) => categoryKey(e.rider.category, e.rider.subCategory));
  const gridEl = useRef<HTMLDivElement>(null);
  useRankFlip(gridEl, trend, { stale: freshness !== "fresh" });

  // No running wave → the overall board already shows "No Active Wave" / "Wave N completed".
  if (!panels.length) return <BroadcastLive {...props} />;

  const lead = active[0];
  const status = headerStatus(freshness, raceFinished, true);
  return (
    <>
      <BroadcastHeader
        race={race}
        status={status}
        tag="provisional"
        context={`${active.map((w) => waveLabel(w.key)).join(" · ")} · by category · top ${top}`}
        clock={{ kind: "wave", startedAt: lead.startedAt, finishedAt: null }}
        clockOffsetMs={clockOffsetMs}
      />
      <div className={styles.rule} aria-hidden="true" />
      <main className={styles.main} ref={boardRef} data-testid="tv-live-categories">
        {freshness !== "fresh" && <StaleFlag freshness={freshness} updatedAt={updatedAt} />}
        <div
          key={page}
          ref={gridEl}
          className={`${styles.catGrid} ${styles.pageIn}`}
          data-stale={freshness !== "fresh" ? "true" : undefined}
          data-tablet={tablet ? "true" : undefined}
          style={{ gridTemplateColumns: `repeat(${grid.cols}, minmax(0, 1fr))`, gridTemplateRows: `repeat(${grid.rows}, minmax(0, 1fr))` }}
        >
          {shown.map((p) => (
            <CategoryPanel key={p.category.uuid} panel={p} rows={perPanel} multiWave={active.length > 1} compact={tablet} />
          ))}
        </div>
      </main>
      <BroadcastFooter
        note="Provisional · live standings by category · top riders only"
        page={page}
        pages={pages.length}
        pageLabel={pages.length > 1 ? `${shown.length} of ${panels.length} categories` : null}
        freshness={freshness}
        updatedAt={updatedAt}
      />
    </>
  );
}

/** `compact` (tablet): the category name on top of the box, rows = Pos · Bib · Rider only. */
function CategoryPanel({ panel, rows, multiWave, compact }: { panel: Panel; rows: number; multiWave: boolean; compact: boolean }) {
  const { category, ranking, racing, total, waveKey } = panel;
  const top = ranking.filter((e) => e.position != null).slice(0, rows);
  const color = category.color ?? "#5d6b82";
  return (
    <section className={styles.catPanel} style={{ ["--cat-color" as string]: color }} data-testid="tv-cat-panel" aria-label={`${categoryLabel(category)} live standings`}>
      <header className={styles.catPanelHead}>
        <span className={styles.catPanelName} dir="auto">{categoryLabel(category)}</span>
        <span className={styles.catPanelMeta}>
          {multiWave ? `${waveLabel(waveKey)} · ` : ""}
          {total} riders{category.laps ? ` · ${category.laps} laps` : ""}
        </span>
      </header>
      {top.length === 0 ? (
        <p className={styles.catPanelEmpty}>On course · waiting for the first crossing</p>
      ) : (
        <>
          <div className={`${styles.catRow} ${styles.catRowHead}`} aria-hidden="true">
            <span>Pos</span><span>Bib</span><span>Rider</span>
            {!compact && <><span className={styles.num}>Laps</span><span className={styles.num}>Gap</span></>}
          </div>
          <ol className={styles.catRows}>
            {top.map((e) => (
              <li key={e.uuid} data-uuid={e.uuid} className={styles.catRow} data-podium={e.position != null && e.position <= 3 ? String(e.position) : undefined} data-finished={e.finished ? "true" : undefined} data-testid="tv-cat-row">
                <span className={styles.catPos}>{e.position}</span>
                <span className={styles.catBib}>{e.rider.bibNumber ?? "—"}</span>
                <span className={styles.catName} dir="auto">
                  <b>{e.rider.lastName ?? ""}</b> {[e.rider.firstName, e.rider.middleName].filter(Boolean).join(" ")}
                </span>
                {!compact && (
                  <>
                    <span className={styles.num}>{lapsText(e)}</span>
                    <span className={styles.num}>{formatGap(e.gap)}</span>
                  </>
                )}
              </li>
            ))}
          </ol>
          {racing > top.length && <div className={styles.catMore}>+{racing - top.length} more · {total} riders</div>}
        </>
      )}
    </section>
  );
}
