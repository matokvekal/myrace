/**
 * Commissaire bumper of the Modern layout (the screen's chosen logo, wipe). Registered as one more bumper renderer, so the
 * advertising break sequence is unchanged; Classic keeps its own cube bumper.
 */
import React from "react";
import { useTvLogo } from "./logos";
import { registerBumperRenderer } from "../../branding/bumpers";
import type { BumperRenderProps, BumperSpec } from "../../branding/types";
import styles from "./modern.module.css";

function ModernBumper({ spec }: BumperRenderProps) {
  const logo = useTvLogo();
  return (
    <div className={styles.bumper} data-role={spec.role} style={{ ["--bumper-ms" as string]: `${spec.durationMs}ms` }}>
      <span className={styles.wipe} aria-hidden="true" />
      <img className={styles.bumperMark} src={logo.src} data-logo={logo.id} alt="" />
      <div className={styles.bumperBrand}>Commissaire</div>
      {spec.text && <div className={styles.bumperLine} dir="auto">{spec.text}</div>}
    </div>
  );
}

registerBumperRenderer("modern", ModernBumper);

/** The built-in CSS bumpers wear the Modern identity; video and custom bumpers stay as configured. */
export const modernBumper = (spec: BumperSpec | null): BumperSpec | null => (spec && spec.kind === "css" ? { ...spec, kind: "modern" } : spec);
