/**
 * Does the server let THIS user use VISION in THIS race, and in which mode? The server decides (master switch, customer entitlement,
 * verified platform administrator); everyone else gets `enabled:false`, and nothing of VISION is drawn. A failed request keeps the
 * last answer (a camera phone that loses signal keeps working) and never turns VISION on by itself.
 */
import { useEffect, useState } from "react";
import { isVisionMode, type VisionMode } from "../../shared/vision/modes";
import { readLinks } from "../services/live/liveBridge";
import { useVisionMode } from "./mode";

export interface VisionAccess { enabled: boolean; mode: VisionMode | null; serverUuid: string | null; maxCameras: number }
const OFF: VisionAccess = { enabled: false, mode: null, serverUuid: null, maxCameras: 0 };
export const serverRaceOf = (localUuid: string): string | null => readLinks()[localUuid]?.serverRaceUuid ?? null;

export function useVisionAccess(localUuid: string, everyMs = 30_000): VisionAccess {
  const [a, setA] = useState<VisionAccess>(OFF);
  useEffect(() => {
    const serverUuid = serverRaceOf(localUuid);
    if (!serverUuid || !import.meta.env.VITE_SERVER_URL) { setA(OFF); useVisionMode.getState().set(localUuid, null); return; }
    let alive = true;
    const load = async (): Promise<void> => {
      try {
        const { api, isSignedIn } = await import("../services/live/liveClient");
        if (!isSignedIn()) return;
        const s = await api<{ enabled: boolean; mode?: string; maxCameras?: number }>("GET", `/races/${serverUuid}/vision`);
        if (!alive) return;
        const mode = s.enabled && isVisionMode(s.mode) ? s.mode : null;
        useVisionMode.getState().set(localUuid, mode);
        setA(s.enabled ? { enabled: true, mode, serverUuid, maxCameras: s.maxCameras ?? 0 } : OFF);
      } catch (e) {
        // 404 = not for this user / race: off. Anything else (offline, 5xx): keep what was known.
        if (alive && (e as { status?: number }).status === 404) { useVisionMode.getState().set(localUuid, null); setA(OFF); }
      }
    };
    void load();
    const t = setInterval(() => void load(), everyMs);
    return () => { alive = false; clearInterval(t); };
  }, [localUuid, everyMs]);
  return a;
}
