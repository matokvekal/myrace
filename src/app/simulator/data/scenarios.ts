/**
 * The simulated data provider: puts ONE prepared race into the (sandboxed) stores for the chosen
 * stage. Built on the app's demo race; every stage is a different moment of the same race day.
 * Runs only inside the simulator's app frame.
 */
import { DEMO_RACE_UUID, DEMO_LIVE_ONBOARD_KEY, seedDemoRace } from "../../utils/demoSeed";
import { initIndexedDB } from "../../stores/indexDb/indexedDbHelper";
import useRaceStore from "../../stores/racesStore";
import useCategoryStore from "../../stores/categoryStore";
import useRiderStore from "../../stores/ridersStore";
import type { CategoryProps, RiderProps } from "../../types/types";
import type { StageId } from "../stages";
import { lapMs } from "../engine/arrivals";

export const TRAINING_RACE_UUID = DEMO_RACE_UUID;

const pad = (n: number) => String(n).padStart(2, "0");
const clockStr = (d: Date) => `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
const mmss = (ms: number) => `${pad(Math.floor(ms / 60000))}:${pad(Math.floor((ms % 60000) / 1000))}`;

const sameCategory = (r: RiderProps, c: CategoryProps) => r.category === c.name && (r.subCategory ?? null) === (c.subCategory ?? null);

/** Nobody has started: every category upcoming; `checked` says who is already checked in. */
export function notStarted(categories: CategoryProps[], riders: RiderProps[], checked: (r: RiderProps) => boolean) {
  return {
    categories: categories.map((c) => ({ ...c, status: "upcoming" as const, lapsCounter: 0, startedAt: undefined, finishedAt: undefined })),
    riders: riders.map((r) => ({
      ...r,
      checked: checked(r),
      raceStatus: "upcoming" as const,
      status: "standing" as const,
      lapsCounter: 0,
      lapsDetails: [],
      timeStartRace: null,
      timeArrive: null,
      elapsedLastLap: null,
      elapsedTimeFromStart: null,
      position_category: 0,
      position_race: 0,
    })),
  };
}

/**
 * The categories chosen by `lapsDone` are on course (or, when `finished`, done), with `lapsDone`
 * laps each, ending just before `now`. Positions follow the app's rule: laps, then total time.
 */
export function onCourse(
  categories: CategoryProps[],
  riders: RiderProps[],
  now: number,
  lapsDone: (c: CategoryProps) => number | null,
  finished = false
) {
  const outRiders = riders.map((r) => ({ ...r }));
  const outCategories = categories.map((c) => ({ ...c }));
  for (const category of outCategories) {
    const laps = lapsDone(category);
    if (laps == null) continue;
    const members = outRiders.filter((r) => sameCategory(r, category));
    const times = members.map((r) => Array.from({ length: laps }, (_, i) => lapMs(r.bibNumber, i + 1)));
    const totals = times.map((t) => t.reduce((a, b) => a + b, 0));
    const startAt = now - Math.max(...totals, 0) - 20_000;
    const ranked = members.map((_, i) => i).sort((a, b) => totals[a] - totals[b]);
    category.status = finished ? "finished" : "running";
    category.lapsCounter = laps;
    category.finishedAt = finished ? now : undefined;
    ranked.forEach((i, place) => {
      const rider = members[i];
      let t = startAt;
      rider.lapsDetails = times[i].map((ms, n) => {
        const lapStart = new Date(t);
        t += ms;
        return { lap: n + 1, startTime: lapStart, endTime: new Date(t), lapTime: mmss(ms), position: place + 1 };
      });
      rider.checked = true;
      rider.status = finished ? "finished" : "standing";
      rider.raceStatus = finished ? "finished" : "running";
      rider.timeStartRace = clockStr(new Date(startAt));
      rider.lapsCounter = laps;
      rider.timeArrive = new Date(t).toISOString();
      rider.elapsedLastLap = mmss(times[i][laps - 1] ?? 0);
      rider.elapsedTimeFromStart = mmss(totals[i]);
      rider.position_category = place + 1;
    });
  }
  return { categories: outCategories, riders: outRiders };
}

export function stageData(stage: StageId, categories: CategoryProps[], riders: RiderProps[], now: number) {
  switch (stage) {
    case "full":
    case "schedule":
      return notStarted(categories, riders, () => false);
    case "checkin":
      // Half of wave 1 is already checked in.
      return notStarted(categories, riders, (r) => r.heat === 1 && r.bibNumber % 2 === 0);
    case "start":
      return notStarted(categories, riders, (r) => r.heat === 1);
    case "finish": {
      // Wave 1 one lap from the end: the next crossings ring the bell and finish.
      const all = notStarted(categories, riders, (r) => r.heat === 1);
      return onCourse(all.categories, all.riders, now, (c) => (c.heat === 1 ? Math.max(1, (c.laps ?? 2) - 1) : null));
    }
    case "results": {
      const all = notStarted(categories, riders, () => true);
      const done = onCourse(all.categories, all.riders, now, (c) => c.laps ?? 1, true);
      // One of each, as on a real day.
      const out = done.riders.map((r) =>
        r.bibNumber === 4 ? { ...r, status: "DNF" as const } : r.bibNumber === 54 ? { ...r, status: "DSQ" as const } : r
      );
      return { categories: done.categories, riders: out };
    }
    default:
      return { categories, riders }; // live, keypad, board: the demo's own mid-race moment
  }
}

/** Writes the stage into the sandboxed database and stores. */
export async function loadScenario(stage: StageId): Promise<void> {
  await seedDemoRace(true);
  sessionStorage.setItem(DEMO_LIVE_ONBOARD_KEY, "1"); // the demo's "jump to LIVE" is not wanted here

  const data = stageData(
    stage,
    useCategoryStore.getState().categories.filter((c) => c.raceUuid === TRAINING_RACE_UUID),
    useRiderStore.getState().riders.filter((r) => r.raceUuid === TRAINING_RACE_UUID),
    Date.now()
  );

  const db = await initIndexedDB();
  const tx = db.transaction(["categories", "riders"], "readwrite");
  for (const c of data.categories) await tx.objectStore("categories").put(c);
  for (const r of data.riders) await tx.objectStore("riders").put(r);
  await tx.done;
  db.close();
  useCategoryStore.setState({ categories: data.categories });
  useRiderStore.setState({ riders: data.riders, lastFetchedRaceUuid: TRAINING_RACE_UUID });

  await useRaceStore.getState().getRaces();
  const race = useRaceStore.getState().races.find((r) => r.uuid === TRAINING_RACE_UUID);
  if (race) await useRaceStore.getState().updateRace({ ...race, name: "Training Race" });
}
