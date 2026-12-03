/**
 * DEVELOPMENT-ONLY sample advertising (`?ads=demo` in `npm run dev`). Loaded only through
 * `resolveAdvertisingSource`, behind `import.meta.env.DEV`, so production builds never contain it.
 * Every advertiser here is fictional; assets are Commissaire's own files in public/.
 */
import { DEFAULT_POST_AD_BUMPER, DEFAULT_PRE_AD_BUMPER } from "../branding/bumpers";
import { ADVERTISING_DISABLED } from "./source";
import type { AdvertisingConfig } from "./types";

const asset = (p: string) => `${import.meta.env.BASE_URL}${p}`;

export function demoAdvertisingConfig(): AdvertisingConfig {
  return {
    ...ADVERTISING_DISABLED,
    enabled: true,
    rotationMs: 4_000,
    interlude: {
      ...ADVERTISING_DISABLED.interlude,
      intervalMs: 30_000, // a break every 30 s of broadcast (demo only)
      adDurationMs: 6_000,
      maxDurationMs: 15_000,
      preBumper: { ...DEFAULT_PRE_AD_BUMPER },
      postBumper: { ...DEFAULT_POST_AD_BUMPER },
    },
    campaigns: [
      // Quiet partners of Modern TV (strip above the ticker; one at a time in the sidebar).
      ...(["federation", "club", "organizer"] as const).map((partnerType) => ({
        id: `demo-${partnerType}`,
        advertiser: `Demo ${partnerType}`,
        partnerType,
        scope: { kind: "global" as const },
        placements: ["TV_PARTNER_STRIP" as const, "TV_SIDE" as const],
        priority: 1,
        creatives: [{ id: `${partnerType}-name`, kind: "text" as const, text: `Demo ${partnerType === "federation" ? "Cycling Federation" : partnerType === "club" ? "Cycling Club" : "Race Organizer"}`, surface: "tv" as const }],
      })),
      {
        id: "demo-alpha",
        advertiser: "Demo Sponsor Alpha",
        scope: { kind: "global" },
        placements: ["TV_HEADER", "TV_SIDE", "TV_TICKER", "TV_FULLSCREEN", "TV_RESULTS_SPONSOR", "MOBILE_TOP", "MOBILE_INLINE", "MOBILE_BOTTOM"],
        priority: 1,
        weight: 2,
        creatives: [
          { id: "alpha-logo", kind: "logo", src: asset("logo.png"), alt: "Demo Sponsor Alpha", text: "Demo Sponsor Alpha", surface: "tv" },
          { id: "alpha-ticker", kind: "text", text: "Demo Sponsor Alpha · proud partner of this race", surface: "tv" },
          { id: "alpha-full", kind: "image", src: asset("logo.png"), alt: "Demo Sponsor Alpha", text: "Demo Sponsor Alpha", durationMs: 6_000, surface: "tv", animation: "zoom" },
          { id: "alpha-mobile", kind: "logo", src: asset("logo.png"), alt: "Demo Sponsor Alpha", text: "Demo Sponsor Alpha", surface: "mobile" },
        ],
      },
      {
        id: "demo-beta",
        advertiser: "Demo Sponsor Beta",
        scope: { kind: "global" },
        placements: ["TV_SIDE", "TV_TICKER", "TV_FULLSCREEN", "MOBILE_INLINE", "MOBILE_BOTTOM"],
        // Race-state restriction demo: never during a running wave (fullscreen also obeys the interlude policy).
        allowedPhases: ["before", "between", "finished"],
        minIntervalMs: 45_000,
        maxPerHour: 20,
        creatives: [
          { id: "beta-text", kind: "animation", text: "Demo Sponsor Beta · hydration partner", animation: "pulse" },
          { id: "beta-ticker", kind: "text", text: "Demo Sponsor Beta · see you at the finish", surface: "tv" },
          { id: "beta-full", kind: "animation", src: asset("logo-backup/logo.png"), text: "Demo Sponsor Beta", durationMs: 5_000, surface: "tv", animation: "slide" },
        ],
      },
    ],
  };
}
