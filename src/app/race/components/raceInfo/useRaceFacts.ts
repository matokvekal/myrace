/**
 * What a race really holds, for the race card of both appearances. A field that was never filled in is empty
 * and is not shown: nothing here is a placeholder.
 */
import { useEffect } from "react";
import type { RaceProps } from "@/types/types";
import useRiderStore from "@/stores/ridersStore";
import { safeHttpUrl } from "@/utils/safeUrl";

export function useRaceFacts(race: RaceProps) {
  const getRiders = useRiderStore((s) => s.getRiders);
  useEffect(() => {
    void getRiders(race.uuid);
  }, [race.uuid, getRiders]);
  const riders = useRiderStore((s) => s.riders.reduce((n, r) => n + (r.raceUuid === race.uuid ? 1 : 0), 0));
  const text = (v: unknown) => (typeof v === "string" ? v.trim() : "");
  return {
    riders,
    location: text(race.location),
    kind: [text(race.raceType), text(race.type), text(race.level)].filter(Boolean).join(" · "),
    distance: Number(race.distance) > 0 ? Number(race.distance) : null,
    manager: text(race.manager) || text(race.orgenizer),
    rulesUrl: text(race.takanon) ? safeHttpUrl(text(race.takanon)) || null : null,
  };
}
