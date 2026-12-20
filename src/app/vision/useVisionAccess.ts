/**
 * Does the server let THIS user use VISION in THIS race, and in which mode? The server decides (master switch, customer entitlement,
 * verified platform administrator); everyone else gets `enabled:false`, and nothing of VISION is drawn. A failed request keeps the
 * last answer (a camera phone that loses signal keeps working) and never turns VISION on by itself.
 * One shared poll per race however many components ask (menu, LIVE button, modal).
 */
import { useEffect } from "react";
import { create } from "zustand";
import { isVisionMode, type VisionMode } from "../../shared/vision/modes";
import { readLinks } from "../services/live/liveBridge";
import { aggregateHealth, type Aggregate } from "./health";
import { useVisionMode } from "./mode";

export interface VisionAccess { enabled: boolean; mode: VisionMode | null; serverUuid: string | null; maxCameras: number; health: Aggregate }
const OFF: VisionAccess = { enabled: false, mode: null, serverUuid: null, maxCameras: 0, health: "amber" };
export const serverRaceOf = (localUuid: string): string | null => readLinks()[localUuid]?.serverRaceUuid ?? null;

const useAccessStore = create<{ byRace: Record<string, VisionAccess>; put(id: string, a: VisionAccess): void }>((set) => ({ byRace: {}, put: (id, a) => set((s) => ({ byRace: { ...s.byRace, [id]: a } })) }));

const EVERY_MS = 30_000;
const polls = new Map<string, { users: number; timer: ReturnType<typeof setInterval>; load: () => Promise<void> }>();

function makeLoader(localUuid: string): () => Promise<void> {
  return async () => {
    const serverUuid = serverRaceOf(localUuid);
    const put = useAccessStore.getState().put;
    if (!serverUuid || !import.meta.env.VITE_SERVER_URL) { put(localUuid, OFF); useVisionMode.getState().set(localUuid, null); return; }
    try {
      const { api, isSignedIn } = await import("../services/live/liveClient");
      if (!isSignedIn()) return;
      const s = await api<{ enabled: boolean; mode?: string; maxCameras?: number }>("GET", `/races/${serverUuid}/vision`);
      const mode = s.enabled && isVisionMode(s.mode) ? s.mode : null;
      useVisionMode.getState().set(localUuid, mode);
      if (!s.enabled) return put(localUuid, OFF);
      let health: Aggregate = "amber";
      try { health = aggregateHealth((await api<{ cameras: { status: "green" | "amber" | "red" }[] }>("GET", `/races/${serverUuid}/vision/cameras`)).cameras.map((c) => c.status)); } catch { /* keep amber */ }
      put(localUuid, { enabled: true, mode, serverUuid, maxCameras: s.maxCameras ?? 0, health });
    } catch (e) {
      // 404 = not for this user / race: off. Anything else (offline, 5xx): keep what was known.
      if ((e as { status?: number }).status === 404) { useVisionMode.getState().set(localUuid, null); put(localUuid, OFF); }
    }
  };
}

export function useVisionAccess(localUuid: string): VisionAccess {
  useEffect(() => {
    let p = polls.get(localUuid);
    if (!p) { const load = makeLoader(localUuid); p = { users: 0, load, timer: setInterval(() => void load(), EVERY_MS) }; polls.set(localUuid, p); void load(); }
    p.users++;
    return () => { const q = polls.get(localUuid); if (q && --q.users <= 0) { clearInterval(q.timer); polls.delete(localUuid); } };
  }, [localUuid]);
  return useAccessStore((s) => s.byRace[localUuid]) ?? OFF;
}
