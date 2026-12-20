/**
 * Whether the side menu shows "Broadcast Studio": only when the server says this account holds a Studio
 * permission. Asked when the menu opens. Signed out, offline, feature off or any error = hidden.
 */
import { useEffect, useState } from "react";
import { studio } from "./api";

export function useStudioEntry(userId: string | null, menuOpen: boolean): boolean {
  const [answer, setAnswer] = useState<{ userId: string; allowed: boolean } | null>(null);
  useEffect(() => {
    if (!userId || !menuOpen) return;
    let alive = true;
    studio
      .me()
      .then((me) => alive && setAnswer({ userId, allowed: !!me?.orgs?.some((o) => o.canAdvertise || o.canRiderContent) }))
      .catch(() => alive && setAnswer({ userId, allowed: false }));
    return () => {
      alive = false;
    };
  }, [userId, menuOpen]);
  // Never another account's answer.
  return !!userId && answer?.userId === userId && answer.allowed;
}
