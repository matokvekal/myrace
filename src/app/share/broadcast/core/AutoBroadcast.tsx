import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { DEFAULT_BROADCAST_CONFIG } from "./config";
import { useBroadcastEngine, useLastGood } from "./engine";
import { PageDriver } from "./PageDriver";
import { SceneBoundary } from "./SceneBoundary";
import { Ticker, SponsorSlot } from "./Chrome";
import { AdBoundary } from "../../advertising/AdSlot";
import { AdInterlude, useInterlude } from "../../advertising/AdInterlude";
import { useAdCreatives } from "../../advertising/AdvertisingProvider";
import { BumperView, bumperOn } from "../../branding/bumpers";
import type { BumperSpec } from "../../branding/types";
import { buildSnapshot, type SnapshotInput } from "./snapshot";
import { buildTicker } from "./ticker";
import { useAired, useProtection, useStudio } from "../../studio/context";
import { DEFAULT_SCENES } from "../scenes/Scenes";
import { useTopAnnouncement } from "./useTopAnnouncement";
import styles from "../broadcast.module.css";
import type { BroadcastConfig, SceneDefinition, SceneId } from "./types";

/**
 * Automatic Race TV: picks the scenes that make sense for where the race stands and rotates them. It reads the public
 * snapshot only; it never changes data or computes a result. One failing scene is skipped; the screen is never empty.
 */
export function AutoBroadcast({ input, config = DEFAULT_BROADCAST_CONFIG, scenes = DEFAULT_SCENES }: { input: SnapshotInput; config?: BroadcastConfig; scenes?: SceneDefinition[] }) {
  const fresh = useMemo(() => buildSnapshot(input, Date.now()), [input]);
  const base = useLastGood(fresh);
  const announce = useTopAnnouncement(base, config.dwellMs.topResults, true);
  const snapshot = useMemo(() => ({ ...base, announce }), [base, announce]);
  // The scene on air tells how many pages it has; the engine airs them all before moving on.
  const [reported, setReported] = useState<{ id: SceneId; count: number; ms: number } | null>(null);
  const { current, page, onSceneError } = useBroadcastEngine(snapshot, config, scenes, {
    pagesOf: (id) => (reported?.id === id ? reported : undefined),
    // A category just settled: its TOP N takes the screen once, then the rotation carries on where it was.
    arrange: (list) => (announce ? ["topResults"] : list),
  });
  const report = useCallback(
    (count: number, ms: number) => setReported((r) => (r?.id === current && r.count === count && r.ms === ms ? r : { id: current, count, ms })),
    [current],
  );
  const driver = useMemo(() => ({ page, report }), [page, report]);
  const scene = scenes.find((s) => s.id === current) ?? scenes.find((s) => s.id === "fallback");
  // Sponsor ticker lines (TV_TICKER) come AFTER the race facts; nothing when advertising is off.
  const tickerAds = useAdCreatives("TV_TICKER");
  const ticker = useMemo(() => buildTicker(snapshot, config, [...new Set(tickerAds.map((c) => c.text ?? "").filter(Boolean))]), [snapshot, config, tickerAds]);
  // Commercial breaks (TV_FULLSCREEN): an overlay ABOVE the scene. The scene engine keeps rotating with live
  // data underneath, so the race returns with fresh standings, never a frozen snapshot.
  const protectedMoment = useProtection(snapshot);
  const studio = useStudio();
  const interlude = useInterlude({ phase: snapshot.phase, runningWaves: snapshot.activeWaves.map((w) => w.key).join(","), blocked: protectedMoment != null || announce != null, force: studio.force === "break" });
  const airingAd = interlude.state.stage === "ad" ? (interlude.state.creative?.campaignId ?? null) : null;
  useAired(studio.payload?.ads.some((a) => a.id === airingAd) ? airingAd : null, "break");
  const sting = useSceneSting(scene?.id ?? null, config.sceneSting);
  if (!scene) return null;
  const Scene = scene.Component;
  return (
    <div data-testid="tv-auto" data-scene={scene.id} data-theme={config.theme} data-break={interlude.state.stage} style={{ display: "contents" }}>
      {config.transitionMs > 0 && <div key={scene.id} className={styles.sceneVeil} data-testid="tv-veil" style={{ animationDuration: `${config.transitionMs}ms` }} aria-hidden="true" />}
      <SceneBoundary sceneId={scene.id} onError={onSceneError}>
        <PageDriver.Provider value={driver}>
          <Scene snapshot={snapshot} />
        </PageDriver.Provider>
      </SceneBoundary>
      {/* Ticker, sponsors, breaks and stings have their own boundary: a failure there never takes the scene down. */}
      <AdBoundary>
        <Ticker items={ticker} speedPxPerSec={config.ticker.speedPxPerSec} />
        {config.slots.map((slot) => (
          <SponsorSlot key={slot.id} slot={slot} />
        ))}
        {sting && <BumperView key={sting.key} spec={sting.spec} onError={() => undefined} />}
        <AdInterlude {...interlude} />
      </AdBoundary>
    </div>
  );
}

/** Commissaire sting on a scene change (config.sceneSting; off by default). Never during the first scene. */
function useSceneSting(sceneId: string | null, spec: BumperSpec | null) {
  const [shown, setShown] = useState<{ key: string; spec: BumperSpec } | null>(null);
  const first = useRef(true);
  useEffect(() => {
    if (!sceneId) return;
    if (first.current) {
      first.current = false;
      return;
    }
    if (!bumperOn(spec)) return;
    setShown({ key: `${sceneId}-${Date.now()}`, spec });
    const t = setTimeout(() => setShown(null), spec.durationMs);
    return () => clearTimeout(t);
  }, [sceneId, spec]);
  return shown;
}
