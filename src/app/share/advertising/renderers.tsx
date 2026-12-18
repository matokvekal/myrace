import React, { type ComponentType } from "react";
import type { Creative, CreativeKind } from "./types";
import styles from "./ads.module.css";

/**
 * Creative renderers — how one (already validated) creative is drawn. One renderer per kind; replaceable
 * through `registerCreativeRenderer` (e.g. a richer animation player) without touching any slot or screen.
 * Videos are always muted; links open in a new tab with rel="sponsored", nothing is tracked.
 */
export interface CreativeRenderProps {
  creative: Creative;
  /** The asset failed: the slot skips it, the break returns to the race. */
  onError: () => void;
  /** Fullscreen (commercial break) or inline. */
  fullscreen?: boolean;
}

function Media({ creative, onError, fullscreen }: CreativeRenderProps) {
  if (creative.kind === "video") {
    return <video className={styles.media} src={creative.src} muted autoPlay loop={!fullscreen} playsInline onError={onError} />;
  }
  return <img className={styles.media} src={creative.src} alt={creative.alt ?? ""} onError={onError} />;
}

function TextCreative({ creative }: CreativeRenderProps) {
  return <span className={styles.text} dir="auto">{creative.text}</span>;
}

/** Logo / image with an optional caption and an allow-listed CSS animation. */
function Visual(props: CreativeRenderProps) {
  const { creative } = props;
  return (
    <span className={styles.visual}>
      {creative.src && <Media {...props} />}
      {creative.text && creative.kind !== "text" && <span className={styles.caption} dir="auto">{creative.text}</span>}
    </span>
  );
}

const RENDERERS = new Map<CreativeKind, ComponentType<CreativeRenderProps>>([
  ["text", TextCreative],
  ["logo", Visual],
  ["image", Visual],
  ["video", Media],
  ["animation", Visual],
]);

export function registerCreativeRenderer(kind: CreativeKind, renderer: ComponentType<CreativeRenderProps>) {
  RENDERERS.set(kind, renderer);
}

/** One creative, wrapped in its (optional) link. */
export function CreativeView(props: CreativeRenderProps) {
  const R = RENDERERS.get(props.creative.kind);
  if (!R) return null;
  const body = (
    <span className={styles.creative} data-kind={props.creative.kind} data-anim={props.creative.animation}>
      <R {...props} />
    </span>
  );
  return props.creative.href ? (
    <a className={styles.link} href={props.creative.href} target="_blank" rel="sponsored noopener noreferrer">
      {body}
    </a>
  ) : (
    body
  );
}
