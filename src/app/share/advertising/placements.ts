import type { CreativeKind, PlacementId, Surface } from "./types";

export interface PlacementSpec {
  id: PlacementId;
  surface: Surface;
  /** Creative kinds the slot can show. */
  kinds: CreativeKind[];
  /** Responsive size limits (CSS lengths: em on TV, px/% on mobile). */
  maxWidth: string;
  maxHeight: string;
  /** Covers the screen (TV commercial break only); never on mobile. */
  fullscreen?: boolean;
  description: string;
}

const VISUAL: CreativeKind[] = ["logo", "image", "animation", "text"];

/**
 * Placement registry — the ONE list of advertising positions. A future Admin Advertising Manager reads it to
 * know what each slot accepts; screens only reference the ids.
 */
export const PLACEMENTS: Record<PlacementId, PlacementSpec> = {
  TV_HEADER: { id: "TV_HEADER", surface: "tv", kinds: ["logo", "image", "animation"], maxWidth: "9em", maxHeight: "4.2em", description: "Race TV header, before the clock: a sponsor logo." },
  TV_SIDE: { id: "TV_SIDE", surface: "tv", kinds: VISUAL, maxWidth: "14em", maxHeight: "5em", description: "Race TV, bottom-right above the footer, on every view." },
  TV_TICKER: { id: "TV_TICKER", surface: "tv", kinds: ["text"], maxWidth: "100%", maxHeight: "1.8em", description: "Sponsor lines in the TV ticker, after the race facts." },
  TV_FULLSCREEN: { id: "TV_FULLSCREEN", surface: "tv", kinds: ["image", "video", "animation", "logo", "text"], maxWidth: "100%", maxHeight: "100%", fullscreen: true, description: "Commercial break between broadcast scenes (auto mode, outside running waves)." },
  TV_RESULTS_SPONSOR: { id: "TV_RESULTS_SPONSOR", surface: "tv", kinds: ["logo", "image", "text"], maxWidth: "16em", maxHeight: "5em", description: "TV Results, under the podium: \"presented by\" (category campaigns honoured)." },
  TV_PARTNER_STRIP: { id: "TV_PARTNER_STRIP", surface: "tv", kinds: ["logo", "image", "text"], maxWidth: "12em", maxHeight: "2.6em", description: "Modern Race TV: a quiet strip of partner logos above the ticker." },
  MOBILE_TOP: { id: "MOBILE_TOP", surface: "mobile", kinds: VISUAL, maxWidth: "100%", maxHeight: "90px", description: "Spectator page, between the header and the tabs." },
  MOBILE_INLINE: { id: "MOBILE_INLINE", surface: "mobile", kinds: [...VISUAL, "video"], maxWidth: "100%", maxHeight: "250px", description: "Spectator page, between content blocks (RACE / RESULTS)." },
  MOBILE_BOTTOM: { id: "MOBILE_BOTTOM", surface: "mobile", kinds: VISUAL, maxWidth: "100%", maxHeight: "90px", description: "Spectator page, end of the content." },
};

export const PLACEMENT_IDS = Object.keys(PLACEMENTS) as PlacementId[];
