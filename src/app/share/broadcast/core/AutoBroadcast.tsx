import React, { useMemo } from "react";
import { DEFAULT_BROADCAST_CONFIG } from "./config";
import { useBroadcastEngine, useLastGood } from "./engine";
import { SceneBoundary } from "./SceneBoundary";
import { Ticker, SponsorSlot } from "./Chrome";
import { buildSnapshot, type SnapshotInput } from "./snapshot";
import { buildTicker } from "./ticker";
import { DEFAULT_SCENES } from "../scenes/Scenes";
import styles from "../broadcast.module.css";
import type { BroadcastConfig, SceneDefinition } from "./types";

class ChromeBoundary extends React.Component<{ children: React.ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}

/**
 * Automatic Race TV: picks the scenes that make sense for where the race stands and rotates them. It reads the public
 * snapshot only; it never changes data or computes a result. One failing scene is skipped; the screen is never empty.
 */
export function AutoBroadcast({ input, config = DEFAULT_BROADCAST_CONFIG, scenes = DEFAULT_SCENES }: { input: SnapshotInput; config?: BroadcastConfig; scenes?: SceneDefinition[] }) {
  const fresh = useMemo(() => buildSnapshot(input, Date.now()), [input]);
  const snapshot = useLastGood(fresh);
  const { current, onSceneError } = useBroadcastEngine(snapshot, config, scenes);
  const scene = scenes.find((s) => s.id === current) ?? scenes.find((s) => s.id === "fallback");
  const ticker = useMemo(() => buildTicker(snapshot, config), [snapshot, config]);
  if (!scene) return null;
  const Scene = scene.Component;
  return (
    <div data-testid="tv-auto" data-scene={scene.id} data-theme={config.theme} style={{ display: "contents" }}>
      {config.transitionMs > 0 && <div key={scene.id} className={styles.sceneVeil} data-testid="tv-veil" style={{ animationDuration: `${config.transitionMs}ms` }} aria-hidden="true" />}
      <SceneBoundary sceneId={scene.id} onError={onSceneError}>
        <Scene snapshot={snapshot} />
      </SceneBoundary>
      {/* Ticker and sponsors have their own boundary: a failure there never takes the scene down. */}
      <ChromeBoundary>
        <Ticker items={ticker} speedPxPerSec={config.ticker.speedPxPerSec} />
        {config.slots.map((slot) => (
          <SponsorSlot key={slot.id} slot={slot} />
        ))}
      </ChromeBoundary>
    </div>
  );
}
