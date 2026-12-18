/**
 * Camera side of the VISION server link. Injected `fetch` and `storage` keep it testable and independent of the page.
 * Rules: never throws into the caller, never blocks capture or recognition, keeps everything it could not send, sends
 * the ORIGINAL capture times, and is safe to repeat (the server de-duplicates by observation id).
 */
export interface Storage2 { getItem(k: string): string | null; setItem(k: string, v: string): void }
export interface Link { baseUrl: string; raceUuid: string; token: string }
export type FetchLike = (url: string, init: { method: string; headers: Record<string, string>; body?: BodyInit | string }) => Promise<{ ok: boolean; status: number; json(): Promise<any> }>;

export interface WireObservation {
  id: string; cameraId: string; trackId: number; capturedAt: number; uncertaintyMs: number; estimated: boolean; wave: number | null;
  reads: { model: string; strategy?: string; bib: string | null; confidence: number; reads: number }[];
  confidence: { bib: string; crossing: string; position: string } | null; hasEvidence: boolean;
}

/** Offline queue: observations wait here until the server has them. Capped, oldest dropped (and counted) beyond the cap. */
export class ObservationQueue {
  dropped = 0;
  /** Observations the server refused for their content; set aside, not retried. */
  rejected = 0;
  constructor(private storage: Storage2, private key = "vision.observationQueue", private cap = 2000) {}
  private read(): WireObservation[] { try { return JSON.parse(this.storage.getItem(this.key) ?? "[]"); } catch { return []; } }
  private write(list: WireObservation[]): void { try { this.storage.setItem(this.key, JSON.stringify(list)); } catch { /* full storage: keep what is in memory only */ } }
  get length(): number { return this.read().length; }
  /** Add or replace by id (a later read of the same crossing replaces the earlier entry). */
  put(o: WireObservation): void {
    const list = this.read().filter((x) => x.id !== o.id);
    list.push(o);
    while (list.length > this.cap) { list.shift(); this.dropped++; }
    this.write(list);
  }
  /** Sends in batches; returns how many left the queue. Stops at the first failure and keeps the rest. */
  async flush(link: Link, doFetch: FetchLike, batch = 50): Promise<number> {
    let sent = 0;
    for (;;) {
      const list = this.read();
      if (!list.length) return sent;
      const part = list.slice(0, batch);
      try {
        const r = await doFetch(`${link.baseUrl}/api/v1/races/${link.raceUuid}/vision/observations`, { method: "POST", headers: headers(link), body: JSON.stringify({ observations: part }) });
        if (!r.ok) {
          // Server trouble, sign-in or rate limit: keep everything and try later. A refusal of the CONTENT (400/422) must not block
          // the rest: send the items one by one and set aside only the ones the server will never accept.
          if (r.status !== 400 && r.status !== 422) return sent;
          if (part.length === 1) { this.rejected++; this.write(this.read().filter((x) => x.id !== part[0]!.id)); continue; }
          let progressed = false;
          for (const o of part) {
            const one = await doFetch(`${link.baseUrl}/api/v1/races/${link.raceUuid}/vision/observations`, { method: "POST", headers: headers(link), body: JSON.stringify({ observations: [o] }) }).catch(() => null);
            if (!one) return sent;
            if (one.ok) { sent++; progressed = true; this.write(this.read().filter((x) => x.id !== o.id)); }
            else if (one.status === 400 || one.status === 422) { this.rejected++; progressed = true; this.write(this.read().filter((x) => x.id !== o.id)); }
            else return sent;
          }
          if (!progressed) return sent;
          continue;
        }
      } catch { return sent; }
      const ids = new Set(part.map((x) => x.id));
      this.write(this.read().filter((x) => !ids.has(x.id)));
      sent += part.length;
    }
  }
}

const headers = (l: Link) => ({ "content-type": "application/json", authorization: `Bearer ${l.token}` });

export interface HeartbeatInput { cameraId: string; name: string; role: "front" | "rear"; position: string; evidenceCamera: boolean; models: string[]; health: Record<string, number | boolean | undefined> }
export interface HeartbeatAnswer { ok: boolean; status: number; limit: boolean; evidenceRequests: { id: string; observationId: string }[]; mode: string | null; evidenceCameraId: string | null; cameras: { cameraId: string; name: string; role: string; status: string }[] }

export async function sendHeartbeat(link: Link, hb: HeartbeatInput, doFetch: FetchLike): Promise<HeartbeatAnswer> {
  try {
    const r = await doFetch(`${link.baseUrl}/api/v1/races/${link.raceUuid}/vision/cameras/heartbeat`, { method: "POST", headers: headers(link), body: JSON.stringify(hb) });
    const body = r.ok ? await r.json().catch(() => ({})) : await r.json().catch(() => ({}));
    return { ok: r.ok, status: r.status, limit: r.status === 409 && (body?.error?.code ?? body?.code) === "camera_limit", evidenceRequests: r.ok ? body.evidenceRequests ?? [] : [], mode: r.ok ? body.mode ?? null : null, evidenceCameraId: r.ok ? body.evidenceCameraId ?? null : null, cameras: r.ok ? body.cameras ?? [] : [] };
  } catch { return { ok: false, status: 0, limit: false, evidenceRequests: [], mode: null, evidenceCameraId: null, cameras: [] }; }
}

/** Answers the judges' evidence requests from what is stored on this phone. `unavailable` when the photo is gone. */
export async function answerEvidence(link: Link, cameraId: string, requests: { id: string; observationId: string }[], getPhoto: (observationId: string) => Promise<Blob | null>, doFetch: FetchLike): Promise<number> {
  let answered = 0;
  for (const q of requests) {
    try {
      const photo = await getPhoto(q.observationId).catch(() => null);
      const base = `${link.baseUrl}/api/v1/races/${link.raceUuid}/vision/evidence/requests/${q.id}?cameraId=${cameraId}`;
      const r = await doFetch(photo ? base : `${base}&unavailable=1`, { method: "POST", headers: { authorization: `Bearer ${link.token}`, "content-type": "image/jpeg" }, body: photo ?? undefined });
      if (r.ok) answered++;
    } catch { /* the judge sees "pending", then it expires: asking again is the retry */ }
  }
  return answered;
}
