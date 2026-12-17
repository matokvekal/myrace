/**
 * Customer entitlements: the ONE catalog of what can be switched on or limited per customer
 * (account). No stored value = the default here, so adding a key never changes anyone.
 * XC defaults ON (existing customers keep it); unreleased Relay and Camera default OFF. Limits are recorded but NOT enforced yet.
 */
export type EntitlementKind = "boolean" | "integer";

export interface EntitlementDef {
  key: string;
  kind: EntitlementKind;
  label: string;
  /** Booleans: default on/off. Integers: null = unlimited / not set. */
  default: boolean | number | null;
  min?: number;
  max?: number;
  /** Recorded only; nothing enforces it yet. */
  enforced: boolean;
}

export const ENTITLEMENTS: readonly EntitlementDef[] = [
  { key: "module.xc", kind: "boolean", label: "XC race module", default: true, enforced: false },
  { key: "module.relay", kind: "boolean", label: "Relay race module", default: false, enforced: false },
  { key: "module.camera", kind: "boolean", label: "Camera module", default: false, enforced: false },
  // VISION (camera number recognition, field-trial beta): OFF for every customer until an administrator switches it on.
  // `vision.enabled` is enforced on the server (server/src/vision/gate.ts). `vision.maxCameras` (cameras live at the same time)
  // is prepared and recorded; it becomes enforced when the camera heartbeat route (phase 3) uses it.
  { key: "vision.enabled", kind: "boolean", label: "VISION camera module (beta)", default: false, enforced: true },
  { key: "vision.maxCameras", kind: "integer", label: "VISION max concurrent cameras (0 = none)", default: 0, min: 0, max: 100, enforced: false },
  { key: "tvConnect", kind: "boolean", label: "TV Connect", default: true, enforced: false },
  { key: "images.upload", kind: "boolean", label: "Image upload", default: true, enforced: false },
  { key: "images.retentionDays", kind: "integer", label: "Image retention (days, empty = keep)", default: null, min: 1, max: 3650, enforced: false },
  { key: "limit.races", kind: "integer", label: "Max races (empty = unlimited)", default: null, min: 0, max: 1_000_000, enforced: false },
  { key: "limit.riders", kind: "integer", label: "Max riders per race (empty = unlimited)", default: null, min: 0, max: 1_000_000, enforced: false },
  { key: "limit.storageMb", kind: "integer", label: "Storage MB (empty = unlimited)", default: null, min: 0, max: 10_000_000, enforced: false },
];

export type EntitlementValue = boolean | number | null;

export const entitlementDef = (key: string) => ENTITLEMENTS.find((e) => e.key === key);

/** Error text, or null when `value` is valid for `key`. null = "use the default" and is always valid. */
export function entitlementError(key: string, value: unknown): string | null {
  const d = entitlementDef(key);
  if (!d) return `Unknown entitlement: ${key}`;
  if (value === null) return null;
  if (d.kind === "boolean") return typeof value === "boolean" ? null : `${key} must be true or false`;
  if (typeof value !== "number" || !Number.isInteger(value)) return `${key} must be a whole number`;
  if (value < (d.min ?? 0) || value > (d.max ?? Number.MAX_SAFE_INTEGER)) return `${key} must be between ${d.min ?? 0} and ${d.max}`;
  return null;
}

export const entitlementDefaults = (): Record<string, EntitlementValue> =>
  Object.fromEntries(ENTITLEMENTS.map((e) => [e.key, e.default]));
