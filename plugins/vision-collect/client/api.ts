/** The collector's calls to the API, over the app's one signed-in client (token refresh included). */
import type { Feed } from "../../../src/shared/collect/dataset";
import { api } from "../../../src/app/services/live/liveClient";
import type { CollectApi } from "./engine";

const of = (raceUuid: string) => `/races/${raceUuid}/collect`;

export const collectApi: CollectApi = {
  feed: (raceUuid, after) => api<Feed>("GET", `${of(raceUuid)}/feed?after=${after}`),
  heartbeat: (raceUuid, body) => api("POST", `${of(raceUuid)}/heartbeat`, body),
  async frame(f, blob) {
    const q = new URLSearchParams({
      cameraId: f.cameraId, capturedAt: String(Math.round(f.t)), width: String(f.w), height: String(f.h),
      sha256: f.sha256, clockOffsetMs: String(f.clockOffsetMs),
      clockRttMs: String(f.clockRttMs), seq: String(f.seq), intervalMs: String(f.intervalMs),
    });
    await api("PUT", `${of(f.raceUuid)}/frames/${f.id}?${q}`, blob);
  },
  async observations(raceUuid, cameraId, observations) { await api("POST", `${of(raceUuid)}/observations`, { cameraId, observations }); },
  async gaps(raceUuid, cameraId, gaps) {
    await api("POST", `${of(raceUuid)}/gaps`, { cameraId, gaps: gaps.map(({ id, from, to, reason }) => ({ id, from, to, reason })) });
  },
};

export async function sha256Hex(blob: Blob): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", await blob.arrayBuffer());
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
