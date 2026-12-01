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
import React, { useEffect, useMemo, useState } from "react";
import { Maximize, Minimize, X } from "lucide-react";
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
import { withConfig } from "./core/config";
import { themeStyle, resolveTheme } from "./core/themes";
import { ShareQr } from "../ShareQr";
import qrStyles from "../shareQr.module.css";
import { AdSlot } from "../advertising/AdSlot";
import styles from "./broadcast.module.css";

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
  /** Preview speed-up of the scene timings (`tvspeed=` in the link, 1..30). Default 1. */
  speed?: number;
  onSelectTab: (t: ShareTab) => void;
  onExit: () => void;
}) {
  const { race, tab, onExit } = props;
  const [autoMode, setAutoMode] = useState(!!props.auto);
  // LIVE on TV: by category (default; spectators follow their own category) or the overall board.
  const [liveView, setLiveView] = useState<"category" | "overall">("category");
  const onSelectTab = (t: ShareTab) => {
    setAutoMode(false);
    props.onSelectTab(t);
  };
  const snapshotInput = useMemo(
    () => ({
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
    [props.race, props.waves, props.categories, props.ridersByCat, props.categoriesByKey, props.approvals, props.resultsApproval, props.clockOffsetMs, props.freshness, props.updatedAt],
  );
  const theme = resolveTheme(props.theme);
  const speed = Math.min(30, Math.max(1, Number(props.speed) || 1));
  const config = useMemo(() => {
    const base = withConfig({ theme: theme.id });
    if (speed === 1) return base;
    const dwellMs = Object.fromEntries(Object.entries(base.dwellMs).map(([k, v]) => [k, Math.max(300, Math.round(v / speed))])) as typeof base.dwellMs;
    return withConfig({ theme: theme.id, dwellMs, transitionMs: Math.round(base.transitionMs / speed) });
  }, [theme.id, speed]);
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

  return (
    <div className={styles.tv} data-testid="tv-view" data-tab={autoMode ? "auto" : tab} data-freshness={props.freshness} data-idle={active ? undefined : "true"} data-theme={theme.id} style={themeStyle(theme.id)}>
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
      <nav className={styles.controls} data-visible={active ? "true" : undefined} aria-label="Broadcast controls">
        <button type="button" aria-pressed={autoMode} onClick={() => setAutoMode(true)} data-testid="tv-tab-auto">
          Auto
        </button>
        {TABS.map((t) => (
          <button key={t.key} type="button" aria-pressed={!autoMode && tab === t.key} onClick={() => onSelectTab(t.key)} data-testid={`tv-tab-${t.key}`}>
            {t.label}
          </button>
        ))}
        {!autoMode && tab === "live" && (
          <button type="button" onClick={() => setLiveView((v) => (v === "category" ? "overall" : "category"))} data-testid="tv-live-view">
            {liveView === "category" ? "Overall" : "By category"}
          </button>
        )}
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
    </div>
  );
}
