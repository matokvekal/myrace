import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { BumperView } from "../branding/bumpers";
import { useAdvertising } from "./AdvertisingProvider";
import { creativeKey, initialInterlude, stepInterlude, type InterludeState } from "./interlude";
import { preloadCreative, type Preloader } from "./preload";
import { CreativeView } from "./renderers";
import { pickInterludeCreative, recordAiring } from "./select";
import type { RacePhase } from "./types";
import { AdBoundary } from "./AdSlot";
import styles from "./ads.module.css";

const TICK_MS = 250;

/**
 * Drives the commercial-break state machine for Race TV (auto mode). Inactive (no timer at all) unless
 * advertising is on, breaks are enabled and a TV_FULLSCREEN campaign exists. `runningWaves` = the keys of
 * the waves on course; any change during a break is a critical race event → back to the race at once.
 */
export function useInterlude({ phase, runningWaves, blocked = false, force = false, preload = preloadCreative }: { phase: RacePhase; runningWaves: string; blocked?: boolean; force?: boolean; preload?: Preloader }) {
  const { config, scope, airings } = useAdvertising();
  const cfg = config.interlude;
  const active = config.enabled && cfg.enabled && !config.disabledPlacements.includes("TV_FULLSCREEN");
  // `blocked`: a protected race moment (share/studio/protection.ts).
  const allowed = !blocked && cfg.fullscreenPhases.includes(phase);
  const [state, setState] = useState<InterludeState>(() => initialInterlude(Date.now()));
  const [failed, setFailed] = useState<ReadonlySet<string>>(new Set());
  const [readyKey, setReadyKey] = useState<string | null>(null);

  const candidate = useMemo(
    () => (active && allowed ? pickInterludeCreative(config, { ...scope, phase, now: Date.now() }, airings.current, state.lastAired, failed) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- scope compared by value
    [active, allowed, config, scope.raceUuid, scope.federation, phase, state.lastAired, failed],
  );
  const candKey = candidate ? creativeKey(candidate) : null;

  // Preload the next commercial while the race is on screen; a failed asset is skipped for this session.
  useEffect(() => {
    if (!candidate || !candKey || readyKey === candKey) return;
    let alive = true;
    preload(candidate, cfg.preloadTimeoutMs).then((ok) => {
      if (!alive) return;
      if (ok) setReadyKey(candKey);
      else setFailed((s) => new Set(s).add(candKey));
    });
    return () => {
      alive = false;
    };
  }, [candidate, candKey, readyKey, preload, cfg.preloadTimeoutMs]);

  // Latest inputs for the clock.
  const live = useRef({ allowed, candidate, ready: false, runningWaves, breakWaves: runningWaves });
  live.current.allowed = allowed;
  live.current.candidate = candidate;
  live.current.ready = !!candKey && readyKey === candKey;
  live.current.runningWaves = runningWaves;

  const tick = useCallback(() => {
    setState((s) => {
      const l = live.current;
      if (s.stage === "broadcast") l.breakWaves = l.runningWaves;
      const critical = s.stage !== "broadcast" && l.runningWaves !== l.breakWaves;
      return stepInterlude(s, { type: "tick", now: Date.now(), allowed: l.allowed, critical, candidate: l.candidate, ready: l.ready }, cfg);
    });
  }, [cfg]);

  useEffect(() => {
    if (!active) return;
    const t = setInterval(tick, TICK_MS);
    return () => clearInterval(t);
  }, [active, tick]);

  // A wave starting (phase no longer allowed) or running waves changing: yield NOW, not on the next tick.
  useEffect(() => {
    if (active) tick();
  }, [active, allowed, runningWaves, tick]);

  // Frequency limits count an airing when the advertisement itself starts.
  useEffect(() => {
    if (state.stage === "ad" && state.creative) recordAiring(airings.current, state.creative.campaignId, Date.now());
  }, [state.stage, state.creative, airings]);

  const onMediaFailed = useCallback(() => {
    if (state.creative) setFailed((s) => new Set(s).add(creativeKey(state.creative!)));
    setState((s) => stepInterlude(s, { type: "mediaFailed", now: Date.now() }, cfg));
  }, [cfg, state.creative]);
  const onBumperFailed = useCallback(() => setState((s) => stepInterlude(s, { type: "bumperFailed", now: Date.now() }, cfg)), [cfg]);

  // `force` (Studio preview only): the next advertisement at once, under the same phase and protection rules.
  let shown = active ? state : initialInterlude(0);
  if (force) shown = candidate ? { ...initialInterlude(0), stage: "ad", creative: candidate } : initialInterlude(0);
  return { state: shown, config: cfg, onMediaFailed, onBumperFailed };
}

/** The break overlay: renders nothing during the broadcast. Its own error boundary: a failure = back to the race. */
export function AdInterlude(props: ReturnType<typeof useInterlude>) {
  return (
    <AdBoundary>
      <Overlay {...props} />
    </AdBoundary>
  );
}

function Overlay({ state, config, onMediaFailed, onBumperFailed }: ReturnType<typeof useInterlude>) {
  if (state.stage === "broadcast") return null;
  if (state.stage === "preBumper" && config.preBumper) return <BumperView spec={config.preBumper} onError={onBumperFailed} />;
  if (state.stage === "postBumper" && config.postBumper) return <BumperView spec={config.postBumper} onError={onBumperFailed} />;
  if (state.stage === "ad" && state.creative) {
    return (
      <div className={styles.break} data-part="ad-break" data-testid="ad-break" data-campaign={state.creative.campaignId} style={{ ["--ad-enter" as string]: `${config.enterMs}ms` }}>
        <span className={styles.breakLabel} data-part="ad-label">Advertisement</span>
        <div className={styles.breakAd} data-placement="TV_FULLSCREEN">
          <CreativeView creative={state.creative} onError={onMediaFailed} fullscreen />
        </div>
      </div>
    );
  }
  return null;
}
