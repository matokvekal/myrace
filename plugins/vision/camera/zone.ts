/**
 * The scanning zone: a rectangle of the VISIBLE video. Default 80% x 30%, centred. On a camera screen it can be moved and
 * resized by touch (harness/calibrate.ts); the change applies to the very next captured frame, and is kept per camera.
 * With digital zoom z the visible part is the central 1/z of the frame, so the zone shrinks with it in source pixels
 * (digital zoom adds no optical resolution).
 */
export const ZONE_WIDTH = 0.8;
export const ZONE_HEIGHT = 0.3;

export interface Rect { x: number; y: number; w: number; h: number }

/** Smallest zone that still holds a bib: no thinner than this share of the picture. */
export const MIN_ZONE = { w: 0.2, h: 0.1 };
export const DEFAULT_ZONE: Rect = { x: (1 - ZONE_WIDTH) / 2, y: (1 - ZONE_HEIGHT) / 2, w: ZONE_WIDTH, h: ZONE_HEIGHT };

/** Clamps a zone into the picture and above the minimum size. */
export function clampZone(z: Rect): Rect {
  const w = Math.min(1, Math.max(MIN_ZONE.w, z.w)), h = Math.min(1, Math.max(MIN_ZONE.h, z.h));
  return { x: Math.min(1 - w, Math.max(0, z.x)), y: Math.min(1 - h, Math.max(0, z.y)), w, h };
}
const valid = (z: unknown): z is Rect => !!z && typeof z === "object" && ["x", "y", "w", "h"].every((k) => Number.isFinite((z as Record<string, unknown>)[k]));

let current: Rect = { ...DEFAULT_ZONE };
const listeners = new Set<(z: Rect) => void>();
export const zoneConfig = {
  get: (): Rect => current,
  /** Applies at once (the next frame uses it) and tells the listeners; `persist` stores it for this camera. */
  set(z: Rect, persist?: (z: Rect) => void): void {
    current = clampZone(z);
    persist?.(current);
    listeners.forEach((l) => l(current));
  },
  load(z: unknown): void { current = valid(z) ? clampZone(z) : { ...DEFAULT_ZONE }; listeners.forEach((l) => l(current)); },
  onChange(l: (z: Rect) => void): () => void { listeners.add(l); return () => void listeners.delete(l); },
};

/** Source-pixel rectangle of the zone. videoWidth/videoHeight are the oriented frame (they swap on rotation). */
export function zoneRect(videoWidth: number, videoHeight: number, digitalZoom = 1, zone: Rect = current): Rect {
  const z = Math.max(1, digitalZoom);
  const vw = videoWidth / z, vh = videoHeight / z;
  const ox = (videoWidth - vw) / 2, oy = (videoHeight - vh) / 2;
  const w = Math.max(1, Math.round(vw * zone.w)), h = Math.max(1, Math.round(vh * zone.h));
  return { x: Math.min(videoWidth - w, Math.round(ox + vw * zone.x)), y: Math.min(videoHeight - h, Math.round(oy + vh * zone.y)), w, h };
}
