import type { CSSProperties } from "react";

/**
 * Replaceable Race TV themes, independent of the layout. A theme is ONLY a set of CSS variable values (colours), shared
 * names read by every layout; layout, scenes and race logic never depend on it. `default` sets nothing: each layout then
 * shows its own palette (Classic blue / Modern Premium Sports). Add a theme = add an entry; unknown ids → default.
 */
export interface TvTheme {
  id: string;
  label: string;
  /** Overrides of the `--tv-*` variables declared by the layouts' stylesheets. */
  vars: Record<string, string>;
  /** What the Modern layout uses instead (its own stylesheet holds the default dark tokens). */
  modern: Record<string, string>;
}

interface Palette {
  /** Canvas, panel, row, raised row, highest, sunken. */
  surfaces: [string, string, string, string, string, string];
  ink: [string, string, string];
  line: string;
  accent: string;
  extra?: Record<string, string>;
}

/** One palette → the variables of both layouts. */
const theme = (id: string, label: string, p: Palette, modern?: Record<string, string>): TvTheme => {
  const vars: Record<string, string> = {
    "--tv-s0": p.surfaces[0], "--tv-s1": p.surfaces[1], "--tv-s2": p.surfaces[2], "--tv-s3": p.surfaces[3], "--tv-s4": p.surfaces[4], "--tv-lowest": p.surfaces[5],
    "--tv-bg-1": p.surfaces[3], "--tv-bg-2": p.surfaces[0], "--tv-bg-3": p.surfaces[5], "--tv-bg-glow": p.surfaces[2],
    "--tv-ink": p.ink[0], "--tv-ink-2": p.ink[1], "--tv-ink-3": p.ink[2],
    "--tv-line": p.line,
    "--tv-accent": p.accent,
    ...p.extra,
  };
  // Without Modern tokens of its own a theme uses its palette, with secondary text raised to the primary ink.
  return { id, label, vars, modern: modern ?? { ...vars, "--tv-strong": p.ink[0], "--tv-ink-2": p.ink[0], "--tv-ink-3": p.ink[1], "--tv-edge": p.line } };
};

/** Modern in daylight: white surfaces, near-black text, dark frames, full-strength signal colours. */
const MODERN_OUTDOOR: Record<string, string> = {
  "--tv-s0": "#ffffff", "--tv-s1": "#ffffff", "--tv-s2": "#ffffff", "--tv-s3": "#ffffff", "--tv-s4": "#dfe3e9", "--tv-lowest": "#ffffff",
  "--tv-bg-1": "#ffffff", "--tv-bg-3": "#ffffff", "--tv-panel": "#ffffff", "--tv-fg-rgb": "0, 0, 0",
  "--tv-ink": "#000000", "--tv-ink-2": "#000000", "--tv-ink-3": "#101417", "--tv-strong": "#000000",
  "--tv-line": "#6e7881", "--tv-edge": "#101417",
  "--tv-primary": "#003f66", "--tv-accent": "#523600", "--tv-amber": "#523600", "--tv-green": "#00511f", "--tv-loss": "#8f0014", "--tv-live": "#c4002d",
  "--tv-gold": "#ffd000", "--tv-silver": "#b6c0ca", "--tv-bronze": "#ff9d3c",
  "--tv-bib-bg": "#000000", "--tv-bib-ink": "#ffffff", "--tv-up-bg": "#a6ffcb", "--tv-down-bg": "#ffc4c9",
};

export const TV_THEMES: TvTheme[] = [
  { id: "default", label: "Standard", vars: {}, modern: {} },
  // In Modern, Premium Sports IS the default dark design.
  theme("premium", "Premium Sports", {
    surfaces: ["#0f1418", "#171c20", "#1b2024", "#262b2f", "#30353a", "#0a0f13"],
    ink: ["#dfe3e9", "#bec8d2", "#88929b"],
    line: "#3e4850",
    accent: "#ffcd6c",
  }, {}),
  theme("outdoor", "Outdoor High Contrast", {
    surfaces: ["#f6faff", "#ffffff", "#f0f4fa", "#e4e8ee", "#dfe3e9", "#eaeef4"],
    ink: ["#101417", "#2c353d", "#4a545d"],
    line: "#9aa6b2",
    accent: "#6b4c00",
    extra: {
      "--tv-fg-rgb": "23, 28, 32", "--tv-panel": "rgba(255, 255, 255, 0.95)",
      "--tv-live": "#c4103c", "--tv-green": "#006c47", "--tv-amber": "#7b5800", "--tv-loss": "#a8101a",
      "--tv-gold": "#7b5800", "--tv-silver": "#4a545d", "--tv-bronze": "#8a4b14", "--tv-primary": "#006491",
    },
  }, MODERN_OUTDOOR),
  theme("night", "Night", {
    surfaces: ["#0f0d24", "#17142f", "#1d1a3a", "#26214f", "#312b60", "#05040e"],
    ink: ["#ffffff", "#d3d0ee", "#9c98c4"],
    line: "#3d3770",
    accent: "#8fd3ff",
  }),
  theme("contrast", "High contrast (dark)", {
    surfaces: ["#000000", "#000000", "#0d0d0d", "#1c1c1c", "#2a2a2a", "#000000"],
    ink: ["#ffffff", "#ebebeb", "#c0c0c0"],
    line: "#6b6b6b",
    accent: "#ffe14d",
  }),
];

export function resolveTheme(id: string | null | undefined): TvTheme {
  return TV_THEMES.find((t) => t.id === id) ?? TV_THEMES[0];
}

export function themeStyle(id: string | null | undefined, layout: "classic" | "modern" = "classic"): CSSProperties {
  const t = resolveTheme(id);
  return (layout === "modern" ? t.modern : t.vars) as CSSProperties;
}
