/**
 * TV broadcast mode (public page 2.0) — `/share/:token?view=tv[&tab=race|results|live]`.
 * A dedicated full-screen 16:9 presentation (1080p → 4K: every size is in em of a font
 * derived from the screen), not an enlarged phone page. Same feed, same rules:
 * waves (activeWaves.ts), LIVE ranking (liveRanking.ts), RESULTS order (officialOrder.ts).
 *
 * Unattended: no scrolling, pages rotate on their own, the screen is kept awake, stale data
 * is flagged. Controls (tabs, fullscreen, exit) appear only on pointer/keyboard use;
 * Escape (outside fullscreen) leaves TV mode.
 */
import React, { lazy, Suspense, useEffect, useMemo, useState } from "react";
import { Maximize, Minimize, Settings, X } from "lucide-react";
import type { SharedCategory, SharedRace } from "../../../shared/race/state";
import type { CategoryApprovalView, ResultsApprovalView } from "../../../shared/race/approval";
import type { PublicRider } from "../usePublicRaceFeed";
import type { ShareTab } from "../publicRefresh";
import type { WaveSummary } from "../waves/activeWaves";
import type { FeedFreshness } from "../feedStatus";
import { BroadcastLive } from "./BroadcastLeaderboard";
import { BroadcastLiveByCategory } from "./BroadcastLiveByCategory";
import { BroadcastRace } from "./BroadcastRace";
import { BroadcastResults } from "./BroadcastResults";
import { useRecentActivity, useWakeLock } from "./useBroadcast";
import { AutoBroadcast } from "./core/AutoBroadcast";
import { themeStyle } from "./core/themes";
import DesignIconPicker from "@/components/design/DesignIconPicker";
import "./tvDesigns.css";
import { configFor, loadStoredSettings, resolveSettings, storeSettings, type TvLinkParams, type TvSettings } from "./settings";
import { TvSettingsPanel } from "./TvSettingsPanel";
import type { SpotlightSource } from "./modern/spotlightModel";
import { ShareQr } from "../ShareQr";
import qrStyles from "../shareQr.module.css";
import { AdSlot } from "../advertising/AdSlot";
import styles from "./broadcast.module.css";
import { StudioContext, type StudioView } from "../studio/context";
import { hasOverallClassification } from "./model/overall";

// Modern (with its fonts and logo) loads only when chosen: Classic stays as light as before.
const ModernBroadcast = lazy(() => import("./modern/ModernBroadcast"));

/** Browser fullscreen — only works from a user gesture (a click); failures are ignored. */
export function enterFullscreen() {
  const el = document.documentElement as HTMLElement & { requestFullscreen?: () => Promise<void> };
  if (!document.fullscreenElement && el.requestFullscreen) void el.requestFullscreen().catch(() => undefined);
}
function exitFullscreen() {
  if (document.fullscreenElement && document.exitFullscreen) void document.exitFullscreen().catch(() => undefined);
}

const TABS: { key: ShareTab; label: string }[] = [
  { key: "race", label: "Race" },
  { key: "results", label: "Results" },
  { key: "live", label: "Live" },
];

export function BroadcastView(props: {
  race: Partial<SharedRace>;
  tab: ShareTab;
  waves: WaveSummary[];
  categories: SharedCategory[];
  ridersByCat: Map<string, PublicRider[]>;
  categoriesByKey: Map<string, SharedCategory>;
  approvals: Map<string, CategoryApprovalView>;
  /** 1.2.1: valid race-wide approval → OFFICIAL; null → PROVISIONAL. */
  resultsApproval: ResultsApprovalView | null;
  clockOffsetMs: number;
  freshness: FeedFreshness;
  updatedAt: number | null;
  /** Race TV rotates its scenes by itself (default when the link names no tab); picking a tab switches to that one view. */
  auto?: boolean;
  /** Theme id (`theme=` in the TV link); unknown or missing = the default look. */
  theme?: string | null;
  /** `layout=classic|modern` in the TV link; missing = this screen's setting, else Classic. */
  layout?: string | null;
  /** `spotlight=on|off|demo` in the TV link (demo: development builds only). */
  spotlight?: string | null;
  /** `animation=static|smooth|dynamic` in the TV link (Modern). */
  animation?: string | null;
  /** `top=3..10` in the TV link: places a category is fought for (default 5). */
  top?: string | null;
  /** A setting chosen on screen: keep the link in step (replace, no history entry). */
  onLinkParam?: (key: string, value: string | null) => void;
  /** Preview speed-up of the scene timings (`tvspeed=` in the link, 1..30). Default 1. */
  speed?: number;
  onSelectTab: (t: ShareTab) => void;
  onExit: () => void;
  /** Broadcast Studio content for this screen (nothing = as before). */
  studio?: StudioView;
}) {
  const { race, tab, onExit } = props;
  const [autoMode, setAutoMode] = useState(!!props.auto);
  // LIVE on TV: by category (default; spectators follow their own category) or the overall board.
  // Overall exists only for race formats with an overall classification (never for cross-country).
  const overallAllowed = hasOverallClassification(race);
  const [chosenView, setLiveView] = useState<"category" | "overall">("category");
  const liveView = overallAllowed ? chosenView : "category";
  const onSelectTab = (t: ShareTab) => {
    setAutoMode(false);
    props.onSelectTab(t);
  };
  const [stored, setStored] = useState(loadStoredSettings);
  // `design=` in the TV link (TVs that forget storage). A tap on a design icon updates the link, so it keeps winning.
  const [linkDesign, setLinkDesign] = useState<string | null>(() => (typeof window === "undefined" ? null : new URLSearchParams(window.location.search).get("design")));
  const link: TvLinkParams = { layout: props.layout, theme: props.theme, design: linkDesign, spotlight: props.spotlight, animation: props.animation, top: props.top };
  const settings = resolveSettings(link, stored);
  const snapshotInput = useMemo(
    () => ({
      topN: settings.topN,
      race: props.race,
      waves: props.waves,
      categories: props.categories,
      ridersByCat: props.ridersByCat,
      categoriesByKey: props.categoriesByKey,
      approvals: props.approvals,
      resultsApproval: props.resultsApproval,
      clockOffsetMs: props.clockOffsetMs,
      freshness: props.freshness,
      updatedAt: props.updatedAt,
    }),
    [props.race, props.waves, props.categories, props.ridersByCat, props.categoriesByKey, props.approvals, props.resultsApproval, props.clockOffsetMs, props.freshness, props.updatedAt, settings.topN],
  );
  // Settings of this screen. What the link names wins; a change on screen updates both.
  const [settingsOpen, setSettingsOpen] = useState(false);
  const changeSettings = (patch: Partial<TvSettings>) => {
    storeSettings(patch);
    setStored((s) => ({ ...s, ...patch }));
    if (patch.design && linkDesign) {
      setLinkDesign(patch.design);
      const url = new URL(window.location.href);
      url.searchParams.set("design", patch.design);
      window.history.replaceState(window.history.state, "", url);
    }
    if (patch.layout && props.layout) props.onLinkParam?.("layout", patch.layout);
    if (patch.theme && props.theme) props.onLinkParam?.("theme", patch.theme);
    if (patch.animation && props.animation) props.onLinkParam?.("animation", patch.animation);
    if (patch.topN && props.top) props.onLinkParam?.("top", String(patch.topN));
    if (patch.spotlight !== undefined && props.spotlight) props.onLinkParam?.("spotlight", null);
  };
  const speed = Math.min(30, Math.max(1, Number(props.speed) || 1));
  const config = useMemo(
    () => configFor({ theme: settings.theme, pace: settings.pace, transitions: settings.transitions }, speed),
    [settings.theme, settings.pace, settings.transitions, speed],
  );
  // The design is named on <html> for the design stylesheet (tvDesigns.css); AUTO, layout and the colour theme are untouched.
  useEffect(() => {
    document.documentElement.setAttribute("data-tv-design", settings.design);
    return () => document.documentElement.removeAttribute("data-tv-design");
  }, [settings.design]);
  const spotlightSource = useSpotlightSource(props.spotlight);
  const active = useRecentActivity();
  useWakeLock(true);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !document.fullscreenElement) onExit();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onExit]);

  const common = {
    race,
    waves: props.waves,
    categoriesByKey: props.categoriesByKey,
    clockOffsetMs: props.clockOffsetMs,
    freshness: props.freshness,
    updatedAt: props.updatedAt,
    raceFinished: race.status === "finished",
  };
  const fullscreen = typeof document !== "undefined" && !!document.fullscreenElement;

  const controls = (
    <>
      {settingsOpen && <TvSettingsPanel settings={settings} onChange={changeSettings} onClose={() => setSettingsOpen(false)} />}
      <nav className={styles.controls} data-visible={active || settingsOpen ? "true" : undefined} aria-label="Broadcast controls">
        <button type="button" aria-pressed={autoMode} onClick={() => setAutoMode(true)} data-testid="tv-tab-auto">
          Auto
        </button>
        <DesignIconPicker value={settings.design} onChange={(design) => changeSettings({ design })} testIdPrefix="tv-design" groupLabel="TV design" />
        {TABS.map((t) => (
          <button key={t.key} type="button" aria-pressed={!autoMode && tab === t.key} onClick={() => onSelectTab(t.key)} data-testid={`tv-tab-${t.key}`}>
            {t.label}
          </button>
        ))}
        {!autoMode && tab === "live" && overallAllowed && (
          <button type="button" onClick={() => setLiveView((v) => (v === "category" ? "overall" : "category"))} data-testid="tv-live-view">
            {liveView === "category" ? "Overall" : "By category"}
          </button>
        )}
        <button type="button" aria-expanded={settingsOpen} aria-label="TV settings" onClick={() => setSettingsOpen((v) => !v)} data-testid="tv-settings-btn">
          <Settings size={16} aria-hidden="true" />
        </button>
        <button type="button" onClick={() => (document.fullscreenElement ? exitFullscreen() : enterFullscreen())} aria-label={fullscreen ? "Exit full screen" : "Full screen"} data-testid="tv-fullscreen">
          {fullscreen ? <Minimize size={16} aria-hidden="true" /> : <Maximize size={16} aria-hidden="true" />}
        </button>
        <button
          type="button"
          onClick={() => {
            exitFullscreen();
            onExit();
          }}
          aria-label="Exit TV mode"
          data-testid="tv-exit"
        >
          <X size={16} aria-hidden="true" /> Exit
        </button>
      </nav>
    </>
  );

  const classic = (
    <div className={styles.tv} dir="ltr" data-testid="tv-view" data-layout="classic" data-tab={autoMode ? "auto" : tab} data-freshness={props.freshness} data-idle={active ? undefined : "true"} data-theme={config.theme} style={themeStyle(config.theme)}>
      {autoMode ? (
        <AutoBroadcast input={snapshotInput} config={config} />
      ) : tab === "live" ? (
        liveView === "category" ? <BroadcastLiveByCategory {...common} /> : <BroadcastLive {...common} />
      ) : tab === "results" ? (
        <BroadcastResults {...common} categories={props.categories} ridersByCat={props.ridersByCat} approvals={props.approvals} resultsApproval={props.resultsApproval} />
      ) : (
        <BroadcastRace {...common} />
      )}
      <div className={qrStyles.tvBadge} data-testid="tv-qr">
        <ShareQr size={112} />
        <span className={qrStyles.tvText}>
          Scan to follow
          <small>on your phone</small>
        </span>
      </div>
      {/* TV_SIDE sponsor, every TV view; nothing (no space) when advertising is off. */}
      <AdSlot placement="TV_SIDE" className={styles.sponsor} />
      {controls}
    </div>
  );

  const studio = props.studio ?? NO_STUDIO;
  if (settings.layout !== "modern") return <StudioContext.Provider value={studio}>{classic}</StudioContext.Provider>;
  return (
    <StudioContext.Provider value={studio}>
    <Suspense fallback={<div className={styles.tv} data-testid="tv-loading" style={themeStyle(config.theme)} />}>
      <ModernBroadcast
        input={snapshotInput}
        config={config}
        auto={autoMode}
        tab={tab}
        overall={liveView === "overall"}
        animation={settings.animation}
        spotlight={settings.spotlight}
        spotlightSource={spotlightSource}
        themeVars={themeStyle(config.theme, "modern")}
        idle={!active && !settingsOpen}
        controls={controls}
      />
    </Suspense>
    </StudioContext.Provider>
  );
}

const NO_STUDIO: StudioView = { payload: null };

/** Rider Spotlight content: none (no data source yet). Sample content in development with `spotlight=demo` only. */
function useSpotlightSource(param: string | null | undefined): SpotlightSource | undefined {
  const [source, setSource] = useState<SpotlightSource | undefined>(undefined);
  useEffect(() => {
    if (import.meta.env.DEV && param === "demo") {
      void import("./modern/spotlightDemo").then((m) => setSource(() => m.demoSpotlightSource));
    }
  }, [param]);
  return source;
}
