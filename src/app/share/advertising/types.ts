/**
 * Advertising model — shared by Race TV and the mobile spectator page (never the judge UI).
 * Pure data types: a future Admin Advertising Manager produces an `AdvertisingConfig` through an
 * `AdvertisingSource`; the screens only place `<AdSlot placement=… />` and never change.
 * See docs/advertising.md.
 */
import type { BumperSpec } from "../branding/types";

export type PlacementId =
  | "TV_HEADER"
  | "TV_SIDE"
  | "TV_TICKER"
  | "TV_FULLSCREEN"
  | "TV_RESULTS_SPONSOR"
  | "TV_PARTNER_STRIP"
  | "MOBILE_TOP"
  | "MOBILE_INLINE"
  | "MOBILE_BOTTOM";

export type Surface = "tv" | "mobile";

/** Race state as the broadcast sees it (same values as Race TV's BroadcastPhase). */
export type RacePhase = "before" | "running" | "between" | "finished";

export type CreativeKind = "text" | "logo" | "image" | "video" | "animation";

/** CSS animation presets a creative may use (`kind: "animation"`, or any visual creative). Allow-listed. */
export type AnimationPreset = "fade" | "pulse" | "slide" | "zoom";

export interface Creative {
  id: string;
  kind: CreativeKind;
  /** Image / logo / video / animation asset: https URL, a same-site path ("/…"), or a data:image (images only). */
  src?: string;
  alt?: string;
  /** Plain text only (never HTML). Text creatives, captions, ticker lines. */
  text?: string;
  /** Optional click-through: https or same-site only; opened in a new tab, no tracking. */
  href?: string;
  /** How long it stays (rotation) or airs (fullscreen); defaults come from the config. */
  durationMs?: number;
  /** Separate TV / mobile creatives; absent = both surfaces. */
  surface?: Surface;
  animation?: AnimationPreset;
}

export type CampaignScope =
  | { kind: "global" }
  | { kind: "federation"; federation: string }
  | { kind: "race"; raceUuid: string }
  | { kind: "category"; raceUuid: string; categoryUuid: string };

export type PartnerType = "federation" | "club" | "organizer" | "sponsor";

export interface Campaign {
  id: string;
  advertiser: string;
  /** How the partner is introduced where a layout labels it (Modern TV). Absent = "Partner". */
  partnerType?: PartnerType;
  scope: CampaignScope;
  placements: PlacementId[];
  creatives: Creative[];
  /** Higher first, within the same scope level (category > race > federation > global). */
  priority?: number;
  /** Share of the rotation against other campaigns of the same level (default 1). */
  weight?: number;
  /** ISO date-time or epoch ms. */
  startsAt?: string | number;
  endsAt?: string | number;
  /** Race phases the campaign may show in (default: all). Fullscreen also obeys the interlude policy. */
  allowedPhases?: RacePhase[];
  /** Display frequency: minimum time between two fullscreen airings of this campaign. */
  minIntervalMs?: number;
  /** Frequency limit: fullscreen airings per rolling hour. */
  maxPerHour?: number;
}

/** Commercial breaks on Race TV (BROADCAST → bumper → AD → bumper → BROADCAST). */
export interface InterludeConfig {
  enabled: boolean;
  /** Broadcast time between two breaks. */
  intervalMs: number;
  /** Default airtime of one advertisement (a creative's durationMs wins). */
  adDurationMs: number;
  /** Hard cap for a whole break (bumpers + ad); exceeded → back to the race at once. */
  maxDurationMs: number;
  /** Media must be loaded within this, or the break is skipped. */
  preloadTimeoutMs: number;
  /** Race phases a fullscreen break may air in. Default: before / between / finished — never while a wave runs. */
  fullscreenPhases: RacePhase[];
  /** Commissaire bumpers (null = none). */
  preBumper: BumperSpec | null;
  postBumper: BumperSpec | null;
  /** Entrance / exit fade of the advertisement. */
  enterMs: number;
  exitMs: number;
}

export interface AdvertisingConfig {
  /** Central switch: false = nothing anywhere. */
  enabled: boolean;
  /** Individual placements switched off. */
  disabledPlacements: PlacementId[];
  /** Default rotation time of a slot with several creatives. */
  rotationMs: number;
  campaigns: Campaign[];
  interlude: InterludeConfig;
}

/** What the screen knows about where the ad would appear. */
export interface AdContext {
  raceUuid?: string | null;
  federation?: string | null;
  categoryUuid?: string | null;
  phase?: RacePhase | null;
  now: number;
}

/** A creative chosen for a placement, with the campaign it belongs to. */
export interface SelectedCreative extends Creative {
  campaignId: string;
  advertiser: string;
  partnerType?: PartnerType;
}
