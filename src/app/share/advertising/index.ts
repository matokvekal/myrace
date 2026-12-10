/** Shared advertising infrastructure (Race TV + mobile spectator page). See docs/advertising.md. */
export type * from "./types";
export { PLACEMENTS, PLACEMENT_IDS, type PlacementSpec } from "./placements";
export { AdvertisingProvider, useAdvertising, useAdCreatives } from "./AdvertisingProvider";
export { AdSlot, AdBoundary } from "./AdSlot";
export { AdInterlude, useInterlude } from "./AdInterlude";
export { CreativeView, registerCreativeRenderer, type CreativeRenderProps } from "./renderers";
export { selectCreatives, eligibleCampaigns, pickInterludeCreative, rotationDelay } from "./select";
export { ADVERTISING_DISABLED, DEFAULT_INTERLUDE, DISABLED_SOURCE, staticSource, resolveAdvertisingSource, type AdvertisingSource } from "./source";
export { preloadCreative, type Preloader } from "./preload";
export { isSafeLink, isSafeMediaUrl, validateCreative } from "./safety";
