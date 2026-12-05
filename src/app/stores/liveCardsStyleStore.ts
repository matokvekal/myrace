import { create } from "zustand";
import { persist } from "zustand/middleware";

/**
 * How LIVE Cards looks, per judge's device. Presentation only: it holds no race data and changes no registration,
 * ordering or visibility rule. Sunlight is the default; Original is the card design from before this setting.
 * An unknown stored value reads as Sunlight.
 */
export const LIVE_CARDS_STYLES = ["sunlight", "night", "metallic", "original"] as const;
export type LiveCardsStyle = (typeof LIVE_CARDS_STYLES)[number];
export const LIVE_CARDS_STYLE_KEY = "commissaire.liveCardsStyle.v1";

const normalize = (v: unknown): LiveCardsStyle =>
  LIVE_CARDS_STYLES.includes(v as LiveCardsStyle) ? (v as LiveCardsStyle) : "sunlight";

export const useLiveCardsStyle = create<{ style: LiveCardsStyle; setStyle: (s: LiveCardsStyle) => void }>()(
  persist(
    (set) => ({
      style: "sunlight",
      setStyle: (s) => set({ style: normalize(s) }),
    }),
    {
      name: LIVE_CARDS_STYLE_KEY,
      merge: (stored, current) => ({ ...current, style: normalize((stored as { style?: unknown } | undefined)?.style) }),
    },
  ),
);

// A switch made in another tab (menu on My Races) reaches an open Live screen without a reload.
if (typeof window !== "undefined") {
  window.addEventListener("storage", (e) => {
    if (e.key === LIVE_CARDS_STYLE_KEY) void useLiveCardsStyle.persist.rehydrate();
  });
}
