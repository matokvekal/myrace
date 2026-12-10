/**
 * Race TV settings of THIS screen: layout, theme (independent of each other), pace, transitions, Rider Spotlight.
 * A parameter in the TV link wins (TVs that forget storage); then what was chosen on this device; then Classic.
 */
import { resolveTheme } from "./core/themes";
import { withConfig } from "./core/config";
import type { BroadcastConfig } from "./core/types";
import { normalizeDesign, type DesignId } from "@/components/design/DesignIconPicker";
import { DEFAULT_TOP_N, MAX_TOP_N, MIN_TOP_N } from "./model/decided";

export type LayoutId = "classic" | "modern";
export type Pace = "relaxed" | "normal" | "brisk";
/** Ranking presentation of Modern TV. */
export type AnimationSetting = "static" | "smooth" | "dynamic";
const ANIMATIONS: AnimationSetting[] = ["static", "smooth", "dynamic"];

export interface TvSettings {
  layout: LayoutId;
  theme: string;
  /** Graphic design (TASK-024): independent of layout, colour theme and AUTO. "current" = no design overlay. */
  design: DesignId;
  animation: AnimationSetting;
  pace: Pace;
  transitions: boolean;
  spotlight: boolean;
  /** Places a category is fought for; once settled it leaves the automatic LIVE rotation. */
  topN: number;
}

export const TV_SETTINGS_KEY = "commissaire.tvSettings.v1";
export const DEFAULT_TV_SETTINGS: TvSettings = { layout: "classic", theme: "default", design: "current", animation: "smooth", pace: "normal", transitions: true, spotlight: false, topN: DEFAULT_TOP_N };
export const PACE_FACTOR: Record<Pace, number> = { relaxed: 1.5, normal: 1, brisk: 0.75 };

export function loadStoredSettings(): Partial<TvSettings> {
  try {
    const raw = JSON.parse(localStorage.getItem(TV_SETTINGS_KEY) ?? "{}");
    return raw && typeof raw === "object" ? raw : {};
  } catch {
    return {};
  }
}

export function storeSettings(patch: Partial<TvSettings>) {
  try {
    localStorage.setItem(TV_SETTINGS_KEY, JSON.stringify({ ...loadStoredSettings(), ...patch }));
  } catch {
    /* private mode / full storage: the choice lasts for this visit */
  }
}

export interface TvLinkParams {
  layout?: string | null;
  theme?: string | null;
  design?: string | null;
  animation?: string | null;
  spotlight?: string | null;
  top?: string | null;
}

const topNOf = (v: unknown) => (Number.isInteger(Number(v)) && Number(v) >= MIN_TOP_N && Number(v) <= MAX_TOP_N ? Number(v) : null);

export function resolveSettings(link: TvLinkParams, stored: Partial<TvSettings> = {}): TvSettings {
  const layout = (link.layout ?? stored.layout) === "modern" ? "modern" : "classic";
  const pace = stored.pace && stored.pace in PACE_FACTOR ? stored.pace : "normal";
  return {
    layout,
    theme: resolveTheme(link.theme ?? stored.theme).id,
    design: normalizeDesign(link.design) ?? normalizeDesign(stored.design) ?? "current",
    animation: ANIMATIONS.find((a) => a === link.animation) ?? ANIMATIONS.find((a) => a === stored.animation) ?? "smooth",
    pace,
    transitions: stored.transitions !== false,
    spotlight: link.spotlight ? link.spotlight !== "off" : stored.spotlight === true,
    topN: topNOf(link.top) ?? topNOf(stored.topN) ?? DEFAULT_TOP_N,
  };
}

/** The broadcast configuration for these settings. `speed` is the preview speed-up of the TV link (1..30). */
export function configFor(s: Pick<TvSettings, "theme" | "pace" | "transitions">, speed = 1): BroadcastConfig {
  const base = withConfig({ theme: s.theme });
  const factor = PACE_FACTOR[s.pace] / speed;
  const scale = <T extends Record<string, number>>(o: T, min: number): T => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, Math.max(min, Math.round(v * factor))])) as T;
  const { pageMs, resultsPageMs, tickerItemMs, ...transitions } = base.motion;
  return withConfig({
    theme: s.theme,
    dwellMs: factor === 1 ? base.dwellMs : scale(base.dwellMs, 300),
    transitionMs: s.transitions ? Math.round(base.transitionMs / speed) : 0,
    motion: {
      ...scale({ pageMs, resultsPageMs, tickerItemMs }, 300),
      ...(s.transitions ? transitions : { pageTransitionMs: 0, tickerFlipMs: 0, bumperWipeMs: 0 }),
    },
  });
}
