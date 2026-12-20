/**
 * Broadcast Studio — the rules shared by the API and the app. Pure.
 * See docs/broadcast-studio/MVP-SPECIFICATION.md.
 */
export const AD_KINDS = ["image", "video", "text"] as const;
export type AdKind = (typeof AD_KINDS)[number];

/** The TV placements the Studio offers (ids of the advertising engine) and what each accepts. */
export const STUDIO_PLACEMENTS = {
  TV_HEADER: ["image"],
  TV_SIDE: ["image", "text"],
  TV_PARTNER_STRIP: ["image", "text"],
  TV_TICKER: ["text"],
  TV_RESULTS_SPONSOR: ["image", "text"],
  TV_FULLSCREEN: ["image", "video", "text"],
} as const satisfies Record<string, readonly AdKind[]>;
export type StudioPlacement = keyof typeof STUDIO_PLACEMENTS;
export const STUDIO_PLACEMENT_IDS = Object.keys(STUDIO_PLACEMENTS) as StudioPlacement[];

export const placementAccepts = (p: string, kind: AdKind): boolean =>
  (STUDIO_PLACEMENTS as Record<string, readonly string[]>)[p]?.includes(kind) ?? false;

/** Upload limits (bytes). The organization quota can be changed on the server. */
export const LIMITS = { image: 1_500_000, video: 10_000_000, photo: 500_000, quota: 200 * 1024 * 1024 } as const;

/** Critical-moment protection: the defaults are also the minimums — protection can only be lengthened. */
export interface Guards {
  beforeMin: number;
  afterGoMin: number;
  finishSec: number;
}
export const DEFAULT_GUARDS: Guards = { beforeMin: 3, afterGoMin: 2, finishSec: 60 };
export const MAX_GUARDS: Guards = { beforeMin: 15, afterGoMin: 15, finishSec: 600 };
export const clampGuards = (g: Partial<Guards> | null | undefined): Guards => {
  const c = (v: number | undefined, min: number, max: number) => (Number.isFinite(v) ? Math.min(max, Math.max(min, v!)) : min);
  return {
    beforeMin: c(g?.beforeMin, DEFAULT_GUARDS.beforeMin, MAX_GUARDS.beforeMin),
    afterGoMin: c(g?.afterGoMin, DEFAULT_GUARDS.afterGoMin, MAX_GUARDS.afterGoMin),
    finishSec: c(g?.finishSec, DEFAULT_GUARDS.finishSec, MAX_GUARDS.finishSec),
  };
};

/** Birth year only is known, so "18 this year" may still be 17: the guardian rule includes it. Unknown = minor. */
export const isMinor = (birthYear: number | null | undefined, now = new Date()): boolean =>
  !birthYear || now.getFullYear() - birthYear <= 18;

export interface Consent {
  consentAt: string | Date | null;
  consentGuardian: boolean;
}
export const consentValid = (p: Consent & { birthYear: number | null }, now = new Date()): boolean =>
  !!p.consentAt && (!isMinor(p.birthYear, now) || p.consentGuardian);

export interface Achievement {
  title: string;
  year?: string;
}

/** What a TV screen receives for one published advertisement. */
export interface BroadcastAd {
  id: string;
  name: string;
  kind: AdKind;
  src?: string;
  text?: string;
  placements: StudioPlacement[];
  durationSec: number;
  minIntervalMin: number | null;
  /** "YYYY-MM-DD", inclusive. */
  startsOn: string | null;
  endsOn: string | null;
}

/** A rider assigned to the race whose profile is published. No birth year or gender: TV does not show them. */
export interface BroadcastRider {
  profileId: string;
  riderUuid: string;
  selected: boolean;
  photoUrl?: string;
  biography?: string;
  achievements: Achievement[];
}

export interface BroadcastSettings {
  leaders: boolean;
  selected: boolean;
  breakEveryMin: number;
  spotlightEveryMin: number;
  spotlightSec: number;
  guards: Guards;
}

export interface BroadcastPayload {
  rev: number;
  stopped: boolean;
  /** null = no Studio content for this race (off, stopped, or never set up). */
  settings: BroadcastSettings | null;
  ads: BroadcastAd[];
  riders: BroadcastRider[];
}

/** Carried by the public race answers: a screen reloads the content only when it moves. */
export interface BroadcastStamp {
  rev: number;
  stopped: boolean;
}

export const NO_BROADCAST: BroadcastPayload = { rev: 0, stopped: false, settings: null, ads: [], riders: [] };
