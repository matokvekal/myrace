/**
 * The Modern TV logo, shown by the header and the bumpers: the compact COMMISSAIRE icon (the name is printed beside it).
 * "05 — Interlocking Cubes" is kept as an alternative that a development build can preview.
 */
import { createContext, useContext } from "react";
import cubes from "@/assets/tv/logo-cubes.svg";

export type LogoId = "shields" | "cubes";
/** "shields" is the default id; it now shows the approved compact icon. */
const shields = `${import.meta.env.BASE_URL}brand/icon.png`;
const TV_LOGOS: Record<LogoId, string> = { shields, cubes };
export const LogoContext = createContext<LogoId>("shields");

/** `logo=cubes` in the link, development builds only. Not a setting: production always shows the shields. */
export const previewLogo = (): LogoId => (import.meta.env.DEV && new URLSearchParams(window.location.search).get("logo") === "cubes" ? "cubes" : "shields");

export function useTvLogo() {
  const id = useContext(LogoContext);
  return { id, src: TV_LOGOS[id] };
}
