/**
 * Moves the stage from one screen to the next without a blank frame: the screen leaving stays mounted underneath (frozen,
 * not re-rendered) until the one arriving has covered it. Another page of the same scene slides sideways; another scene
 * rises and fades in. Only `viewKey` starts a transition, so new data for the screen on air just updates it in place.
 */
import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import styles from "./modern.module.css";

export const STAGE_MS = 500;

interface Leaving {
  key: string;
  node: React.ReactNode;
}

interface Shown {
  key: string;
  scene: string;
  /** How the screen on air arrived; null for the first one. */
  kind: "page" | "scene" | null;
  leaving: Leaving | null;
}

const reducedMotion = () => typeof window !== "undefined" && !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

export function StageTransition({ viewKey, scene, ms, children }: { viewKey: string; scene: string; ms: number; children: React.ReactNode }) {
  const [shown, setShown] = useState<Shown>({ key: viewKey, scene, kind: null, leaving: null });
  // The last committed content of the screen on air: what leaves when the key changes.
  const last = useRef<React.ReactNode>(children);

  if (shown.key !== viewKey) {
    const animate = ms > 0 && !reducedMotion();
    setShown({
      key: viewKey,
      scene,
      kind: animate ? (shown.scene === scene ? "page" : "scene") : null,
      leaving: animate ? { key: shown.key, node: last.current } : null,
    });
  }

  useLayoutEffect(() => {
    if (shown.key === viewKey) last.current = children;
  });

  const leavingKey = shown.leaving?.key;
  useEffect(() => {
    if (!leavingKey) return;
    const t = setTimeout(() => setShown((s) => ({ ...s, leaving: null })), ms);
    return () => clearTimeout(t);
  }, [leavingKey, shown.key, ms]);

  const layers = [
    ...(shown.leaving ? [{ key: shown.leaving.key, node: shown.leaving.node, state: "exit" }] : []),
    { key: viewKey, node: children, state: "enter" },
  ];
  return (
    <>
      {layers.map((l) => (
        <div
          key={l.key}
          className={styles.layer}
          data-state={l.state}
          data-kind={shown.kind ?? undefined}
          aria-hidden={l.state === "exit" ? true : undefined}
          data-testid={l.state === "exit" ? "tv-layer-leaving" : "tv-layer"}
        >
          {l.node}
        </div>
      ))}
    </>
  );
}
