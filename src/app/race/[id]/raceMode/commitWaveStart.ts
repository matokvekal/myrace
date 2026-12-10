/**
 * GO of a start group, saved all at once (TASK-016).
 *
 * The saved waves, the race, the categories, the riders and, on a shared race, the Actions waiting to be sent
 * go into ONE IndexedDB transaction. A reload or a closed app during GO leaves the start group either not
 * started or fully started, never a "running" category with nobody on course. The screen is updated only after
 * the transaction is saved, so what the judge sees as started is on the device.
 *
 * The start rules are unchanged; they are the ones StartManager applied write by write before.
 */
import { initIndexedDB } from "@/stores/indexDb/indexedDbHelper";
import useCategoryStore from "@/stores/categoryStore";
import useRiderStore, { trackRiderWrite } from "@/stores/ridersStore";
import useRaceStore from "@/stores/racesStore";
import { isLiveRace, liveAllows } from "@/services/live/liveBridge";
import { isRaceUuidFinalized } from "@/utils/raceLock";
import type { CategoryProps, RaceProps, RiderProps } from "@/types/types";
import { freezeDerivedWaves, riderInCategory } from "../schedule/Schedule";
import { startRiderPatch } from "./startRiders";

export interface StartRequest {
  raceUuid: string;
  categoryIds: number[];
  /** The screen's categories, for one the store does not hold. */
  fallback: CategoryProps[];
  fallbackWave: number;
  /** The commissaire confirmed starting alongside a wave still on course. */
  overlap: boolean;
  /** HH:MM:SS of the GO. */
  startClock: string;
  /** A rider of an already finished category who is still on the road. */
  closeOut: (r: RiderProps) => RiderProps;
}

/** A change to one stored row, re-applicable to a newer copy of that row. */
type Change<T> = { row: T; apply: (current: T) => T };

export function planWaveStart(raceCats: CategoryProps[], raceRiders: RiderProps[], req: StartRequest, freeze = true) {
  const frozen = freeze ? freezeDerivedWaves(raceCats) : [];
  const byId = new Map(raceCats.map((c) => [c.id, c]));
  const categoryChanges = new Map<number, Change<CategoryProps>>();
  // `patch` is read again at apply time: the sync layer may give a frozen category its shared uuid.
  const change = (row: CategoryProps, patch: () => Partial<CategoryProps>) => {
    const before = categoryChanges.get(row.id);
    const apply = (c: CategoryProps) => ({ ...(before ? before.apply(c) : c), ...patch() });
    categoryChanges.set(row.id, { row: before?.row ?? row, apply });
    byId.set(row.id, { ...(byId.get(row.id) ?? row), ...patch() });
  };
  for (const c of frozen) change(byId.get(c.id)!, () => ({ heat: c.heat, ...(c.uuid ? { uuid: c.uuid } : {}) }));

  const groupCats = req.categoryIds
    .map((id) => byId.get(id) ?? req.fallback.find((c) => c.id === id))
    .filter(Boolean) as CategoryProps[];
  // Shared race: one WaveStarted for this start group (the server stamps the start time).
  const payload = {
    heat: groupCats[0]?.heat ?? req.fallbackWave,
    categoryUuids: groupCats.filter((c) => c.status === "upcoming" && c.uuid).map((c) => c.uuid!),
    ...(req.overlap ? { overlap: true as const } : {}),
  };

  const starting = groupCats.filter((c) => c.status === "upcoming");
  const startable = (cat: CategoryProps) => raceRiders.filter((r) => riderInCategory(r, cat) && r.status !== "DNS");
  for (const cat of starting) {
    const count = startable(cat).length;
    change(cat, () => ({ status: "running", lapsCounter: 0, riders: count }));
  }

  const riderChanges = new Map<number, Change<RiderProps>>();
  // Clear the track from the previous wave: any rider whose category already finished but who is still
  // "running" is finalized now, so a new wave leaves no ghosts on Live. Credited as finishers on the laps
  // they completed, never DNF. Never on a confirmed overlap: that must not close unfinished riders.
  const allCats = [...byId.values()];
  for (const r of req.overlap ? [] : raceRiders) {
    if (r.raceStatus !== "running") continue;
    if (allCats.find((c) => riderInCategory(r, c))?.status === "finished") riderChanges.set(r.id, { row: r, apply: req.closeOut });
  }
  for (const cat of starting) {
    startable(cat).forEach((r, i) => {
      // Only the start fields change (see startRiderPatch); a rider marked DNS meanwhile stays DNS.
      riderChanges.set(r.id, { row: r, apply: (c) => (c.status === "DNS" ? c : startRiderPatch(c, req.startClock, i)) });
    });
  }
  return { frozen, categories: [...byId.values()], categoryChanges, riderChanges, payload };
}

/** One GO at a time per race: a second call reads the result of the first, never the state before it. */
const queue = new Map<string, Promise<unknown>>();

export function commitWaveStart(req: StartRequest): Promise<"started" | "refused"> {
  const prev = queue.get(req.raceUuid) ?? Promise.resolve();
  const next = prev.catch(() => undefined).then(() => commitNow(req));
  queue.set(req.raceUuid, next.catch(() => undefined));
  return next;
}

async function commitNow(req: StartRequest): Promise<"started" | "refused"> {
  const { raceUuid } = req;
  if (isRaceUuidFinalized(raceUuid)) return "refused";
  const live = isLiveRace(raceUuid) ? await import("@/services/live/liveClient") : null;
  const db = await initIndexedDB();
  try {
    // From here until every write is in the transaction there is NO await: one fresh read, one write.
    const raceCats = useCategoryStore.getState().categories.filter((c) => c.raceUuid === raceUuid);
    const raceRiders = useRiderStore.getState().riders.filter((r) => r.raceUuid === raceUuid);
    const race = useRaceStore.getState().races.find((r) => r.uuid === raceUuid);

    let plan = planWaveStart(raceCats, raceRiders, req);
    if (live && !liveAllows(raceUuid, "WaveStarted", plan.payload)) return "refused";
    // The waves derived from start times are queued before the GO (the server starts categories by wave).
    const actions = live?.prepareStartActions(
      raceUuid,
      raceCats.filter((c) => plan.frozen.some((f) => f.id === c.id)),
      plan.frozen,
      plan.payload.categoryUuids.length ? plan.payload : null,
    );
    if (actions && !actions.freezeAllowed) plan = planWaveStart(raceCats, raceRiders, req, false);

    const categoryRows = [...plan.categoryChanges.values()].map((c) => c.apply(c.row));
    const riderRows = [...plan.riderChanges.values()].map((c) => c.apply(c.row));
    const raceRow: RaceProps | undefined = race && { ...race, status: "running" };

    // A rider load in flight must not put the pre-start rows back.
    const done = trackRiderWrite(riderRows.map((r) => r.id));
    try {
      const stores = ["races", "categories", "riders", ...(actions?.entries.length ? ["live_outbox"] : [])];
      const tx = db.transaction(stores, "readwrite");
      const writes: Promise<unknown>[] = [tx.done];
      try {
        for (const e of actions?.entries ?? []) writes.push(tx.objectStore("live_outbox").put!(e));
        if (raceRow) writes.push(tx.objectStore("races").put!(raceRow));
        for (const c of categoryRows) writes.push(tx.objectStore("categories").put!(c));
        for (const r of riderRows) writes.push(tx.objectStore("riders").put!(r));
      } catch (err) {
        // Nothing of a start that cannot be saved completely is kept.
        for (const w of writes) void w.catch(() => undefined);
        tx.abort();
        throw err;
      }
      await Promise.all(writes);

      // Saved. Now the screen, applied to the CURRENT rows: a remote change may have arrived meanwhile.
      const newer = { categories: [] as CategoryProps[], riders: [] as RiderProps[] };
      useRiderStore.setState((s) => {
        const updated: RiderProps[] = [];
        for (const current of s.riders) {
          const c = plan.riderChanges.get(current.id);
          if (!c) continue;
          const next = c.apply(current);
          updated.push(next);
          if (current !== c.row) newer.riders.push(next);
        }
        const ids = new Set(updated.map((r) => r.id));
        // Updated riders move to the end, as updateAllRiders does (the Live screen relies on it).
        return { riders: [...s.riders.filter((r) => !ids.has(r.id)), ...updated] };
      });
      useCategoryStore.setState((s) => {
        const byId = new Map(s.categories.map((c) => [c.id, c]));
        for (const [id, c] of plan.categoryChanges) {
          const current = byId.get(id) ?? c.row;
          const next = c.apply(current);
          byId.set(id, next);
          if (current !== c.row) newer.categories.push(next);
        }
        return { categories: [...byId.values()] };
      });
      if (raceRow) useRaceStore.setState((s) => ({ races: s.races.map((r) => (r.uuid === raceUuid ? { ...r, status: "running" } : r)) }));
      actions?.queued();

      // A row that changed while the start was being saved was written without the GO: save it as shown now.
      if (newer.categories.length || newer.riders.length) {
        try {
          const fix = db.transaction(["categories", "riders"], "readwrite");
          await Promise.all([
            ...newer.categories.map((c) => fix.objectStore("categories").put(c)),
            ...newer.riders.map((r) => fix.objectStore("riders").put(r)),
            fix.done,
          ]);
        } catch (err) {
          // The start itself IS saved: never report it as failed.
          console.error("Wave start saved; a change that arrived meanwhile was not re-saved:", err);
        }
      }
    } finally {
      done();
    }
    return "started";
  } finally {
    db.close();
  }
}
