/**
 * May this account see VISION COLLECT? The server decides (private beta: one verified Google account); everyone else is answered
 * 404 and nothing is drawn. The last positive answer is remembered for that account, so a camera phone that reloads without signal
 * keeps working. The server still checks every request. The live client is loaded only in a server build.
 */
import { useEffect, useState } from "react";

const KEY = "commissaire.collect.access";
const answers = new Map<string, Promise<boolean>>();
const client = () => import("../../../src/app/services/live/liveClient");

function ask(userId: string): Promise<boolean> {
  let p = answers.get(userId);
  if (!p) {
    p = (async () => {
      try {
        await (await client()).api("GET", "/collect/access");
        localStorage.setItem(KEY, userId);
        return true;
      } catch (e) {
        if ((e as { status?: number }).status === 404) {
          if (localStorage.getItem(KEY) === userId) localStorage.removeItem(KEY);
          return false;
        }
        answers.delete(userId); // offline or a server error: ask again next time
        return localStorage.getItem(KEY) === userId;
      }
    })();
    answers.set(userId, p);
  }
  return p;
}

/** null = not known yet. */
export function useCollectAccess(): boolean | null {
  const [allowed, setAllowed] = useState<boolean | null>(import.meta.env.VITE_SERVER_URL ? null : false);
  useEffect(() => {
    if (!import.meta.env.VITE_SERVER_URL) return;
    let alive = true, off: (() => void) | undefined, current: string | null | undefined;
    void client().then(({ useLiveStore }) => {
      if (!alive) return;
      const check = () => {
        const userId = useLiveStore.getState().user?.id;
        const id = userId ? String(userId) : null;
        if (id === current) return;
        current = id;
        if (!id) return setAllowed(false);
        if (localStorage.getItem(KEY) === id) setAllowed(true);
        void ask(id).then((v) => { if (alive && current === id) setAllowed(v); });
      };
      check();
      off = useLiveStore.subscribe(check);
    });
    return () => { alive = false; off?.(); };
  }, []);
  return allowed;
}
