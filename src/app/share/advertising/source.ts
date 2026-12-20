import { DEFAULT_POST_AD_BUMPER, DEFAULT_PRE_AD_BUMPER } from "../branding/bumpers";
import type { AdContext, AdvertisingConfig, InterludeConfig } from "./types";

/** Commercial-break defaults (used once advertising is enabled and a fullscreen campaign exists). */
export const DEFAULT_INTERLUDE: InterludeConfig = {
  enabled: true,
  intervalMs: 120_000,
  adDurationMs: 10_000,
  maxDurationMs: 20_000,
  preloadTimeoutMs: 4_000,
  fullscreenPhases: ["before", "between", "finished"],
  preBumper: DEFAULT_PRE_AD_BUMPER,
  postBumper: DEFAULT_POST_AD_BUMPER,
  enterMs: 400,
  exitMs: 300,
};

/** The default everywhere: advertising OFF, nothing configured — the screens look exactly as without ads. */
export const ADVERTISING_DISABLED: AdvertisingConfig = {
  enabled: false,
  disabledPlacements: [],
  rotationMs: 8_000,
  campaigns: [],
  interlude: DEFAULT_INTERLUDE,
};

/**
 * Where the advertising configuration comes from. Today: a static config (disabled) or, in development only,
 * the `?ads=demo` sample. Tomorrow: the Admin Advertising Manager (e.g. a public read endpoint) — implemented
 * as another source, with NO change to any screen.
 */
export interface AdvertisingSource {
  id: string;
  load(ctx: Pick<AdContext, "raceUuid">): Promise<AdvertisingConfig>;
}

export const staticSource = (config: AdvertisingConfig, id = "static"): AdvertisingSource => ({ id, load: async () => config });

export const DISABLED_SOURCE = staticSource(ADVERTISING_DISABLED, "disabled");

/**
 * The source for this page. `?ads=demo` works ONLY in development builds: `import.meta.env.DEV` is a
 * build-time constant, so the demo module is not even included in production bundles.
 */
export function resolveAdvertisingSource(search: string): AdvertisingSource {
  if (import.meta.env.DEV && new URLSearchParams(search).get("ads") === "demo") {
    return { id: "dev-demo", load: () => import("./devDemo").then((m) => m.demoAdvertisingConfig()) };
  }
  return DISABLED_SOURCE;
}
