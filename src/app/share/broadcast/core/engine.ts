import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { buildPlaylist, dwellFor } from "./scheduler";
import type { BroadcastConfig, BroadcastSnapshot, SceneDefinition, SceneId } from "./types";

/** Keeps the last snapshot that had content: an empty / failed refresh never blanks the screen (it is shown as stale). */
export function pickDisplayed(prev: BroadcastSnapshot | null, next: BroadcastSnapshot): BroadcastSnapshot {
  const empty = next.categories.length === 0 && next.waves.length === 0;
  if (empty && prev && (prev.categories.length > 0 || prev.waves.length > 0)) {
    return { ...prev, freshness: next.freshness === "fresh" ? "stale" : next.freshness, now: next.now };
  }
  return next;
}

export function useLastGood(snapshot: BroadcastSnapshot): BroadcastSnapshot {
  const ref = useRef<BroadcastSnapshot | null>(null);
  const out = pickDisplayed(ref.current, snapshot);
  ref.current = out;
  return out;
}

/** The pages of a scene: how many, and how long each stays. */
export interface ScenePages {
  count: number;
  ms: number;
  /** This page stays longer (a category finishing). Default 1. */
  boost?: number;
}

/**
 * How long the step on air lasts. A paged scene airs EVERY page before the next scene, each for at least its page time;
 * together never shorter than the scene's own dwell.
 */
export function stepMs(id: SceneId, config: BroadcastConfig, pages: ScenePages | undefined): number {
  const dwell = dwellFor(id, config);
  const boost = pages?.boost ?? 1;
  if (!pages || pages.count <= 1) return Math.round(dwell * boost);
  return Math.round(Math.max(pages.ms, Math.round(dwell / pages.count)) * boost);
}

export interface EngineOptions {
  /** Pages of a scene (default: one). */
  pagesOf?: (id: SceneId, page: number) => ScenePages | undefined;
  /** Adjust the phase playlist (a pinned view, an extra optional scene). Must not return an empty list. */
  arrange?: (playlist: SceneId[]) => SceneId[];
}

/**
 * Runs the rotation: which scene and page are on air, for how long, and what happens when one fails (it is skipped for
 * the rest of the round and the next one airs; the playlist is never empty). Timers keep waiting while the tab is hidden.
 */
export function useBroadcastEngine(snapshot: BroadcastSnapshot, config: BroadcastConfig, scenes: readonly SceneDefinition[], options: EngineOptions = {}) {
  const [failed, setFailed] = useState<ReadonlySet<SceneId>>(new Set());
  const base = useMemo(() => buildPlaylist(snapshot, config, scenes, failed), [snapshot, config, scenes, failed]);
  const playlist = options.arrange ? options.arrange(base) : base;
  const [step, setStep] = useState({ index: 0, page: 0 });
  const safeIndex = step.index % playlist.length;
  const current: SceneId = playlist[safeIndex] ?? "fallback";
  const info = options.pagesOf?.(current, step.page);
  const pages = Math.max(1, info?.count ?? 1);
  const page = Math.min(step.page, pages - 1);
  const durationMs = stepMs(current, config, info);
  const moves = playlist.length > 1 || pages > 1;

  useEffect(() => {
    if (!moves) return;
    let timer: ReturnType<typeof setTimeout>;
    const arm = () => {
      timer = setTimeout(() => {
        if (typeof document !== "undefined" && document.hidden) return arm();
        setStep(page + 1 < pages ? { index: safeIndex, page: page + 1 } : { index: (safeIndex + 1) % playlist.length, page: 0 });
      }, durationMs);
    };
    arm();
    return () => clearTimeout(timer);
  }, [current, safeIndex, page, pages, playlist.length, durationMs, moves]);

  // A scene that failed is forgiven after a while (the data may be fine now).
  useEffect(() => {
    if (failed.size === 0) return;
    const t = setTimeout(() => setFailed(new Set()), 60_000);
    return () => clearTimeout(t);
  }, [failed]);

  const onSceneError = useCallback((id: SceneId) => {
    setFailed((f) => (f.has(id) ? f : new Set([...f, id])));
    setStep({ index: 0, page: 0 });
  }, []);

  return { current, playlist, index: safeIndex, page, pages, durationMs, onSceneError };
}
