/**
 * VISION race modes. COMMISSAIRE_ONLY is the default and the only one used in the first field trial:
 * cameras then only OBSERVE (shadow mode) and nothing they see can reach an official result.
 */
export const VISION_MODES = ["COMMISSAIRE_ONLY", "CAMERA_ONLY", "HYBRID"] as const;
export type VisionMode = (typeof VISION_MODES)[number];
export const DEFAULT_VISION_MODE: VisionMode = "COMMISSAIRE_ONLY";
export const isVisionMode = (v: unknown): v is VisionMode => typeof v === "string" && (VISION_MODES as readonly string[]).includes(v);

/** Modes in which a camera observation may become an official registration. Shadow (observe only) = false. */
export const modeCanRegister = (m: VisionMode): boolean => m !== "COMMISSAIRE_ONLY";
