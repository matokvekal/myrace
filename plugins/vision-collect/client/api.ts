/** The collector's calls to the API, over the app's one signed-in client (token refresh included). */
import type { Feed } from "../../../src/shared/collect/dataset";
import { api } from "../../../src/app/services/live/liveClient";
import type { CollectApi } from "./engine";

/** A request on a weak mobile link can hang for minutes and hold everything behind it: give up and try again later. */
function within<T>(ms: number, p: Promise<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(Object.assign(new Error("No answer from the server"), { status: 0, code: "offline" })), ms);
    p.then(resolve, reject).finally(() => clearTimeout(timer));
  });
}
const SHORT = 20_000, LONG = 60_000;

const of = (raceUuid: string) => `/races/${raceUuid}/collect`;

export const collectApi: CollectApi = {
  feed: (raceUuid, after) => within(SHORT, api<Feed>("GET", `${of(raceUuid)}/feed?after=${after}`)),
  heartbeat: (raceUuid, body) => within(SHORT, api<{ serverTime: number }>("POST", `${of(raceUuid)}/heartbeat`, body)),
  async frame(f, blob) {
    const q = new URLSearchParams({
      cameraId: f.cameraId, capturedAt: String(Math.round(f.t)), width: String(f.w), height: String(f.h),
      sha256: f.sha256, clockOffsetMs: String(f.clockOffsetMs),
      clockRttMs: String(f.clockRttMs), seq: String(f.seq), intervalMs: String(f.intervalMs),
    });
    await within(LONG, api("PUT", `${of(f.raceUuid)}/frames/${f.id}?${q}`, blob));
  },
  async observations(raceUuid, cameraId, observations) { await within(LONG, api("POST", `${of(raceUuid)}/observations`, { cameraId, observations })); },
  async gaps(raceUuid, cameraId, gaps) {
    await within(SHORT, api("POST", `${of(raceUuid)}/gaps`, { cameraId, gaps: gaps.map(({ id, from, to, reason }) => ({ id, from, to, reason })) }));
  },
};

export async function sha256Hex(blob: Blob): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", await blob.arrayBuffer());
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
