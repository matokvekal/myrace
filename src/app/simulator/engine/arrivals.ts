/**
 * Simulated rider arrivals. A pure planner: it only says WHO crosses the line and WHEN; recording is
 * done by the LIVE screen itself. Another simulated source (audio, vision, RFID, a plugin) would
 * plug in here by consuming the same `Arrival`s; none is implemented.
 */
import type { RiderProps } from "../../types/types";

export interface Arrival {
  riderId: number;
  bib: number;
  at: number;
}

interface Planned {
  laps: number;
  at: number;
}

const onCourse = (r: RiderProps) =>
  r.raceStatus === "running" && r.status === "standing" && !!r.timeStartRace && !!r.bibNumber;

/** About 4–5 minutes per lap, always the same for the same bib and lap (repeatable practice). */
export const lapMs = (bib: number, lap: number) => (250 + ((bib * 37) % 41) + ((bib * 13 + lap * 7) % 15)) * 1000;

function lapStart(r: RiderProps, now: number): number {
  if (r.lapsCounter > 0 && r.timeArrive) return new Date(r.timeArrive).getTime();
  const [h, m, s] = String(r.timeStartRace).split(":").map(Number);
  const d = new Date(now);
  d.setHours(h, m, s || 0, 0);
  return d.getTime();
}

export function createArrivalPlanner() {
  const plan = new Map<number, Planned>();
  return {
    /** The riders of this wave due at `now`, earliest first. They stay due until their lap count moves. */
    due(riders: RiderProps[], wave: number, now: number): Arrival[] {
      const out: Arrival[] = [];
      for (const r of riders) {
        if (r.heat !== wave || !onCourse(r)) {
          plan.delete(r.id);
          continue;
        }
        let next = plan.get(r.id);
        if (!next || next.laps !== r.lapsCounter) {
          let at = lapStart(r, now) + lapMs(r.bibNumber, r.lapsCounter + 1);
          // A prepared snapshot is already late: spread those riders out instead of one big bunch.
          if (at <= now) at = now + 5000 + ((r.bibNumber * 29) % 60) * 1000;
          next = { laps: r.lapsCounter, at };
          plan.set(r.id, next);
        }
        if (next.at <= now) out.push({ riderId: r.id, bib: r.bibNumber, at: next.at });
      }
      return out.sort((a, b) => a.at - b.at || a.bib - b.bib);
    },
    /** A tap that did not record (minimum lap time, an open window): try again a little later. */
    postpone(riderId: number, until: number) {
      const p = plan.get(riderId);
      if (p) p.at = until;
    },
  };
}
