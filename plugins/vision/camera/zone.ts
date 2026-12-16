/**
 * The fixed scanning zone: 80% x 30% of the VISIBLE video, centred. No calibration, not draggable.
 * With digital zoom z the visible part is the central 1/z of the frame, so the zone shrinks with it
 * in source pixels (digital zoom adds no optical resolution).
 */
export const ZONE_WIDTH = 0.8;
export const ZONE_HEIGHT = 0.3;

export interface Rect { x: number; y: number; w: number; h: number }

/** Source-pixel rectangle of the zone. videoWidth/videoHeight are the oriented frame (they swap on rotation). */
export function zoneRect(videoWidth: number, videoHeight: number, digitalZoom = 1): Rect {
  const z = Math.max(1, digitalZoom);
  const w = Math.round((videoWidth / z) * ZONE_WIDTH);
  const h = Math.round((videoHeight / z) * ZONE_HEIGHT);
  return { x: Math.round((videoWidth - w) / 2), y: Math.round((videoHeight - h) / 2), w, h };
}
