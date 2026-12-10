/**
 * Race TV core types. The broadcast is built from ONE immutable snapshot of the public feed, a list of replaceable
 * scenes, and a configuration: nothing here computes a race result or a ranking (the scenes reach the existing
 * ranking rules through the snapshot's data only). See docs/race-tv/ARCHITECTURE.md.
 */
import type { ComponentType } from "react";
import type { SharedCategory, SharedRace } from "../../../../shared/race/state";
import type { CategoryApprovalView, ResultsApprovalView } from "../../../../shared/race/approval";
import type { FeedFreshness } from "../../feedStatus";
import type { PublicRider } from "../../usePublicRaceFeed";
import type { WaveSummary } from "../../waves/activeWaves";
import type { BumperSpec } from "../../branding/types";

export type SceneId = "beforeRace" | "comingUpNext" | "liveStandings" | "waveResults" | "finalResults" | "raceOverview" | "riderSpotlight" | "topResults" | "fallback";

/** Where the race stands: nothing started, a wave on course, between waves, or finished (Finish Race). */
export type BroadcastPhase = "before" | "running" | "between" | "finished";

export interface BroadcastSnapshot {
  race: Partial<SharedRace>;
  phase: BroadcastPhase;
  waves: WaveSummary[];
  activeWaves: WaveSummary[];
  nextWave: WaveSummary | null;
  /** The wave that finished most recently (any phase), or null. */
  lastFinishedWave: WaveSummary | null;
  categories: SharedCategory[];
  categoriesByKey: Map<string, SharedCategory>;
  ridersByCat: Map<string, PublicRider[]>;
  approvals: Map<string, CategoryApprovalView>;
  resultsApproval: ResultsApprovalView | null;
  clockOffsetMs: number;
  freshness: FeedFreshness;
  updatedAt: number | null;
  /** Places that decide whether a category is still a fight (model/decided.ts); default 5. */
  topN?: number;
  /** Automatic mode: the category whose TOP N presentation is on air. */
  announce?: string | null;
  /** Epoch ms the snapshot was taken at. */
  now: number;
}

export interface SceneProps {
  snapshot: BroadcastSnapshot;
}

export interface SceneDefinition {
  id: SceneId;
  /** May this scene air now? */
  eligible: (s: BroadcastSnapshot) => boolean;
  Component: ComponentType<SceneProps>;
}

export interface TickerItem {
  id: string;
  text: string;
}

/**
 * One sponsor item of a legacy `slots` entry. Static assets only: a path under public/ or an https URL.
 * The shared advertising module (share/advertising, `Creative`) is the model for new work.
 */
export interface SponsorItem {
  kind: "image" | "video" | "text" | "logo";
  src?: string;
  alt?: string;
  text?: string;
  /** How long it stays before the next one (default: the slot's rotation). */
  durationMs?: number;
}

export type SlotPosition = "footer-right";

export interface SlotConfig {
  id: string;
  position: SlotPosition;
  items: SponsorItem[];
  rotationMs: number;
}

export interface MotionConfig {
  pageMs: number;
  resultsPageMs: number;
  pageTransitionMs: number;
  tickerItemMs: number;
  tickerFlipMs: number;
  bumperWipeMs: number;
}

export interface BroadcastConfig {
  /** How long each scene airs (ms). */
  dwellMs: Record<SceneId, number>;
  /** Scenes switched off (default: all on). */
  disabled: SceneId[];
  /** Cross-fade between scenes. */
  transitionMs: number;
  ticker: { enabled: boolean; /** Extra fixed messages, e.g. a thank-you or a safety note. */ messages: string[]; speedPxPerSec: number };
  slots: SlotConfig[];
  /** Commissaire scene-transition sting (branding/), off by default. */
  sceneSting: BumperSpec | null;
  /** Durations of the Modern layout's paging and transitions (ms). Classic keeps its own constants. */
  motion: MotionConfig;
  /** Id of the visual theme (themes/index.ts). */
  theme: string;
}
