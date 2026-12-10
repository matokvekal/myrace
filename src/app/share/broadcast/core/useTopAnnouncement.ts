/**
 * Automatic Race TV: when a category's top N becomes settled, it gets one short presentation. Returns the category on
 * air, or null. Nothing already settled when the screen opens is replayed; a category that reopens (a correction) or
 * whose places change is presented again.
 */
import { useEffect, useRef, useState } from "react";
import { decidedCategories, type CategoryFight } from "../model/decided";
import type { BroadcastSnapshot } from "./types";

const placesOf = (f: CategoryFight) => f.top.map((e) => e.uuid).join(",");

export function useTopAnnouncement(s: BroadcastSnapshot, ms: number, enabled: boolean): string | null {
  const seen = useRef<Map<string, string> | null>(null);
  const [, setDone] = useState(0);
  const decided = decidedCategories(s);
  if (seen.current === null && s.categories.length) seen.current = new Map(decided.map((f) => [f.category.uuid, placesOf(f)]));
  const known = seen.current;
  if (known) {
    for (const uuid of [...known.keys()]) if (!decided.some((f) => f.category.uuid === uuid)) known.delete(uuid);
    if (!enabled) for (const f of decided) known.set(f.category.uuid, placesOf(f));
  }
  const pending = known && enabled && s.phase !== "finished" && s.freshness === "fresh" ? decided.find((f) => known.get(f.category.uuid) !== placesOf(f)) : undefined;
  const key = pending ? `${pending.category.uuid}|${placesOf(pending)}` : null;
  useEffect(() => {
    if (!key) return;
    const [uuid, places] = key.split("|");
    const t = setTimeout(() => {
      seen.current?.set(uuid, places);
      setDone((n) => n + 1);
    }, ms);
    return () => clearTimeout(t);
  }, [key, ms]);
  return pending?.category.uuid ?? null;
}
