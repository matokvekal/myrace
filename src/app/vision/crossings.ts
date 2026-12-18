/**
 * Judges' view of the camera observations: observations from all cameras are grouped into crossings by capture time, and each
 * crossing gets its three confidences from the confidence engine (independent of any OCR engine). Pure; the page only draws.
 */
import { assess, type BibObservation, type Confidence, type CrossingObservation, type Neighbours } from "../../../plugins/vision/confidence/engine";

export interface WireRead { model: string; strategy?: string; bib: string | null; confidence: number; reads: number }
export interface WireObservation { id: string; cameraId: string; trackId: number; capturedAt: number; uncertaintyMs: number; estimated: boolean; wave: number | null; reads: WireRead[]; hasEvidence: boolean }
export interface CameraInfo { cameraId: string; name: string; role: string; status: "green" | "amber" | "red" }

export interface CrossingGroup {
  key: string;
  tMs: number;
  observations: WireObservation[];
  bib: string | null;
  confidence: Confidence;
  cameras: string[];
}

export const GROUP_MS = 1500;

export function groupCrossings(list: WireObservation[], startList?: ReadonlySet<string>, windowMs = GROUP_MS): CrossingGroup[] {
  const sorted = [...list].sort((a, b) => a.capturedAt - b.capturedAt);
  const clusters: WireObservation[][] = [];
  for (const o of sorted) {
    // one camera sees a rider once: a second observation of the SAME camera starts a new crossing
    const c = clusters.find((cl) => Math.abs(cl[cl.length - 1]!.capturedAt - o.capturedAt) <= windowMs && !cl.some((x) => x.cameraId === o.cameraId));
    if (c) c.push(o); else clusters.push([o]);
  }
  const times = clusters.map((cl) => cl.reduce((s, o) => s + o.capturedAt, 0) / cl.length);
  const unc = clusters.map((cl) => Math.min(...cl.map((o) => o.uncertaintyMs)));
  return clusters.map((cl, i) => {
    const bib: BibObservation[] = cl.flatMap((o) => o.reads.filter((r) => r.bib).map((r) => ({ source: "camera" as const, cameraId: o.cameraId, model: r.model, frameId: o.id, tMs: o.capturedAt, bib: r.bib!, confidence: r.confidence })));
    const crossing: CrossingObservation[] = cl.map((o) => ({ source: "camera", cameraId: o.cameraId, tMs: o.capturedAt, uncertaintyMs: o.uncertaintyMs, estimated: o.estimated, continuousTrack: true }));
    const before = i > 0 ? times[i]! - times[i - 1]! : null, after = i < clusters.length - 1 ? times[i + 1]! - times[i]! : null;
    const neighbours: Neighbours = { gapBeforeMs: before, gapAfterMs: after, neighbourUncertaintyMs: Math.max(unc[i - 1] ?? 0, unc[i + 1] ?? 0, unc[i]!), orderAgreedByCameras: cl.length };
    const a = assess({ bib, crossing, neighbours, startList });
    return { key: cl.map((o) => o.id).join("+"), tMs: times[i]!, observations: cl, bib: a.bibValue, confidence: a, cameras: cl.map((o) => o.cameraId) };
  });
}
