/**
 * Modern layout geometry and density limits — pure, from the ACTUAL viewport. Sizes are design units (`--u` = scale px).
 *
 * Readability before density, on every screen: at most 3 categories per page, 6 leading riders each (18 riders per
 * screen). Room left over goes into larger type and more spacing (zoom), never into more riders or empty cells.
 */
export type Tier = "compact" | "tablet" | "tv";

export const MAX_CATEGORIES = 3;
export const MAX_ROWS = 6;
export const MIN_ROWS = 5;
export const MAX_ZOOM = 2;

export interface Shell {
  tier: Tier;
  portrait: boolean;
  scale: number;
  /** Design units. */
  header: number;
  ticker: number;
  /** Partner logo strip above the ticker; 0 when no partner is configured. */
  strip: number;
  sidebar: number;
  gap: number;
  stageW: number;
  stageH: number;
}

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

export function planShell(w: number, h: number, partnerStrip = false): Shell {
  const portrait = h > w;
  const tier: Tier = w > 1366 ? "tv" : w > 1100 ? "tablet" : "compact";
  const scale = portrait
    ? clamp(w / 800, 0.6, 1.4)
    : tier === "tv"
      ? Math.max(0.75, Math.min(w / 1920, h / 1080))
      : tier === "tablet"
        ? clamp(Math.min(w / 1280, h / 800), 0.85, 1.15)
        : clamp(Math.min(w / 1024, h / 768), 0.62, 1.1);
  const header = tier === "tv" ? 92 : 70;
  // The three content zones (side column, partner strip, ticker) are reserved BEFORE the leaderboard is measured.
  const ticker = tier === "tv" ? 60 : 46;
  const strip = partnerStrip ? (tier === "tv" ? 88 : 62) : 0;
  const sidebar = tier === "tv" ? 280 : tier === "tablet" ? 212 : 168;
  const gap = tier === "tv" ? 28 : 12;
  return {
    tier,
    portrait,
    scale,
    header,
    ticker,
    strip,
    sidebar,
    gap,
    stageW: Math.floor(w / scale - sidebar - 3 * gap),
    stageH: Math.floor(h / scale - header - ticker - strip - 2 * gap),
  };
}

/** Narrowest readable LIVE panel: position + bib + a stacked rider name + gap. */
export const MIN_PANEL_W = 250;
/** Category head + the "Top N of M" line (heights set in modern.module.css). */
export const panelHeadHeight = (s: Shell) => (s.tier === "tv" ? 112 : 94);
export const rowMinHeight = (s: Shell) => (s.tier === "tv" ? 52 : 46);

/** How many categories share one page: never more than 3, fewer when the screen is too small to read them. */
export function panelsPerPage(count: number, s: Shell): number {
  for (let n = Math.min(count, MAX_CATEGORIES); n > 1; n--) {
    const box = panelBoxes(n, s).boxes[0];
    if (box.w >= MIN_PANEL_W && box.h >= panelHeadHeight(s) + MIN_ROWS * rowMinHeight(s)) return n;
  }
  return 1;
}

/** The grid of a page: one row of equal panels (stacked in portrait). Every cell is filled. */
export function panelBoxes(n: number, s: Shell): { columns: number; rows: number; boxes: { w: number; h: number }[] } {
  const count = Math.max(1, n);
  const columns = s.portrait ? 1 : count;
  const rows = s.portrait ? count : 1;
  const box = { w: Math.floor((s.stageW - (columns - 1) * s.gap) / columns), h: Math.floor((s.stageH - (rows - 1) * s.gap) / rows) };
  return { columns, rows, boxes: Array.from({ length: count }, () => box) };
}

/**
 * How much a panel grows when there is room (type, rows, spacing): limited by the height `riders` rows need and by the
 * width that keeps the panel's columns.
 */
export function zoomFor(panelW: number, panelH: number, s: Shell, riders: number, chrome = panelHeadHeight(s)): number {
  const want = clamp(riders, 3, MAX_ROWS);
  const comfortable = s.tier === "tv" ? 66 : 56;
  const keep = panelW >= 900 ? 820 : panelW >= 640 ? 600 : Math.min(panelW, 400);
  return clamp(Math.min(panelH / (chrome + want * comfortable), panelW / keep), 1, MAX_ZOOM);
}

/** Zoom of a whole centred screen (preview, up next, spotlight): grows on large stages only. */
export const screenZoom = (s: Shell, baseW = 1040, baseH = 660, max = 1.6) => clamp(Math.min(s.stageW / baseW, s.stageH / baseH), 1, max);

/** Rider rows: never more than 6; they share the height of the panel. */
export function rowPlan(panelH: number, s: Shell, riders = MAX_ROWS, chrome = panelHeadHeight(s)): { rows: number; rowH: number } {
  const room = Math.max(0, panelH - chrome);
  const rows = clamp(Math.floor(room / rowMinHeight(s)), 1, MAX_ROWS);
  const shown = clamp(Math.min(rows, riders), Math.min(MIN_ROWS, rows), rows);
  return { rows, rowH: clamp(Math.floor(room / shown), rowMinHeight(s), 108) };
}

/** `stacked` = surname over first name (and team), so a narrow panel never cuts a name. */
export function columnsFor(panelW: number) {
  const stacked = panelW < 600;
  return { stacked, tight: panelW < 340, time: panelW >= 640, team: stacked ? panelW >= 340 : panelW >= 860 };
}

export const COLUMN_GAP = 10;

/** Width left for the name once the fixed columns, their gaps and the row padding are taken. */
export const nameWidth = (panelW: number, fixed: number[], tight = false) =>
  Math.max(60, panelW - fixed.reduce((n, w) => n + w, 0) - fixed.length * (tight ? 6 : COLUMN_GAP) - (tight ? 12 : 30));

/** Fixed columns (design units) before and after the name. */
export function liveColumns(c: ReturnType<typeof columnsFor>, category = false) {
  if (c.tight) return { before: [24, 36], after: [58] };
  const before = [c.stacked ? 38 : 56, c.stacked ? 48 : 66];
  const after = [...(category ? [200] : []), ...(c.time ? [108] : []), c.stacked ? 72 : 112];
  return { before, after };
}
