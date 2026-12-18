/**
 * Recognition models and strategies are configured independently, per camera. The two field-trial models are A and B;
 * a strategy (frame selection and plate localisation: A to F) is chosen separately and is NOT part of the model.
 */
export interface ModelSpec { id: string; label: string; engine: "ppocr"; version: "v5" | "v6"; size: "mobile" | "tiny" }
export const MODEL_A: ModelSpec = { id: "ppocrv5-mobile", label: "Model A: PP-OCRv5 Mobile", engine: "ppocr", version: "v5", size: "mobile" };
export const MODEL_B: ModelSpec = { id: "ppocrv6-tiny", label: "Model B: PP-OCRv6 Tiny", engine: "ppocr", version: "v6", size: "tiny" };
export const FIELD_TRIAL_MODELS: readonly ModelSpec[] = [MODEL_A, MODEL_B];
export const STRATEGIES = ["A", "B", "C", "D", "F"] as const;
export type StrategyId = (typeof STRATEGIES)[number];
export const isModelId = (v: unknown): v is string => typeof v === "string" && /^[a-z0-9][a-z0-9.-]{1,38}$/.test(v);

/** Camera roles (Strategy G). */
export const CAMERA_ROLES = ["front", "rear"] as const;
export type CameraRole = (typeof CAMERA_ROLES)[number];

export type Health = "green" | "amber" | "red";
/** Heartbeat age to colour: a camera is expected to report every ~10 s. */
export const HEALTH_GREEN_MS = 20_000;
export const HEALTH_AMBER_MS = 60_000;
export const healthOf = (ageMs: number): Health => (ageMs <= HEALTH_GREEN_MS ? "green" : ageMs <= HEALTH_AMBER_MS ? "amber" : "red");
/** A camera counts against the licence while it is not red. */
export const countsAsLive = (ageMs: number): boolean => ageMs <= HEALTH_AMBER_MS;
