import React from "react";
import styles from "./brandLogo.module.css";

const BASE = `${import.meta.env.BASE_URL}brand/`;

/**
 * The approved COMMISSAIRE artwork from public/brand (raster, from the brand kit) — never redrawn or retyped.
 *  full logo (wordmark / lockup): podium riders with the name, for places at least ~60 px high;
 *  compact icon (kind "icon", or `small`): the podium without the name, for headers and other small places.
 * The full logo has dark lettering: on dark / night themes and `on="dark"` the white-background file is shown.
 * `on="tv"` follows the TV's own light theme (outdoor).
 */
export type BrandLogoProps = {
  kind?: "wordmark" | "lockup" | "icon";
  small?: boolean;
  on?: "auto" | "dark" | "tv";
  height?: number | string;
  alt?: string;
  className?: string;
  /** Decorative repeat (e.g. beside a visible name). */
  decorative?: boolean;
};

export default function BrandLogo({ kind = "wordmark", small = false, on = "auto", height = 40, alt = "COMMISSAIRE", className, decorative = false }: BrandLogoProps) {
  const label = decorative ? "" : alt;
  const style = { height, width: "auto" } as const;
  const mode = on === "dark" ? styles.forceDark : on === "tv" ? styles.tv : "";
  const cls = `${styles.brand} ${mode} ${className ?? ""}`;
  if (kind === "icon" || small) {
    return (
      <span className={cls} data-testid="brand-logo">
        <img src={`${BASE}icon.png`} alt={label} style={style} />
      </span>
    );
  }
  return (
    <span className={cls} data-testid="brand-logo">
      <img className={styles.light} src={`${BASE}logo-transparent.png`} alt={label} style={style} />
      <img className={styles.dark} src={`${BASE}logo-white.png`} alt="" aria-hidden="true" style={style} />
    </span>
  );
}
