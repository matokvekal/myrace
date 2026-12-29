import { create } from "zustand";
import { persist } from "zustand/middleware";

/**
 * Which race cards My Races draws on this device, for the evaluation period. Presentation only: it holds no race data.
 * Removing the choice later = delete this store, its menu row and the previous card components.
 */
export const RACE_CARD_DESIGNS = ["new", "previous"] as const;
export type RaceCardDesign = (typeof RACE_CARD_DESIGNS)[number];
export const RACE_CARDS_KEY = "commissaire.raceCards.v1";

const normalize = (d: unknown): RaceCardDesign => (d === "previous" ? "previous" : "new");

export const useRaceCards = create<{ design: RaceCardDesign; setDesign: (d: RaceCardDesign) => void }>()(
  persist(
    (set) => ({
      design: "new",
      setDesign: (d) => set({ design: normalize(d) }),
    }),
    {
      name: RACE_CARDS_KEY,
      merge: (stored, current) => ({ ...current, design: normalize((stored as { design?: unknown } | undefined)?.design) }),
    },
  ),
);
