/**
 * The race's Studio content on a TV screen. Loaded when the feed's revision moves; removed at once on an
 * emergency stop, and after 10 minutes without the server confirming it.
 */
import { useEffect, useState } from "react";
import { NO_BROADCAST, type BroadcastPayload, type BroadcastStamp } from "../../../shared/broadcast/studio";
import { fetchPublicBroadcast } from "@/services/live/publicRace";

export const CONTENT_MAX_AGE_MS = 10 * 60_000;

export function useBroadcastContent(token: string, stamp: (BroadcastStamp & { at: number }) | null): BroadcastPayload | null {
  const [content, setContent] = useState<{ token: string; payload: BroadcastPayload } | null>(null);
  const rev = stamp?.rev ?? null;
  const stopped = !!stamp?.stopped;
  const at = stamp?.at ?? 0;
  const have = content?.token === token ? content.payload.rev : null;
  const [, setTick] = useState(0);

  useEffect(() => {
    if (rev == null || stopped || have === rev) return;
    let alive = true;
    // A failure is retried when the server next confirms the stamp (`at`).
    fetchPublicBroadcast(token)
      .then((payload) => alive && setContent({ token, payload }))
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [token, rev, stopped, have, at]);

  useEffect(() => {
    const t = setInterval(() => setTick((n) => n + 1), 30_000);
    return () => clearInterval(t);
  }, []);

  // An emergency stop forgets what was loaded, so resuming loads it again.
  useEffect(() => {
    if (stopped) setContent(null);
  }, [stopped]);

  if (rev == null || Date.now() - at > CONTENT_MAX_AGE_MS) return null;
  if (stopped) return { ...NO_BROADCAST, rev, stopped: true };
  return content?.token === token ? content.payload : null;
}
