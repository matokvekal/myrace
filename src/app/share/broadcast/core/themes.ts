import type { CSSProperties } from "react";

/**
 * Replaceable Race TV themes. A theme is ONLY a set of CSS variable values (colours); layout, scenes and race logic
 * never depend on it. Add a theme = add an entry here; an unknown id falls back to the default.
 */
export interface TvTheme {
  id: string;
  label: string;
  /** Overrides of the `--tv-*` variables declared in broadcast.module.css (empty = the stylesheet's default look). */
  vars: Record<string, string>;
}

export const TV_THEMES: TvTheme[] = [
  { id: "default", label: "Classic blue", vars: {} },
  {
    id: "night",
    label: "Night",
    vars: { "--tv-bg-1": "#26214f", "--tv-bg-2": "#0f0d24", "--tv-bg-3": "#05040e", "--tv-accent": "#8fd3ff" },
  },
  {
    id: "contrast",
    label: "High contrast",
    vars: { "--tv-bg-1": "#000000", "--tv-bg-2": "#000000", "--tv-bg-3": "#000000", "--tv-ink-2": "rgba(255,255,255,0.92)", "--tv-ink-3": "rgba(255,255,255,0.75)", "--tv-accent": "#ffe14d" },
  },
];

export function resolveTheme(id: string | null | undefined): TvTheme {
  return TV_THEMES.find((t) => t.id === id) ?? TV_THEMES[0];
}

export function themeStyle(id: string | null | undefined): CSSProperties {
  return resolveTheme(id).vars as CSSProperties;
}
