/**
 * The scenes. Each is a thin, replaceable view over the snapshot; the existing views (Live, Results, Race overview) are
 * reused unchanged. BeforeRace / ComingUpNext / WaveResults are new and only PRESENT data (no ranking rules here:
 * the order comes from the existing `rankRiders` of the public RESULTS).
 */
import React from "react";
import { categoryKey, categoryLabel, isFinishedRider, waveLabel } from "../../waves/activeWaves";
import { rankRiders } from "../../results/officialOrder";
import { BroadcastHeader } from "../BroadcastHeader";
import { BroadcastFooter } from "../BroadcastPagination";
import { headerStatus, type BroadcastCommon } from "../BroadcastLeaderboard";
import { BroadcastLiveByCategory } from "../BroadcastLiveByCategory";
import { BroadcastRace } from "../BroadcastRace";
import { NextWaveCallout } from "../NextWaveCallout";
import { BroadcastResults } from "../BroadcastResults";
import type { BroadcastSnapshot, SceneDefinition, SceneProps } from "../core/types";
import { usePager } from "../useBroadcast";
import { competitivePanels, DEFAULT_TOP_N, liveOpen, topResultsEligible, topResultsList } from "../model/decided";
import { resultKind } from "../model/results";
import { plateStyle } from "../../bibPlate";
import styles from "../broadcast.module.css";

const commonOf = (s: BroadcastSnapshot): BroadcastCommon => ({
  race: s.race,
  waves: s.waves,
  categoriesByKey: s.categoriesByKey,
  clockOffsetMs: s.clockOffsetMs,
  freshness: s.freshness,
  updatedAt: s.updatedAt,
  raceFinished: s.phase === "finished",
});

function Card({ kicker, title, big, sub, cats, testId }: { kicker: string; title: string; big?: string | null; sub?: string | null; cats?: string; testId: string }) {
  return (
    <div className={styles.heroCard} data-state="idle" data-testid={testId}>
      <div className={styles.heroKicker}>{kicker}</div>
      <div className={styles.heroTitle} dir="auto">{title}</div>
      {big && <div className={styles.heroBig}>{big}</div>}
      {sub && <div className={styles.heroSub}>{sub}</div>}
      {cats && <div className={styles.heroCats} dir="auto">{cats}</div>}
    </div>
  );
}

function Frame({ s, note, context, children, testId }: { s: BroadcastSnapshot; note: string; context: string | null; children: React.ReactNode; testId: string }) {
  const c = commonOf(s);
  return (
    <>
      <BroadcastHeader
        race={c.race}
        status={headerStatus(c.freshness, c.raceFinished, s.activeWaves.length > 0)}
        tag={null}
        context={context}
        clock={{ kind: "text", label: "Next start", text: s.nextWave?.scheduledStart ?? "—" }}
        clockOffsetMs={c.clockOffsetMs}
      />
      <div className={styles.rule} aria-hidden="true" />
      <main className={styles.main} data-testid={testId}>{children}</main>
      <BroadcastFooter note={note} page={0} pages={1} freshness={c.freshness} updatedAt={c.updatedAt} />
    </>
  );
}

const placeLine = (s: BroadcastSnapshot) => [s.race.date, s.race.location].filter(Boolean).join(" · ") || null;

export function BeforeRace({ snapshot: s }: SceneProps) {
  const first = s.nextWave ?? s.waves[0] ?? null;
  const total = s.waves.reduce((n, w) => n + w.total, 0);
  return (
    <Frame s={s} note="Race preview" context={placeLine(s)} testId="tv-before-race">
      <Card
        kicker="Welcome"
        title={s.race.name ?? "Race"}
        big={first?.scheduledStart ?? null}
        sub={first ? `First start · ${waveLabel(first.key)}` : null}
        cats={`${s.waves.length} wave${s.waves.length === 1 ? "" : "s"} · ${s.categories.length} categories · ${total} riders`}
        testId="tv-before-card"
      />
    </Frame>
  );
}

export function ComingUpNext({ snapshot: s }: SceneProps) {
  const w = s.nextWave;
  if (!w) return <BeforeRace snapshot={s} />;
  return (
    <Frame s={s} note="Coming up next" context={placeLine(s)} testId="tv-coming-up">
      <div className={styles.panel} data-testid="tv-next-card">
        <NextWaveCallout race={s.race} wave={w} completed={s.lastFinishedWave && s.lastFinishedWave.key !== w.key ? s.lastFinishedWave : null} clockOffsetMs={s.clockOffsetMs} />
      </div>
    </Frame>
  );
}

/** The wave that just finished: ONLY categories whose result is APPROVED (a provisional result is never presented as one). */
export function WaveResults({ snapshot: s }: SceneProps) {
  const w = s.lastFinishedWave;
  const approved = (w?.categories ?? []).filter((c) => s.approvals.has(c.uuid));
  return (
    <Frame s={s} note="Wave results" context={w ? waveLabel(w.key) : null} testId="tv-wave-results">
      {approved.map((c) => {
        const top = rankRiders(s.ridersByCat.get(categoryKey(c.name, c.subCategory)) ?? []).filter(isFinishedRider).slice(0, 3);
        return (
          <div key={c.uuid} className={styles.heroCard} data-state="idle" data-testid="tv-wave-cat">
            <div className={styles.heroKicker}>Approved</div>
            <div className={styles.heroTitle} dir="auto">{categoryLabel(c)}</div>
            <ol className={`${styles.heroCats} ${styles.waveTop}`}>
              {top.map((r, i) => (
                <li key={r.uuid}>{i + 1}. <span className={styles.listPlate} style={plateStyle(c.color)}>{r.bibNumber ?? "—"}</span> <bdi>{r.firstName} {r.lastName}</bdi></li>
              ))}
            </ol>
          </div>
        );
      })}
    </Frame>
  );
}

const KIND_TEXT = { official: "Official", approved: "Approved", provisional: "Provisional · not yet approved" } as const;

/** One settled category per page: the current classification of its first places, never called a podium. */
export function TopResults({ snapshot: s }: SceneProps) {
  const list = topResultsList(s);
  const page = usePager(list.length, 8_000, list.map((f) => f.category.uuid).join(","));
  const f = list[page];
  if (!f) return <BeforeRace snapshot={s} />;
  const n = s.topN ?? DEFAULT_TOP_N;
  return (
    <Frame s={s} note={`Top ${n} · current classification`} context={categoryLabel(f.category)} testId="tv-top-results">
      <div className={styles.heroCard} data-state="idle" data-testid="tv-top-card">
        <div className={styles.heroKicker}>Top {n} results · {KIND_TEXT[resultKind(s.approvals, f.category.uuid, s.resultsApproval?.status === "approved")]}</div>
        <div className={styles.heroTitle} dir="auto">{categoryLabel(f.category)}</div>
        <ol className={`${styles.heroCats} ${styles.waveTop} ${styles.topList}`} style={f.top.length > 5 ? { columns: 2 } : undefined}>
          {f.top.map((e) => (
            <li key={e.uuid}>{e.position}. <span className={styles.listPlate} style={plateStyle(f.category.color)}>{e.rider.bibNumber ?? "—"}</span> <bdi>{e.rider.firstName} {e.rider.lastName}</bdi></li>
          ))}
        </ol>
      </div>
    </Frame>
  );
}

const eligibleWaveResults = (s: BroadcastSnapshot) => s.phase !== "finished" && !!s.lastFinishedWave && s.lastFinishedWave.categories.some((c) => s.approvals.has(c.uuid));

export const DEFAULT_SCENES: SceneDefinition[] = [
  { id: "beforeRace", eligible: (s) => s.phase === "before", Component: BeforeRace },
  { id: "comingUpNext", eligible: (s) => !!s.nextWave && s.phase !== "finished", Component: ComingUpNext },
  {
    id: "liveStandings",
    eligible: liveOpen,
    Component: ({ snapshot }) => <BroadcastLiveByCategory {...commonOf(snapshot)} panels={competitivePanels(snapshot)} />,
  },
  { id: "topResults", eligible: topResultsEligible, Component: TopResults },
  { id: "waveResults", eligible: eligibleWaveResults, Component: WaveResults },
  {
    id: "finalResults",
    eligible: (s) => s.phase === "finished",
    Component: ({ snapshot: s }) => (
      <BroadcastResults {...commonOf(s)} categories={s.categories} ridersByCat={s.ridersByCat} approvals={s.approvals} resultsApproval={s.resultsApproval} />
    ),
  },
  { id: "raceOverview", eligible: () => true, Component: ({ snapshot }) => <BroadcastRace {...commonOf(snapshot)} /> },
  {
    id: "fallback",
    eligible: () => true,
    Component: ({ snapshot: s }) => (
      <Frame s={s} note="Race" context={null} testId="tv-fallback">
        <Card kicker="Race" title={s.race.name ?? "Race"} sub={placeLine(s)} testId="tv-fallback-card" />
      </Frame>
    ),
  },
];
