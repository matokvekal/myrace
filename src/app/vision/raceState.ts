/**
 * Where the race is, for the camera. The camera follows it by itself (nothing to select, start or stop on the camera device):
 *   before   : the race has not started. The camera shows what it sees so it can be positioned; nothing is registered, recorded or heard.
 *   active   : at least one wave has started and the race is not over. Crossings are recognised, validated and registered through the
 *              shared race engine; WHICH riders count (overlapping waves, START LOOP rules, finished riders) is decided per rider by the
 *              engine's own `isRacing`, never by the camera.
 *   finished : Finish Race was done, or every category of the race has finished. Registration and evidence recording stop.
 */
import type { CategoryProps, RaceProps } from "@/types/types";
import type { RaceState } from "../../../plugins/vision/embed/protocol";

export type { RaceState };

export function raceStateOf(race: Pick<RaceProps, "status" | "finalized"> | undefined, categories: Pick<CategoryProps, "status">[]): RaceState {
  if (!race) return "before";
  if (race.finalized || race.status === "finished") return "finished";
  if (race.status !== "running") return categories.some((c) => c.status === "running") ? "active" : "before";
  // Running race: over only when it has categories and every one of them has finished.
  return categories.length > 0 && categories.every((c) => c.status === "finished") ? "finished" : "active";
}
