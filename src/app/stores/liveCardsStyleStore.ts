import { create } from "zustand";
import { persist } from "zustand/middleware";
import { useAppearance } from "./appearanceStore";

/**
 * How LIVE looks (Cards and Keypad), per judge's device. Presentation only: it holds no race data and changes no
 * registration, ordering or visibility rule. Until the judge picks one, Modern uses Sunlight and Classic keeps the
 * Original design. An unknown stored value counts as "not picked".
 */
export const LIVE_CARDS_STYLES = ["sunlight", "night", "metallic", "original", "holo", "vegas", "galactic"] as const;
export type LiveCardsStyle = (typeof LIVE_CARDS_STYLES)[number];
export const LIVE_CARDS_STYLE_KEY = "commissaire.liveCardsStyle.v1";

const normalize = (v: unknown): LiveCardsStyle | null =>
  LIVE_CARDS_STYLES.includes(v as LiveCardsStyle) ? (v as LiveCardsStyle) : null;

export const useLiveCardsStyleChoice = create<{ style: LiveCardsStyle | null; setStyle: (s: LiveCardsStyle) => void }>()(
  persist(
    (set) => ({
      style: null,
      setStyle: (s) => set({ style: normalize(s) }),
    }),
    {
      name: LIVE_CARDS_STYLE_KEY,
      merge: (stored, current) => ({ ...current, style: normalize((stored as { style?: unknown } | undefined)?.style) }),
    },
  ),
);

/** The style in force: the judge's choice, else the appearance's default. */
export function useLiveCardsStyle(): LiveCardsStyle {
  const choice = useLiveCardsStyleChoice((s) => s.style);
  const appearance = useAppearance((s) => s.appearance);
  return choice ?? (appearance === "modern" ? "sunlight" : "original");
}

// A switch made in another tab (menu on My Races) reaches an open Live screen without a reload.
if (typeof window !== "undefined") {
  window.addEventListener("storage", (e) => {
    if (e.key === LIVE_CARDS_STYLE_KEY) void useLiveCardsStyleChoice.persist.rehydrate();
  });
}
