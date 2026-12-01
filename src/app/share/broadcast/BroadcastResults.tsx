/**
 * TV RESULTS. Same rule as the RESULTS tab (SharePage): before Finish Race only the categories the
 * judges APPROVED are shown (none yet → a "results not yet official" screen that points to LIVE);
 * after Finish Race every category. Per category: category by category, the podium (only when the judges APPROVED the
 * category — the existing rule) next to the official standings, paged. Only finishers are
 * listed (the RESULTS "Only Finishers" filter, presentation only). Order and positions are
 * the RESULTS tab's (results/officialOrder.ts), never recalculated.
 */
import React, { useEffect, useMemo, useRef } from "react";
import type { SharedCategory } from "../../../shared/race/state";
import type { CategoryApprovalView, ResultsApprovalView } from "../../../shared/race/approval";
import type { PublicRider } from "../usePublicRaceFeed";
import { categoryKey, categoryLabel, isOutRider } from "../waves/activeWaves";
import { removalLabel } from "../../../shared/race/classification/labels";
import { filterResultCategories, filterResultRiders } from "../results/resultFilterRules";
import { rankRiders } from "../results/officialOrder";
import { BroadcastHeader } from "./BroadcastHeader";
import { BroadcastFooter, chunk } from "./BroadcastPagination";
import { headerStatus, type BroadcastCommon } from "./BroadcastLeaderboard";
import { useFitRows, usePager } from "./useBroadcast";
import { AdSlot } from "../advertising/AdSlot";
import styles from "./broadcast.module.css";

const TV_FILTER = { onlyFinishers: true, byWave: false, wave: null };
/** Results pages turn faster than the other TV screens (the category list shows where we are). */
export const RESULTS_PAGE_MS = 6_000;

interface ResultPage {
  category: SharedCategory;
  ranked: PublicRider[];
  podium: PublicRider[] | null;
  rows: PublicRider[];
  index: number;
  of: number;
  catIndex: number;
}

export function BroadcastResults(
  props: BroadcastCommon & { categories: SharedCategory[]; ridersByCat: Map<string, PublicRider[]>; approvals: Map<string, CategoryApprovalView>; resultsApproval: ResultsApprovalView | null },
) {
  const { race, categories, ridersByCat, approvals, resultsApproval, clockOffsetMs, freshness, updatedAt, raceFinished } = props;
  const official = resultsApproval?.status === "approved";
  const [listRef, rows] = useFitRows();
  const per = Math.max(3, rows - 1);

  const pages: ResultPage[] = useMemo(() => {
    const withRiders = categories.filter(
      (c) => (raceFinished || approvals.get(c.uuid)?.status === "approved") && (ridersByCat.get(categoryKey(c.name, c.subCategory)) ?? []).length > 0,
    );
    const shown = filterResultCategories(withRiders, ridersByCat, TV_FILTER);
    return shown.flatMap((category, catIndex) => {
      const all = rankRiders(ridersByCat.get(categoryKey(category.name, category.subCategory)) ?? []);
      // Same podium rule as RESULTS: approved category, classified riders, top 3.
      const podium = approvals.get(category.uuid)?.status === "approved" ? all.filter((r) => !isOutRider(r) && r.position_category).slice(0, 3) : null;
      const ranked = filterResultRiders(all, TV_FILTER);
      const parts = chunk(ranked, per);
      return parts.map((part, index) => ({ category, ranked, podium, rows: part, index, of: parts.length, catIndex }));
    });
  }, [raceFinished, categories, ridersByCat, approvals, per]);

  const page = usePager(pages.length, RESULTS_PAGE_MS, `${pages.length}`);
  const current = pages[page];
  const listed = useMemo(() => {
    const seen = new Map<string, SharedCategory>();
    for (const p of pages) if (!seen.has(p.category.uuid)) seen.set(p.category.uuid, p.category);
    return [...seen.values()];
  }, [pages]);
  const catCount = current ? listed.length : 0;

  return (
    <>
      <BroadcastHeader
        race={race}
        status={headerStatus(freshness, raceFinished, props.waves.some((w) => w.state === "running"))}
        tag={raceFinished ? (official ? "official" : "provisional") : pages.length ? "provisional" : null}
        context={current ? null : race.date ?? null}
        contextCategories={current ? [current.category] : undefined}
        clock={{ kind: "text", label: "Race", text: raceFinished ? "Final" : "In progress" }}
        clockOffsetMs={clockOffsetMs}
      />
      <div className={styles.rule} aria-hidden="true" />
      <main className={styles.main} ref={listRef} data-testid="tv-results">
        {!raceFinished && pages.length === 0 ? (
          <div className={styles.panel} data-testid="tv-results-pending">
            <div className={styles.panelKicker}>Official results</div>
            <h2 className={styles.panelTitle}>Race in progress</h2>
            <p className={styles.panelText}>Results are published once the race is officially finished. Follow the provisional standings on LIVE.</p>
          </div>
        ) : !current ? (
          <div className={styles.panel}>
            <h2 className={styles.panelTitle}>No finishers to show</h2>
          </div>
        ) : (
          <div className={styles.resultsWithList}>
          <div key={page} className={`${styles.resultsGrid} ${styles.pageIn}`}>
            <div className={styles.resultsSide}>
              {(() => {
                const kind = official ? "official" : approvals.get(current.category.uuid)?.status === "approved" ? "approved" : "provisional";
                return (
                  <div className={styles.resultsKind} data-kind={kind} data-testid="tv-results-kind">
                    {kind === "official" ? "Official results" : kind === "approved" ? "✓ Approved by the judges" : "Provisional · awaiting approval"}
                  </div>
                );
              })()}
              <Podium podium={current.podium} />
              <AdSlot placement="TV_RESULTS_SPONSOR" categoryUuid={current.category.uuid} className={styles.resultsSponsor} />
            </div>
            <div className={styles.board}>
              <div className={`${styles.resultRow} ${styles.headRow}`} aria-hidden="true">
                <span>Pos</span><span>Bib</span><span>Rider</span><span className={styles.num}>Laps</span><span className={styles.num}>Time</span><span className={styles.statusCol}>Status</span>
              </div>
              <ol className={styles.rows} aria-label={`${categoryLabel(current.category)} official results`}>
                {current.rows.map((r) => (
                  <li key={r.uuid} className={styles.resultRow} data-podium={r.position_category && r.position_category <= 3 ? String(r.position_category) : undefined} data-testid="tv-result-row">
                    <span className={styles.pos}>{isOutRider(r) ? "–" : r.position_category || "–"}</span>
                    <span className={styles.bibCell}><span className={styles.bib}>{r.bibNumber ?? "—"}</span></span>
                    <span className={styles.name} dir="auto">
                      <span className={styles.first}>{[r.firstName, r.middleName].filter(Boolean).join(" ")} </span>
                      <span className={styles.last}>{r.lastName}</span>
                    </span>
                    <span className={`${styles.num} ${styles.laps}`}>{r.lapsCounter ?? 0}{current.category.laps ? `/${current.category.laps}` : ""}</span>
                    <span className={`${styles.num} ${styles.time}`}>{r.removedRule && !isOutRider(r) ? "—" : r.elapsedTimeFromStart || "—"}</span>
                    <span className={styles.statusCol}><span className={styles.chip} data-status={isOutRider(r) ? r.status : r.removedRule ? "REMOVED" : "FINISHED"}>{isOutRider(r) ? r.status : r.removedRule ? removalLabel(r, current.category.laps || r.totalLaps) : "FINISHED"}</span></span>
                  </li>
                ))}
              </ol>
            </div>
          </div>
          <CategoryList categories={listed} currentUuid={current.category.uuid} approvals={approvals} />
          </div>
        )}
      </main>
      <BroadcastFooter
        note={raceFinished ? (official ? "Official results · finishers" : "Provisional results · awaiting approval · finishers") : pages.length ? "Approved categories · finishers · race in progress" : "Results are published when the race is finished"}
        page={page}
        pages={pages.length}
        pageLabel={current ? `${categoryLabel(current.category)}${current.of > 1 ? ` ${current.index + 1}/${current.of}` : ""} · category ${current.catIndex + 1} of ${catCount}` : null}
        freshness={raceFinished ? "fresh" : freshness}
        updatedAt={updatedAt}
      />
    </>
  );
}

/** Right-hand list of the categories with results; the one on screen is highlighted and kept in view. */
function CategoryList({ categories, currentUuid, approvals }: { categories: SharedCategory[]; currentUuid: string; approvals: Map<string, CategoryApprovalView> }) {
  const listRef = useRef<HTMLOListElement>(null);
  useEffect(() => {
    const el = listRef.current?.querySelector<HTMLElement>('[data-current="true"]');
    const list = listRef.current;
    if (!el || !list) return;
    // Keep the highlighted row in view without scrolling the page itself.
    const top = el.offsetTop - list.clientHeight / 2 + el.clientHeight / 2;
    list.scrollTop = Math.max(0, top); // plain assignment: works on every TV browser
  }, [currentUuid]);
  return (
    <aside className={styles.catList} aria-label="Categories with results" data-testid="tv-results-categories">
      <div className={styles.catListHead}>Categories</div>
      <ol ref={listRef} className={styles.catListItems}>
        {categories.map((c) => (
          <li key={c.uuid} className={styles.catListItem} data-current={c.uuid === currentUuid ? "true" : undefined} aria-current={c.uuid === currentUuid ? "true" : undefined}>
            <span className={styles.catListName} dir="auto">{categoryLabel(c)}</span>
            {approvals.get(c.uuid)?.status === "approved" ? <span className={styles.catListOk} aria-label="approved">✓</span> : null}
          </li>
        ))}
      </ol>
    </aside>
  );
}

const MEDAL = ["Gold", "Silver", "Bronze"];

function Podium({ podium }: { podium: PublicRider[] | null }) {
  if (!podium) {
    return (
      <div className={styles.podiumWait} data-testid="tv-podium-pending">
        <div className={styles.panelKicker}>Podium</div>
        <p>Shown once the judges approve this category's results.</p>
      </div>
    );
  }
  // Broadcast order: 2 · 1 · 3
  const order = [1, 0, 2].filter((i) => podium[i]);
  return (
    <div className={styles.podium} data-testid="tv-podium" aria-label="Podium">
      {order.map((i) => {
        const r = podium[i];
        return (
          <div key={r.uuid} className={styles.step} data-place={i + 1} aria-label={`${MEDAL[i]}: ${r.firstName ?? ""} ${r.lastName ?? ""}`}>
            <div className={styles.stepName} dir="auto">
              <span className={styles.first}>{r.firstName}</span>
              <span className={styles.last}>{r.lastName}</span>
            </div>
            <div className={styles.stepMeta}><span className={styles.bib}>{r.bibNumber ?? "—"}</span> {r.elapsedTimeFromStart ?? ""}</div>
            <div className={styles.stepBlock}>{i + 1}</div>
          </div>
        );
      })}
    </div>
  );
}
