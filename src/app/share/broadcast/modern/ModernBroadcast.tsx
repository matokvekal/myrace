/**
 * Modern Race TV. Same feed, snapshot, scheduler, engine, ranking, ticker, advertising and bumpers as Classic; its own
 * shell (header · stage · rundown + QR · ticker — real grid areas, nothing floats over data) and presentation.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { categoryLabel, isFinishedRider, waveLabel } from "../../waves/activeWaves";
import { RaceClock } from "../../waves/raceClock";
import type { ShareTab } from "../../publicRefresh";
import { AdBoundary, AdSlot } from "../../advertising/AdSlot";
import { AdInterlude, useInterlude } from "../../advertising/AdInterlude";
import { useAdCreatives } from "../../advertising/AdvertisingProvider";
import { BumperView, bumperOn } from "../../branding/bumpers";
import { logoUrl, type BroadcastStatus, type BroadcastTag, type ClockSpec } from "../BroadcastHeader";
import { headerStatus, StaleFlag } from "../BroadcastLeaderboard";
import { buildSnapshot, type SnapshotInput } from "../core/snapshot";
import { useBroadcastEngine, useLastGood } from "../core/engine";
import { SceneBoundary } from "../core/SceneBoundary";
import { DEFAULT_SCENES } from "../scenes/Scenes";
import { featuredRiders, profileSource, studioSpotlightOn } from "../../studio/spotlight";
import { useAired, useProtection, useStudio } from "../../studio/context";
import type { BroadcastConfig, BroadcastSnapshot, SceneDefinition, SceneId } from "../core/types";
import { useWindowSize } from "./useWindowSize";
import { planShell, type Shell } from "./shell";
import { scenePages, type ModernPage } from "./pages";
import { LiveCategories, LiveOverall } from "./LiveScene";
import { ResultsColumns } from "./ResultsScene";
import { TopResultsScene } from "./TopResultsScene";
import type { FinishersCard } from "./TopFinishers";
import { useTopAnnouncement } from "../core/useTopAnnouncement";
import { decidedCategories, DEFAULT_TOP_N } from "../model/decided";
import { resultKind } from "../model/results";
import { Preview, Schedule, UpNext } from "./InfoScenes";
import { RiderSpotlight } from "./Spotlight";
import { NO_SPOTLIGHT_CONTENT, type SpotlightSource, type SpotlightSubject } from "./spotlightModel";
import { Sidebar, type RundownStep } from "./Sidebar";
import { ModernTicker } from "./Ticker";
import { modernTicker } from "./tickerItems";
import { StoryContext, type AnimationMode, type Remembered } from "./useRankStory";
import { distinct, PartnerStrip } from "./Partners";
import { modernBumper } from "./Bumper";
import { LogoContext, previewLogo, useTvLogo } from "./logos";
import { STAGE_MS, StageTransition } from "./StageTransition";
import { Card, toDisplayDate, u } from "./parts";
import "./fonts";
import { RESULTS_TAG_TEXT, finishedResultsTag } from "../../results/resultsTag";
import styles from "./modern.module.css";

const SPOTLIGHT_SCENE: SceneDefinition = { id: "riderSpotlight", eligible: () => true, Component: () => null };
/** Eligibility and order are the shared scheduler's; Modern draws the scenes itself. */
const SCENES: SceneDefinition[] = [...DEFAULT_SCENES, SPOTLIGHT_SCENE];

const SCENE_LABEL: Record<SceneId, string> = {
  beforeRace: "Preview",
  comingUpNext: "Up next",
  liveStandings: "Live",
  waveResults: "Wave results",
  finalResults: "Results",
  raceOverview: "Schedule",
  riderSpotlight: "Spotlight",
  topResults: "Top results",
  fallback: "Race",
};

const TAB_SCENE: Record<ShareTab, SceneId> = { live: "liveStandings", results: "finalResults", race: "raceOverview" };

const pageSub = (page: ModernPage): string | null => {
  if (page.kind === "live") return page.panels.map((p) => categoryLabel(p.category)).join(" · ");
  if (page.kind === "results" || page.kind === "waveResults") return page.categories.map(categoryLabel).join(" · ");
  if (page.kind === "schedule") return page.waves.map((w) => waveLabel(w.key)).join(" · ");
  if (page.kind === "overall") return waveLabel(page.wave.key);
  if (page.kind === "top") return categoryLabel(page.fight.category);
  return null;
};

interface HeaderSpec {
  context: string | null;
  tag: BroadcastTag;
  status: BroadcastStatus;
  clock: ClockSpec;
}

/** Header content for the page on air — the same facts and wording as the Classic scenes. */
function headerFor(id: SceneId, page: ModernPage, s: BroadcastSnapshot): HeaderSpec {
  const status = headerStatus(s.freshness, s.phase === "finished", s.activeWaves.length > 0);
  const lead = s.activeWaves[0] ?? null;
  const nextStart: ClockSpec = { kind: "text", label: "Next start", text: s.nextWave?.scheduledStart ?? "" };
  const raceClock: ClockSpec = lead ? { kind: "wave", startedAt: lead.startedAt, finishedAt: null } : nextStart;
  const place = [toDisplayDate(s.race.date), s.race.location].filter(Boolean).join(" · ") || null;
  if (page.kind === "live" || page.kind === "overall") {
    const wave = page.kind === "overall" ? page.wave : lead;
    return {
      context: page.kind === "overall" ? `${waveLabel(page.wave.key)} · overall` : `${s.activeWaves.map((w) => waveLabel(w.key)).join(" · ")} · by category`,
      tag: "live",
      status,
      clock: { kind: "wave", startedAt: wave?.startedAt ?? null, finishedAt: null },
    };
  }
  if (id === "finalResults") {
    const published = page.kind === "results";
    const official = s.resultsApproval?.status === "approved";
    return {
      context: s.phase === "finished" ? "Final results" : published ? "Approved categories · race in progress" : "Results",
      tag: s.phase === "finished" ? finishedResultsTag(s.resultsApproval) : published ? "live" : null,
      status,
      clock: s.phase === "finished" ? { kind: "text", label: "Race", text: "" } : raceClock,
    };
  }
  // The panel itself says provisional or approved.
  if (page.kind === "top") return { context: `Top ${s.topN ?? DEFAULT_TOP_N} results`, tag: null, status, clock: raceClock };
  if (page.kind === "waveResults") return { context: `${waveLabel(page.wave.key)} · approved results`, tag: null, status, clock: raceClock };
  if (id === "riderSpotlight") return { context: "Rider spotlight", tag: s.activeWaves.length ? "provisional" : null, status, clock: s.activeWaves.length ? raceClock : nextStart };
  return { context: place, tag: null, status, clock: raceClock };
}

const STATUS_TEXT: Record<BroadcastStatus, string> = { live: "LIVE", finished: "FINISHED", idle: "", stale: "DATA DELAYED", ended: "UPDATES ENDED" };

function Header({ s, spec }: { s: BroadcastSnapshot; spec: HeaderSpec }) {
  const brand = useTvLogo();
  const [logoFailed, setLogoFailed] = useState(false);
  const logo = logoFailed ? null : logoUrl(s.race.image);
  const { clock } = spec;
  const showClock = clock.kind === "wave" || /\d/.test(clock.text);
  return (
    <header className={styles.header} data-testid="tv-header">
      <div className={styles.brand}>
        <img src={brand.src} data-logo={brand.id} data-testid="tv-brand-logo" alt="" />
        <span>Commissaire</span>
      </div>
      {logo && <img className={styles.raceLogo} src={logo} alt="" onError={() => setLogoFailed(true)} />}
      <div className={styles.titleBlock}>
        <div className={styles.context} data-testid="tv-context"><bdi>{spec.context}</bdi></div>
        <h1 className={styles.title} data-testid="tv-title"><bdi>{s.race.name}</bdi></h1>
      </div>
      <div className={styles.badges}>
        {spec.status !== "idle" && (
          <span className={styles.status} data-status={spec.status} data-testid="tv-status">{STATUS_TEXT[spec.status]}</span>
        )}
        {spec.tag && (
          <span className={styles.tag} data-tag={spec.tag} data-testid="tv-tag">{RESULTS_TAG_TEXT[spec.tag]}</span>
        )}
      </div>
      <AdSlot placement="TV_HEADER" className={styles.headerAd} />
      {showClock && (
        <div className={styles.clockBox}>
          <span className={styles.clockLabel}>{clock.label ?? "Race time"}</span>
          {clock.kind === "wave" ? (
            <RaceClock startedAt={clock.startedAt} finishedAt={clock.finishedAt} offsetMs={s.clockOffsetMs} className={styles.clock} testId="tv-clock" />
          ) : (
            <span className={styles.clock} data-testid="tv-clock" dir="ltr">{clock.text}</span>
          )}
        </div>
      )}
    </header>
  );
}

function Stage({ id, page, s, shell, subject, source }: { id: SceneId; page: ModernPage; s: BroadcastSnapshot; shell: Shell; subject: SpotlightSubject | null; source: SpotlightSource }) {
  const stale = s.freshness !== "fresh";
  const official = s.resultsApproval?.status === "approved";
  const next = s.nextWave;
  const completed = s.lastFinishedWave && s.lastFinishedWave.key !== next?.key ? s.lastFinishedWave : null;

  const finishAll = s.race.leaderFinishAll !== false;
  if (page.kind === "live") return <LiveCategories panels={page.panels} waves={s.activeWaves} leaderFinishAll={finishAll} shell={shell} stale={stale} />;
  if (page.kind === "overall") return <LiveOverall wave={page.wave} categoriesByKey={s.categoriesByKey} leaderFinishAll={finishAll} shell={shell} stale={stale} />;
  if (page.kind === "results") return <ResultsColumns categories={page.categories} ridersByCat={s.ridersByCat} approvals={s.approvals} official={official} shell={shell} />;
  if (page.kind === "waveResults") return <ResultsColumns categories={page.categories} ridersByCat={s.ridersByCat} approvals={s.approvals} official={official} shell={shell} topOnly={3} />;
  if (page.kind === "top") return <TopResultsScene fight={page.fight} topN={s.topN ?? DEFAULT_TOP_N} approvals={s.approvals} official={official} shell={shell} />;
  if (page.kind === "schedule") return <Schedule waves={page.waves} nextKey={next?.key ?? null} shell={shell} />;

  if (id === "riderSpotlight" && subject) return <RiderSpotlight key={subject.entry.uuid} subject={subject} content={source(subject.entry.rider)} shell={shell} />;
  if (id === "finalResults") {
    return s.phase === "finished" ? (
      <Card kicker="Results" title="No finishers to show" />
    ) : (
      <Card kicker="Official results" title="Race in progress" text="Results are published once the race is officially finished. Follow the provisional standings on LIVE." testId="tv-results-pending" />
    );
  }
  if (id === "beforeRace") return <Preview race={s.race} waves={s.waves} categories={s.categories.length} offsetMs={s.clockOffsetMs} shell={shell} />;
  // Up next, and LIVE with no wave on course.
  if ((id === "comingUpNext" || id === "liveStandings") && next && s.phase !== "finished") {
    return <UpNext race={s.race} wave={next} completed={completed} offsetMs={s.clockOffsetMs} shell={shell} />;
  }
  if (id === "liveStandings") {
    const done = s.waves.some((w) => w.riders.some(isFinishedRider));
    return (
      <Card
        kicker="Live standings"
        title="No active wave"
        text={s.phase === "finished" ? "The race is finished." : done ? "Official results will be available after the race is completed." : "Standings appear when a wave starts."}
        testId="tv-no-active-wave"
      />
    );
  }
  return <Card kicker="Race" title={s.race.name ?? "Race"} text={[toDisplayDate(s.race.date), s.race.location].filter(Boolean).join(" · ")} testId="tv-fallback-card" />;
}

export interface ModernBroadcastProps {
  input: SnapshotInput;
  config: BroadcastConfig;
  auto: boolean;
  tab: ShareTab;
  /** Pinned LIVE: the overall board instead of the categories. */
  overall: boolean;
  animation: AnimationMode;
  spotlight: boolean;
  spotlightSource?: SpotlightSource;
  themeVars: React.CSSProperties;
  idle: boolean;
  controls: React.ReactNode;
}

export default function ModernBroadcast({ input, config, auto, tab, overall, animation, spotlight, spotlightSource = NO_SPOTLIGHT_CONTENT, themeVars, idle, controls }: ModernBroadcastProps) {
  const size = useWindowSize();
  const [logo] = useState(previewLogo);
  // The logo strip takes room only while a partner is configured for it.
  const stripAds = useAdCreatives("TV_PARTNER_STRIP");
  const strip = useMemo(() => distinct(stripAds), [stripAds]);
  const shell = useMemo(() => planShell(size.w, size.h, strip.length > 0), [size.w, size.h, strip.length]);
  const fresh = useMemo(() => buildSnapshot(input, Date.now()), [input]);
  const base = useLastGood(fresh);
  const announce = useTopAnnouncement(base, config.dwellMs.topResults, auto);
  const s = useMemo(() => ({ ...base, announce }), [base, announce]);
  const showOverall = !auto && tab === "live" && overall;

  const pagesFor = useCallback((id: SceneId) => scenePages(id, s, shell, { overall: showOverall, priority: auto }), [s, shell, showOverall, auto]);
  // Rider Spotlight: the screen's own setting airs it in every round; Broadcast Studio airs it every N minutes.
  const studio = useStudio();
  const payload = studio.payload;
  const protectedMoment = useProtection(s);
  const fromStudio = studioSpotlightOn(payload);
  const subjects = useMemo(() => featuredRiders(s, payload, spotlight), [s, payload, spotlight]);
  const canSpot = subjects.length > 0 && protectedMoment == null && announce == null;
  const everyMs = (payload?.settings?.spotlightEveryMin ?? 0) * 60_000;
  const spotAiredAt = useRef(Date.now());
  const spotOnAir = useRef(false);
  const due = fromStudio && (spotOnAir.current || Date.now() - spotAiredAt.current >= everyMs);
  const arrange = useCallback(
    (base: SceneId[]): SceneId[] => {
      if (!auto) return [TAB_SCENE[tab]];
      // A category just settled: its TOP N takes the screen once, then the rotation carries on where it was.
      if (announce) return ["topResults"];
      if (studio.force === "spot" && canSpot) return ["riderSpotlight"];
      if (!canSpot || studio.force) return base;
      const at = base.indexOf("liveStandings");
      if (spotlight && at >= 0) return [...base.slice(0, at + 1), "riderSpotlight", ...base.slice(at + 1)];
      // Appended at the end, so the scene on air keeps its place when it joins.
      return due ? [...base, "riderSpotlight"] : base;
    },
    [auto, tab, spotlight, canSpot, due, studio.force, announce],
  );
  const timing = useMemo(
    () => (fromStudio ? { ...config, dwellMs: { ...config.dwellMs, riderSpotlight: payload!.settings!.spotlightSec * 1000 } } : config),
    [config, fromStudio, payload],
  );
  const msFor = (id: SceneId) => (id === "finalResults" || id === "waveResults" || id === "topResults" ? config.motion.resultsPageMs : config.motion.pageMs);
  // A LIVE page with a category on its last lap or finishing stays half as long again.
  const boostOf = (list: ModernPage[], n: number) => {
    const p = list[Math.min(n, list.length - 1)];
    return auto && p.kind === "live" && p.panels.some((x) => x.finishing) ? 1.5 : 1;
  };
  const engine = useBroadcastEngine(s, timing, SCENES, {
    arrange,
    pagesOf: (id, n) => {
      const list = pagesFor(id);
      return { count: list.length, ms: msFor(id), boost: boostOf(list, n) };
    },
  });
  const { current, playlist, index, durationMs, onSceneError } = engine;
  const pages = pagesFor(current);
  const pageNo = Math.min(engine.page, pages.length - 1);
  const page = pages[pageNo];
  const stepKey = `${index}:${current}:${pageNo}`;

  // The rundown is the playlist with every page expanded, in airing order.
  const playlistKey = playlist.join(",");
  const rundown = useMemo(() => {
    const steps: (RundownStep & { index: number; page: number })[] = [];
    (playlistKey.split(",") as SceneId[]).forEach((id, i) => {
      const list = pagesFor(id);
      list.forEach((p, n) =>
        steps.push({ index: i, page: n, key: `${i}:${id}:${n}`, label: list.length > 1 ? `${SCENE_LABEL[id]} ${n + 1}/${list.length}` : SCENE_LABEL[id], sub: pageSub(p) }),
      );
    });
    return steps;
  }, [playlistKey, pagesFor]);
  const activeStep = Math.max(0, rundown.findIndex((r) => r.index === index && r.page === pageNo));

  // Each time the spotlight leaves the air, the next leader is featured.
  const [spotTurn, setSpotTurn] = useState(0);
  const wasSpot = useRef(false);
  useEffect(() => {
    spotOnAir.current = current === "riderSpotlight";
    if (wasSpot.current && current !== "riderSpotlight") {
      spotAiredAt.current = Date.now();
      setSpotTurn((n) => n + 1);
    }
    wasSpot.current = current === "riderSpotlight";
  }, [current]);
  const subject = subjects.length ? subjects[(spotTurn + (studio.turn ?? 0)) % subjects.length] : null;
  const source = useMemo(() => profileSource(payload, spotlightSource), [payload, spotlightSource]);
  const featuredProfile = current === "riderSpotlight" ? (payload?.riders.find((r) => r.riderUuid === subject?.entry.uuid)?.profileId ?? null) : null;
  useAired(featuredProfile, "spotlight");

  const tickerAds = useAdCreatives("TV_TICKER");
  const ticker = useMemo(() => modernTicker(s, config, [...new Set(tickerAds.map((c) => c.text ?? "").filter(Boolean))]), [s, config, tickerAds]);

  // Commercial breaks: automatic mode only, over the stage and rundown; the race header stays.
  const interlude = useInterlude({ phase: s.phase, runningWaves: s.activeWaves.map((w) => w.key).join(","), blocked: protectedMoment != null || announce != null, force: studio.force === "break" });
  const airingAd = auto && interlude.state.stage === "ad" ? (interlude.state.creative?.campaignId ?? null) : null;
  useAired(payload?.ads.some((a) => a.id === airingAd) ? airingAd : null, "break");
  const breakConfig = useMemo(
    () => ({ ...interlude.config, preBumper: modernBumper(interlude.config.preBumper), postBumper: modernBumper(interlude.config.postBumper) }),
    [interlude.config],
  );
  const sting = useSceneSting(auto ? current : null, config);

  // What each category showed last, kept across page rotations so a change is presented when it comes back.
  const memory = useRef(new Map<string, Remembered>());
  const story = useMemo(() => ({ memory: memory.current, mode: animation }), [animation]);
  const lead = s.activeWaves[0] ?? null;
  const facts = lead
    ? [
        { label: "On course", value: String(s.activeWaves.reduce((n, w) => n + w.onCourse, 0)) },
        { label: "Finished", value: String(s.activeWaves.reduce((n, w) => n + w.finished, 0)) },
        ...(s.nextWave?.scheduledStart ? [{ label: "Next start", value: s.nextWave.scheduledStart }] : []),
      ]
    : [
        { label: "Categories", value: String(s.categories.length) },
        { label: "Riders", value: String(s.waves.reduce((n, w) => n + w.total, 0)) },
        ...(s.nextWave?.scheduledStart ? [{ label: "Next start", value: s.nextWave.scheduledStart }] : []),
      ];

  const official = s.resultsApproval?.status === "approved";
  const finishers: FinishersCard[] = decidedCategories(s)
    .map((f) => ({
      key: f.category.uuid,
      label: categoryLabel(f.category),
      color: f.category.color ?? null,
      kind: resultKind(s.approvals, f.category.uuid, official),
      riders: f.top
        .filter((e) => e.position! <= 3 && e.finished)
        .map((e) => ({ uuid: e.uuid, position: e.position!, bib: e.rider.bibNumber ?? null, first: e.rider.firstName ?? "", last: e.rider.lastName ?? "" })),
    }))
    .filter((c) => c.riders.length > 0);

  const at = s.updatedAt ? new Date(s.updatedAt).toLocaleTimeString() : "—";
  const rootStyle = {
    ...themeVars,
    "--u": `${shell.scale}px`,
    "--header": u(shell.header),
    "--strip-h": u(shell.strip),
    "--ticker-h": u(shell.ticker),
    "--side": u(shell.sidebar),
    "--gap": u(shell.gap),
    "--page-ms": `${config.motion.pageTransitionMs}ms`,
    "--stage-ms": `${STAGE_MS}ms`,
    "--flip-ms": `${config.motion.tickerFlipMs}ms`,
    "--wipe-ms": `${config.motion.bumperWipeMs}ms`,
  } as React.CSSProperties;

  return (
    <LogoContext.Provider value={logo}>
      <div
        className={styles.root}
        style={rootStyle}
        data-testid="tv-view"
        dir="ltr"
        data-layout="modern"
        data-tier={shell.tier}
        data-theme={config.theme}
        data-animation={animation}
        data-tab={auto ? "auto" : tab}
        data-freshness={s.freshness}
        data-motion={config.motion.pageTransitionMs ? "on" : "off"}
        data-idle={idle ? "true" : undefined}
      >
        <Header s={s} spec={headerFor(current, page, s)} />
        <main className={styles.stage} data-testid={auto ? "tv-auto" : "tv-stage"} data-scene={current} data-page={pageNo + 1} data-pages={pages.length}>
          {s.freshness !== "fresh" && s.phase !== "finished" && <StaleFlag freshness={s.freshness} updatedAt={s.updatedAt} />}
          {/* Keyed by what is on screen, never by the playlist position: new data must not restart a transition. */}
          <StageTransition viewKey={`${current}:${pageNo}`} scene={current} ms={config.motion.pageTransitionMs ? STAGE_MS : 0}>
            <SceneBoundary sceneId={current} onError={onSceneError}>
              <StoryContext.Provider value={story}>
                <Stage id={current} page={page} s={s} shell={shell} subject={subject} source={source} />
              </StoryContext.Provider>
            </SceneBoundary>
          </StageTransition>
        </main>
        <Sidebar steps={rundown} active={activeStep} durationMs={durationMs} timerKey={stepKey} rotating={playlist.length > 1 || pages.length > 1} shell={shell} facts={facts} finishers={finishers} />
        <div className={styles.stripArea}>
          <PartnerStrip items={strip} />
        </div>
        <AdBoundary>
          <ModernTicker
            items={ticker}
            pxPerSec={config.ticker.speedPxPerSec}
            right={s.freshness === "fresh" || s.phase === "finished" ? `Updated ${at}` : `Data delayed · ${at}`}
          />
          {sting && <BumperView key={sting.key} spec={sting.spec} onError={() => undefined} />}
          {auto && <AdInterlude {...interlude} config={breakConfig} />}
        </AdBoundary>
        {controls}
      </div>
    </LogoContext.Provider>
  );
}

/** Commissaire sting on a scene change (config.sceneSting; off by default). Never during the first scene. */
function useSceneSting(sceneId: SceneId | null, config: BroadcastConfig) {
  const [shown, setShown] = useState<{ key: string; spec: NonNullable<BroadcastConfig["sceneSting"]> } | null>(null);
  const first = useRef(true);
  const spec = config.sceneSting;
  useEffect(() => {
    if (!sceneId) return;
    if (first.current) {
      first.current = false;
      return;
    }
    if (!bumperOn(spec)) return;
    setShown({ key: `${sceneId}-${Date.now()}`, spec: modernBumper(spec)! });
    const t = setTimeout(() => setShown(null), spec.durationMs);
    return () => clearTimeout(t);
  }, [sceneId, spec]);
  return shown;
}
