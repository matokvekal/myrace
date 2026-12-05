import { create } from "zustand";
import { persist } from "zustand/middleware";

/**
 * How Check-In shows riders in the Modern appearance, on this device. Presentation only: it holds no race data.
 * Bib Plates is the default; an unknown stored value reads as Bib Plates. Classic has its own single layout.
 */
export const CHECKIN_LAYOUTS = ["plates", "grid"] as const;
export type CheckInLayout = (typeof CHECKIN_LAYOUTS)[number];
export const CHECKIN_LAYOUT_KEY = "commissaire.checkinLayout.v1";

const normalize = (v: unknown): CheckInLayout => (v === "grid" ? "grid" : "plates");

export const useCheckInLayout = create<{ layout: CheckInLayout; setLayout: (l: CheckInLayout) => void }>()(
  persist(
    (set) => ({
      layout: "plates",
      setLayout: (l) => set({ layout: normalize(l) }),
    }),
    {
      name: CHECKIN_LAYOUT_KEY,
      merge: (stored, current) => ({ ...current, layout: normalize((stored as { layout?: unknown } | undefined)?.layout) }),
    },
  ),
);
