import BrandLogo from "../../components/brand/BrandLogo";
import React, { useEffect, type ComponentType } from "react";
import { isSafeMediaUrl } from "../advertising/safety";
import type { BumperRenderProps, BumperSpec } from "./types";
import styles from "./branding.module.css";

/** The Commissaire cube logo (public/brand/arch-color.svg) — the default bumper mark. */
export const COMMISSAIRE_MARK = `${import.meta.env.BASE_URL}brand/arch-color.svg`;

/** Logo + optional line, one light CSS animation; static under prefers-reduced-motion (CSS). */
function CssBumper({ spec }: BumperRenderProps) {
  const logo = spec.logoSrc && isSafeMediaUrl(spec.logoSrc, "logo") ? spec.logoSrc : null;
  return (
    <div className={styles.bumper} data-role={spec.role} style={{ ["--bumper-ms" as string]: `${spec.durationMs}ms` }}>
      {logo ? (
        <>
          <img className={styles.mark} src={logo} alt="" />
          <div className={styles.brand}>Commissaire TV</div>
        </>
      ) : (
        <BrandLogo kind="lockup" on="tv" height="7em" className={styles.mark} />
      )}
      {spec.text && <div className={styles.line} dir="auto">{spec.text}</div>}
    </div>
  );
}

function VideoBumper({ spec, onError }: BumperRenderProps) {
  const bad = !spec.videoSrc || !isSafeMediaUrl(spec.videoSrc, "video");
  useEffect(() => {
    if (bad) onError();
  }, [bad, onError]);
  if (bad) return null;
  return <video className={styles.video} src={spec.videoSrc} muted autoPlay playsInline onError={onError} />;
}

const RENDERERS = new Map<string, ComponentType<BumperRenderProps>>([
  ["css", CssBumper],
  ["video", VideoBumper],
]);

/** Extension point: e.g. registerBumperRenderer("lottie", LottieBumper) once a Lottie player is chosen. */
export function registerBumperRenderer(kind: string, renderer: ComponentType<BumperRenderProps>) {
  RENDERERS.set(kind, renderer);
}

/** Renders one bumper full-screen; an unknown kind falls back to the CSS bumper. */
export function BumperView({ spec, onError }: BumperRenderProps) {
  const R = RENDERERS.get(spec.kind) ?? CssBumper;
  return (
    <div className={styles.stage} data-testid={`bumper-${spec.role}`} data-bumper={spec.id}>
      <R spec={spec} onError={onError} />
    </div>
  );
}

/** Default Commissaire bumpers (CSS, cube logo). Final animation assets replace these specs later. */
export const DEFAULT_PRE_AD_BUMPER: BumperSpec = { id: "commissaire-pre", role: "preAd", kind: "css", durationMs: 1500, text: "We'll be right back" };
export const DEFAULT_POST_AD_BUMPER: BumperSpec = { id: "commissaire-post", role: "postAd", kind: "css", durationMs: 1500, text: "Back to the race" };
export const DEFAULT_SCENE_STING: BumperSpec = { id: "commissaire-sting", role: "sting", kind: "css", durationMs: 900, text: "Commissaire TV", enabled: false };

export const bumperOn = (b: BumperSpec | null | undefined): b is BumperSpec => !!b && b.enabled !== false && b.durationMs > 0;
