/**
 * VISION race modes (private beta). HYBRID is the default: judges and cameras both register through the race engine and the
 * first valid registration of a passage wins. COMMISSAIRE_ONLY: cameras only OBSERVE (shadow) and nothing they see reaches an
 * official result. CAMERA_ONLY: cameras register, judges monitor and correct. Enforced on the server (server/src/vision/policy.ts).
 */
export const VISION_MODES = ["COMMISSAIRE_ONLY", "CAMERA_ONLY", "HYBRID"] as const;
export type VisionMode = (typeof VISION_MODES)[number];
export const DEFAULT_VISION_MODE: VisionMode = "HYBRID";
export const isVisionMode = (v: unknown): v is VisionMode => typeof v === "string" && (VISION_MODES as readonly string[]).includes(v);

/** Modes in which a camera observation may become an official registration. Shadow (observe only) = false. */
export const modeCanRegister = (m: VisionMode): boolean => m !== "COMMISSAIRE_ONLY";
