import { create } from "zustand";
import { persist } from "zustand/middleware";

/**
 * Appearance of My Races and its side menu on this device. Presentation only: it holds no race data and changes none.
 * Classic is the default; an unknown stored value reads as Classic.
 */
export const APPEARANCES = ["classic", "modern"] as const;
export type Appearance = (typeof APPEARANCES)[number];
export const APPEARANCE_KEY = "commissaire.appearance.v1";

const normalize = (a: unknown): Appearance => (a === "modern" ? "modern" : "classic");

export const useAppearance = create<{ appearance: Appearance; setAppearance: (a: Appearance) => void }>()(
  persist(
    (set) => ({
      appearance: "classic",
      setAppearance: (a) => set({ appearance: normalize(a) }),
    }),
    {
      name: APPEARANCE_KEY,
      merge: (stored, current) => ({ ...current, appearance: normalize((stored as { appearance?: unknown } | undefined)?.appearance) }),
    },
  ),
);
