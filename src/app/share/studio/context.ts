/**
 * What Broadcast Studio gives one TV screen. Without it (the default) the screen behaves as before,
 * apart from the protection rules, which always apply.
 */
import { createContext, useContext, useEffect, useState } from "react";
import { clampGuards, DEFAULT_GUARDS, type BroadcastPayload } from "../../../shared/broadcast/studio";
import type { BroadcastSnapshot } from "../broadcast/core/types";
import { protection, type Protection } from "./protection";

export type PlayPlacement = "break" | "spotlight";
export type RecordPlay = (itemId: string, placement: PlayPlacement, seconds: number) => void;

export interface StudioView {
  payload: BroadcastPayload | null;
  /** Playback totals; only a venue screen opened with its key records. */
  record?: RecordPlay;
  /** Studio preview: show this now (still subject to protection). */
  force?: "board" | "spot" | "break";
  /** Studio preview: which of the featured riders. */
  turn?: number;
}

export const StudioContext = createContext<StudioView>({ payload: null });
export const useStudio = () => useContext(StudioContext);

/** The protection in force right now, re-checked every second. */
export function useProtection(snapshot: BroadcastSnapshot): Protection | null {
  const { payload } = useStudio();
  const [, setTick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setTick((n) => n + 1), 1_000);
    return () => clearInterval(t);
  }, []);
  const guards = payload?.settings ? clampGuards(payload.settings.guards) : DEFAULT_GUARDS;
  return protection(snapshot, guards, Date.now() + snapshot.clockOffsetMs);
}

/** Counts one airing of a Studio item (advertisement or rider profile) while `itemId` stays on screen. */
export function useAired(itemId: string | null, placement: PlayPlacement): void {
  const { record } = useStudio();
  useEffect(() => {
    if (!record || !itemId) return;
    const from = Date.now();
    return () => {
      const seconds = Math.round((Date.now() - from) / 1000);
      if (seconds >= 1) record(itemId, placement, seconds);
    };
  }, [record, itemId, placement]);
}
