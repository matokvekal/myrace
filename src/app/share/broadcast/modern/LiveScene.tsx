/**
 * Modern LIVE: at most three categories, six leaders each, or the six leaders of one wave. The ranking is the shared LIVE
 * rule; lap context, position changes and battles are presentation on top of it (story.ts, useRankStory.ts).
 */
import React, { useMemo, useRef } from "react";
import type { SharedCategory } from "../../../../shared/race/state";
import { formatGap, formatRaceTime, rankLive, type LiveEntry } from "../../live/liveRanking";
import { categoryKey, categoryLabel, waveLabel, type WaveSummary } from "../../waves/activeWaves";
import type { PublicRider } from "../../usePublicRaceFeed";
import type { LivePanel } from "../model/livePanels";
import { catVars, gapText, RiderName, u, zoomStyle } from "./parts";
import { columnsFor, liveColumns, MAX_ROWS, nameWidth, panelBoxes, rowPlan, zoomFor, type Shell } from "./shell";
import { finalLapRiders, lapContext, type Mark } from "./story";
import { useRankStory, useSlide } from "./useRankStory";
import styles from "./modern.module.css";

type Columns = ReturnType<typeof columnsFor>;
/** Battle labels of a narrow panel, where the long ones would be cut. */
const SHORT_BATTLE = { first: "1st fight", podium: "Podium", closing: "Closing" } as const;
interface NameBox {
  width: number;
  base: number;
  narrow: boolean;
}

const template = (c: Columns, category: boolean) => {
  const { before, after } = liveColumns(c, category);
  return [...before.map(u), "minmax(0, 1fr)", ...after.map(u)].join(" ");
};

/** The name column of a panel and the largest name size. */
const nameBox = (panelW: number, c: Columns, category: boolean): NameBox => {
  const { before, after } = liveColumns(c, category);
  return { width: nameWidth(panelW, [...before, ...after], c.tight), base: c.stacked ? 23 : 25, narrow: panelW < 380 };
};

function Row({ entry, cols, category, mark, final, battle, rowH, name }: { entry: LiveEntry; cols: Columns; category: boolean; mark?: Mark; final: boolean; battle: boolean; rowH: number; name: NameBox }) {
  const { rider, position } = entry;
  const delta = mark?.delta ?? 0;
  const badge = mark?.badge ?? null;
  return (
    <li
      className={styles.row}
      style={{ gridTemplateColumns: template(cols, category), height: u(rowH), ...(category ? catVars(entry.category?.color) : null) }}
      data-podium={position != null && position <= 3 ? String(position) : undefined}
      data-finished={entry.finished ? "true" : undefined}
      data-move={delta ? (delta > 0 ? "up" : "down") : undefined}
      data-important={mark?.important ? "true" : undefined}
      data-entered={mark?.entered ? "true" : undefined}
      data-battle={battle ? "true" : undefined}
      data-uuid={entry.uuid}
      data-testid="tv-cat-row"
    >
      <span className={styles.posCell}>
        <span className={styles.pos}>{position}</span>
        {delta ? (
          <span className={styles.delta} data-trend={delta > 0 ? "up" : "down"} data-testid="tv-delta">{delta > 0 ? "↑" : "↓"}{Math.abs(delta)}</span>
        ) : null}
      </span>
      <span className={styles.bib}>{rider.bibNumber ?? "—"}</span>
      <span className={styles.nameCell}>
        <RiderName rider={rider} stacked={cols.stacked} team={cols.team && !badge && !final} width={name.width} base={name.base} />
        {badge ? (
          <span className={styles.badge} data-badge={badge} data-testid="tv-badge">{badge}</span>
        ) : final ? (
          <span className={styles.badge} data-badge="FINAL LAP" data-quiet="true" data-testid="tv-final-rider">Final lap</span>
        ) : null}
      </span>
      {category && (
        <span className={styles.rowCat}>
          <span className={styles.catBar} aria-hidden="true" />
          <bdi>{entry.category ? categoryLabel(entry.category) : rider.category}</bdi>
        </span>
      )}
      {cols.time && <span className={`${styles.num} ${styles.time}`} dir="ltr">{formatRaceTime(entry.elapsedMs)}</span>}
      <span className={`${styles.num} ${styles.gap}`} data-gap={entry.gap.kind} dir="ltr">{gapText(entry.gap, name.narrow)}</span>
    </li>
  );
}

function CategoryPanel({ panel, shell, zoom, cols, rows, rowH, name, final, stale }: { panel: LivePanel; shell: Shell; zoom: number; cols: Columns; rows: number; rowH: number; name: NameBox; final: Set<string>; stale: boolean }) {
  const { category, ranking } = panel;
  const story = useRankStory(category.uuid, ranking, final, rows, !stale);
  const list = useRef<HTMLOListElement>(null);
  useSlide(list, story);
  const lap = lapContext(category, ranking, final);
  const newLeader = story.phase !== "announce" && [...story.marks.values()].some((m) => m.badge === "NEW LEADER");
  const battle = story.battle;
  return (
    <section
      className={styles.panel}
      style={{ ...catVars(category.color), ...zoomStyle(shell, zoom) }}
      data-testid="tv-cat-panel"
      data-zoom={zoom.toFixed(2)}
      data-lap={lap?.state}
      data-tight={cols.tight ? "true" : undefined}
      data-story={story.phase}
      data-new-leader={newLeader ? "true" : undefined}
      aria-label={`${categoryLabel(category)} live standings`}
    >
      <header className={styles.panelHead}>
        <span className={styles.catName}><bdi>{categoryLabel(category)}</bdi></span>
        <span className={styles.panelMeta}>
          {lap && <b className={styles.lap} data-state={lap.state} data-testid="tv-lap">{lap.label}</b>}
          {battle ? (
            <span className={styles.battle} data-kind={battle.kind} data-testid="tv-battle">
              {cols.tight ? SHORT_BATTLE[battle.kind] : battle.label} <span dir="ltr">{formatGap({ kind: "time", ms: battle.ms })}</span>
            </span>
          ) : (
            <span>{panel.total} riders</span>
          )}
        </span>
      </header>
      {story.rows.length === 0 ? (
        <p className={styles.panelEmpty}>On course · waiting for the first crossing</p>
      ) : (
        <>
          <ol ref={list} className={styles.rows}>
            {story.rows.map((e) => (
              <Row key={e.uuid} entry={e} cols={cols} category={false} mark={story.marks.get(e.uuid)} final={final.has(e.uuid)} battle={!!battle?.uuids.includes(e.uuid)} rowH={rowH} name={name} />
            ))}
          </ol>
          {panel.racing > story.rows.length && <div className={styles.more}>Top {story.rows.length} of {panel.total}</div>}
        </>
      )}
    </section>
  );
}

const useFinalRiders = (categories: SharedCategory[], riders: PublicRider[], leaderFinishAll: boolean) =>
  useMemo(() => {
    const byCat = new Map<string, PublicRider[]>();
    for (const r of riders) {
      const k = categoryKey(r.category, r.subCategory);
      (byCat.get(k) ?? byCat.set(k, []).get(k)!).push(r);
    }
    return finalLapRiders(categories, byCat, leaderFinishAll);
  }, [categories, riders, leaderFinishAll]);

export function LiveCategories({ panels, waves, leaderFinishAll, shell, stale }: { panels: LivePanel[]; waves: WaveSummary[]; leaderFinishAll: boolean; shell: Shell; stale: boolean }) {
  const layout = panelBoxes(panels.length, shell);
  // One zoom and row height for the whole page, so the panels read as one board.
  const riders = Math.min(MAX_ROWS, Math.max(0, ...panels.map((p) => p.racing)));
  const box = layout.boxes[0];
  const zoom = zoomFor(box.w, box.h, shell, riders);
  const width = box.w / zoom;
  const cols = columnsFor(width);
  const plan = rowPlan(box.h / zoom, shell, riders);
  const name = nameBox(width, cols, false);
  const categories = useMemo(() => waves.flatMap((w) => w.categories), [waves]);
  const all = useMemo(() => waves.flatMap((w) => w.riders), [waves]);
  const final = useFinalRiders(categories, all, leaderFinishAll);
  return (
    <div
      className={styles.grid}
      data-stale={stale ? "true" : undefined}
      data-testid="tv-live-categories"
      style={{ gridTemplateColumns: `repeat(${layout.columns}, minmax(0, 1fr))`, gridTemplateRows: `repeat(${layout.rows}, minmax(0, 1fr))` }}
    >
      {panels.map((p) => (
        <CategoryPanel key={p.category.uuid} panel={p} shell={shell} zoom={zoom} cols={cols} rows={plan.rows} rowH={plan.rowH} name={name} final={final} stale={stale} />
      ))}
    </div>
  );
}

/** The overall board of ONE wave (pinned LIVE → "Overall"): its six leaders. */
export function LiveOverall({ wave, categoriesByKey, leaderFinishAll, shell, stale }: { wave: WaveSummary; categoriesByKey: Map<string, SharedCategory>; leaderFinishAll: boolean; shell: Shell; stale: boolean }) {
  const ranking = useMemo(() => rankLive(wave.riders, categoriesByKey, "overall"), [wave, categoriesByKey]);
  const final = useFinalRiders(wave.categories, wave.riders, leaderFinishAll);
  const zoom = zoomFor(shell.stageW, shell.stageH, shell, Math.min(MAX_ROWS, ranking.length));
  const width = shell.stageW / zoom;
  const cols = columnsFor(width);
  const showCategory = width >= 780;
  const plan = rowPlan(shell.stageH / zoom, shell, ranking.length);
  const name = nameBox(width, cols, showCategory);
  const story = useRankStory(`overall:${wave.key}`, ranking, final, plan.rows, !stale);
  const list = useRef<HTMLOListElement>(null);
  useSlide(list, story);
  return (
    <div className={styles.grid} data-stale={stale ? "true" : undefined}>
      <section className={styles.panel} style={{ ...catVars(null), ...zoomStyle(shell, zoom) }} data-testid="tv-live-board" data-story={story.phase} aria-label={`${waveLabel(wave.key)} provisional standings`}>
        <header className={styles.panelHead}>
          <span className={styles.catName}>{waveLabel(wave.key)} · Overall</span>
          <span className={styles.panelMeta}>
            <b>{wave.onCourse} on course</b>
            <span>{wave.finished} finished</span>
          </span>
        </header>
        {story.rows.length === 0 ? (
          <p className={styles.panelEmpty}>On course · waiting for the first crossing</p>
        ) : (
          <ol ref={list} className={styles.rows}>
            {story.rows.map((e) => (
              <Row key={e.uuid} entry={e} cols={cols} category={showCategory} mark={story.marks.get(e.uuid)} final={final.has(e.uuid)} battle={false} rowH={plan.rowH} name={name} />
            ))}
          </ol>
        )}
      </section>
    </div>
  );
}
