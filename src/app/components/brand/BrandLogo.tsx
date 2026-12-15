import React from "react";
import styles from "./brandLogo.module.css";

const BASE = `${import.meta.env.BASE_URL}brand/`;

/**
 * The COMMISSAIRE logo files from public/brand — never redrawn or retyped.
 *  wordmark = the name with the podium C (use on its own); lockup = icon + name (C plain, podium once);
 *  icon = the finish arch (arch-color-simple at small sizes). `small` picks the no-numbers wordmark.
 * Light / reversed files swap with the theme (dark, night = reversed); `on="dark"` keeps reversed on always-dark
 * surfaces and `on="tv"` follows the TV's own light theme (outdoor).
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
  if (kind === "icon") {
    return <img className={className} src={`${BASE}${small ? "arch-color-simple" : "arch-color"}.svg`} alt={label} style={style} />;
  }
  const base = kind === "lockup" ? "lockup" : "wordmark";
  const suffix = kind === "wordmark" && small ? "-no-numbers" : "";
  const mode = on === "dark" ? styles.forceDark : on === "tv" ? styles.tv : "";
  return (
    <span className={`${styles.brand} ${mode} ${className ?? ""}`} data-testid="brand-logo">
      <img className={styles.light} src={`${BASE}${base}-color${suffix}.svg`} alt={label} style={style} />
      <img className={styles.dark} src={`${BASE}${base}-reversed${suffix}.svg`} alt="" aria-hidden="true" style={style} />
    </span>
  );
}
