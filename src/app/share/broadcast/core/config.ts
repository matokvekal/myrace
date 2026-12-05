import { DEFAULT_SCENE_STING } from "../../branding/bumpers";
import type { BroadcastConfig } from "./types";

/**
 * The default broadcast: timings, scenes, ticker and sponsor slots in ONE place. A different look or rhythm is a
 * different config (and, for a full redesign, a different theme / scene views), never a change in the race code.
 * Sponsor slots start EMPTY: nothing is shown (and no space is taken) until items are configured.
 */
export const DEFAULT_BROADCAST_CONFIG: BroadcastConfig = {
  dwellMs: {
    beforeRace: 15_000,
    comingUpNext: 12_000,
    liveStandings: 25_000,
    waveResults: 15_000,
    finalResults: 25_000,
    raceOverview: 12_000,
    riderSpotlight: 10_000,
    topResults: 10_000,
    fallback: 10_000,
  },
  disabled: [],
  transitionMs: 600,
  ticker: { enabled: true, messages: [], speedPxPerSec: 90 },
  slots: [],
  sceneSting: DEFAULT_SCENE_STING,
  motion: { pageMs: 10_000, resultsPageMs: 8_000, pageTransitionMs: 350, tickerItemMs: 6_000, tickerFlipMs: 300, bumperWipeMs: 900 },
  theme: "default",
};

/** A config with some values replaced (nested records merged), for tests and future per-race configuration. */
export function withConfig(
  over: Partial<Omit<BroadcastConfig, "dwellMs" | "ticker" | "motion">> & {
    dwellMs?: Partial<BroadcastConfig["dwellMs"]>;
    ticker?: Partial<BroadcastConfig["ticker"]>;
    motion?: Partial<BroadcastConfig["motion"]>;
  } = {},
): BroadcastConfig {
  return {
    ...DEFAULT_BROADCAST_CONFIG,
    ...over,
    dwellMs: { ...DEFAULT_BROADCAST_CONFIG.dwellMs, ...(over.dwellMs ?? {}) },
    ticker: { ...DEFAULT_BROADCAST_CONFIG.ticker, ...(over.ticker ?? {}) },
    motion: { ...DEFAULT_BROADCAST_CONFIG.motion, ...(over.motion ?? {}) },
  };
}
