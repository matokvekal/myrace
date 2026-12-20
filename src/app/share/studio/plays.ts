/**
 * Playback totals of one venue screen: kept in memory, sent once a minute and when the page closes.
 * No retries: a lost report under-counts rather than counting twice.
 */
import type { PlayPlacement, RecordPlay } from "./context";

const API = `${String(import.meta.env.VITE_SERVER_URL ?? "").replace(/\/$/, "")}/api/v1/screen/plays`;
export const FLUSH_MS = 60_000;

export function createPlayRecorder(token: string, key: string) {
  const totals = new Map<string, { itemId: string; placement: PlayPlacement; plays: number; seconds: number }>();
  const record: RecordPlay = (itemId, placement, seconds) => {
    const k = `${itemId}|${placement}`;
    const t = totals.get(k) ?? { itemId, placement, plays: 0, seconds: 0 };
    totals.set(k, { ...t, plays: t.plays + 1, seconds: t.seconds + seconds });
  };
  const flush = () => {
    if (!totals.size) return;
    const plays = [...totals.values()].slice(0, 100).map((p) => ({ ...p, plays: Math.min(p.plays, 100), seconds: Math.min(p.seconds, 2000) }));
    totals.clear();
    void fetch(API, { method: "POST", credentials: "omit", keepalive: true, headers: { "content-type": "application/json" }, body: JSON.stringify({ token, key, plays }) }).catch(() => undefined);
  };
  const timer = setInterval(flush, FLUSH_MS);
  window.addEventListener("pagehide", flush);
  return {
    record,
    flush,
    close: () => {
      clearInterval(timer);
      window.removeEventListener("pagehide", flush);
      flush();
    },
  };
}
