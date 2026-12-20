/**
 * On-demand evidence transfer. The photo lives on the evidence camera's phone (seven days). A judge asks for one crossing's
 * photo; the camera, which polls, uploads it; the judge fetches it. The bytes are held in MEMORY only, for a few minutes, in a
 * bounded table: no file, no database row, no permanent server storage. Lost on restart by design (the judge just asks again).
 */
import { randomUUID } from "node:crypto";

export const TTL_MS = 10 * 60_000;
export const MAX_IMAGE_BYTES = 1_500_000;
export const MAX_PER_RACE = 30;
export const MAX_TOTAL_BYTES = 40_000_000;
export type EvidenceState = "pending" | "ready" | "unavailable" | "expired";
interface Entry { id: string; raceUuid: string; observationId: string; cameraId: string; requestedBy: string; state: EvidenceState; image: Buffer | null; contentType: string; expiresAt: number }

export class EvidenceBroker {
  private entries = new Map<string, Entry>();
  constructor(private now: () => number = Date.now) {}

  private sweep(): void {
    const t = this.now();
    for (const [id, e] of this.entries) if (e.expiresAt <= t) this.entries.delete(id);
  }

  /** A judge asks. Asking again for the same crossing returns the same request (no second transfer). */
  request(raceUuid: string, observationId: string, cameraId: string, requestedBy: string): { id: string; state: EvidenceState } | { error: "busy" } {
    this.sweep();
    const same = [...this.entries.values()].find((e) => e.raceUuid === raceUuid && e.observationId === observationId && e.state !== "unavailable");
    if (same) return { id: same.id, state: same.state };
    if ([...this.entries.values()].filter((e) => e.raceUuid === raceUuid).length >= MAX_PER_RACE) return { error: "busy" };
    const e: Entry = { id: randomUUID(), raceUuid, observationId, cameraId, requestedBy, state: "pending", image: null, contentType: "image/jpeg", expiresAt: this.now() + TTL_MS };
    this.entries.set(e.id, e);
    return { id: e.id, state: e.state };
  }

  /** What this camera is asked for (it polls). */
  pendingFor(raceUuid: string, cameraId: string): { id: string; observationId: string }[] {
    this.sweep();
    return [...this.entries.values()].filter((e) => e.raceUuid === raceUuid && e.cameraId === cameraId && e.state === "pending").map((e) => ({ id: e.id, observationId: e.observationId }));
  }

  /** The camera answers: the photo, or "unavailable" (already cleaned up / never saved). */
  fulfil(raceUuid: string, cameraId: string, id: string, image: Buffer | null): boolean {
    this.sweep();
    const e = this.entries.get(id);
    if (!e || e.raceUuid !== raceUuid || e.cameraId !== cameraId || e.state !== "pending") return false;
    if (image && image.length > MAX_IMAGE_BYTES) return false;
    if (image && [...this.entries.values()].reduce((n, x) => n + (x.image?.length ?? 0), 0) + image.length > MAX_TOTAL_BYTES) return false;
    e.state = image ? "ready" : "unavailable";
    e.image = image;
    return true;
  }

  status(raceUuid: string, id: string): { state: EvidenceState; image?: Buffer; contentType?: string } {
    this.sweep();
    const e = this.entries.get(id);
    if (!e || e.raceUuid !== raceUuid) return { state: "expired" };
    return e.state === "ready" ? { state: "ready", image: e.image!, contentType: e.contentType } : { state: e.state };
  }

  size(): number { this.sweep(); return this.entries.size; }
}
export const evidenceBroker = new EvidenceBroker();
