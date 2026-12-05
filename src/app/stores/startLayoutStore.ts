import { create } from "zustand";
import { persist } from "zustand/middleware";

/**
 * How START shows the start groups in the Modern appearance, on this device. Presentation only: it holds no race
 * data. Metallic Plates is the default; an unknown stored value reads as Plates. Classic has its own single layout.
 */
export const START_LAYOUTS = ["plates", "hero", "rail"] as const;
export type StartLayout = (typeof START_LAYOUTS)[number];
export const START_LAYOUT_KEY = "commissaire.startLayout.v1";

const normalize = (v: unknown): StartLayout => (START_LAYOUTS.includes(v as StartLayout) ? (v as StartLayout) : "plates");

export const useStartLayout = create<{ layout: StartLayout; setLayout: (l: StartLayout) => void }>()(
  persist(
    (set) => ({
      layout: "plates",
      setLayout: (l) => set({ layout: normalize(l) }),
    }),
    {
      name: START_LAYOUT_KEY,
      merge: (stored, current) => ({ ...current, layout: normalize((stored as { layout?: unknown } | undefined)?.layout) }),
    },
  ),
);
