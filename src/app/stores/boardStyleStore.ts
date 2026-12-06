import { create } from "zustand";
import { persist } from "zustand/middleware";
import { normalizeDesign, type DesignId } from "@/components/design/DesignIconPicker";

/**
 * How the BOARD looks, per judge's device (TASK-024). Presentation only: it changes no result, ranking or visibility
 * rule. Until a design is picked the BOARD keeps today's look ("current"); an unknown stored value counts as "current".
 */
export const BOARD_STYLE_KEY = "commissaire.boardStyle.v1";

export const useBoardStyle = create<{ style: DesignId; setStyle: (s: DesignId) => void }>()(
  persist(
    (set) => ({
      style: "current",
      setStyle: (s) => set({ style: normalizeDesign(s) ?? "current" }),
    }),
    {
      name: BOARD_STYLE_KEY,
      merge: (stored, current) => ({ ...current, style: normalizeDesign((stored as { style?: unknown } | undefined)?.style) ?? "current" }),
    },
  ),
);

if (typeof window !== "undefined") {
  window.addEventListener("storage", (e) => {
    if (e.key === BOARD_STYLE_KEY) void useBoardStyle.persist.rehydrate();
  });
}
