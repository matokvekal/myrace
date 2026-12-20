import { describe, it, expect } from "vitest";

/**
 * TASK-016, sync between judges: what a start puts in the queue (saved waves, then WaveStarted) is applied by
 * the SAME engine the server runs, and gives the state the starting device already shows. A second judge's GO
 * for the same start, sent after it, changes nothing.
 */
import { applyAction } from "../../../../../shared/race/engine";
import type { RaceAction } from "../../../../../shared/race/actions";
import type { RaceState, SharedCategory, SharedRider } from "../../../../../shared/race/state";
import { makeCategory, makeRider } from "@/test/factories";
import { planWaveStart } from "../commitWaveStart";
import type { CategoryProps, RiderProps } from "@/types/types";

const RACE = "00000000-0000-4000-8000-00000000a099";
const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

const categories = ["Elite", "Masters"].map((name, i) =>
  makeCategory({ id: i + 1, uuid: uuid(i + 1), raceUuid: RACE, name, heat: 0, laps: 3, startTime: "09:00", status: "upcoming" }));
const riders = [1, 2, 3, 4].map((i) =>
  makeRider({ id: 100 + i, uuid: uuid(100 + i), raceUuid: RACE, category: i <= 2 ? "Elite" : "Masters", heat: 0, bibNumber: i, checked: true, status: i === 4 ? "DNS" : "standing" }));

const serverState = (): RaceState => ({
  race: { uuid: RACE, status: "upcoming", ownerUserId: "owner" } as RaceState["race"],
  categories: Object.fromEntries(categories.map((c) => [c.uuid!, { ...c } as unknown as SharedCategory])),
  riders: Object.fromEntries(riders.map((r) => [r.uuid!, { ...r } as unknown as SharedRider])),
});

const action = (type: string, payload: unknown, at: string) =>
  ({ actionId: crypto.randomUUID(), raceUuid: RACE, type, payload, deviceTime: at, clockOffsetMs: 0, deviceId: "d", protocolVersion: 1 }) as unknown as RaceAction;

const queueOf = (plan: ReturnType<typeof planWaveStart>, at: string) => [
  ...plan.frozen.map((c) => action("CategoryEdited", { categoryUuid: c.uuid, changes: { heat: c.heat } }, at)),
  action("WaveStarted", plan.payload, at),
];

const request = (startClock: string, overlap = false) => ({
  raceUuid: RACE, categoryIds: [1, 2], fallback: [] as CategoryProps[], fallbackWave: 1, overlap, startClock, closeOut: (r: RiderProps) => r,
});

function apply(state: RaceState, list: RaceAction[], atMs: number) {
  for (const a of list) {
    const result = applyAction(state, a, atMs);
    expect(result.applied, `${a.type} ${JSON.stringify(a.payload)}`).toBe(true);
  }
}

describe("the queued start on the server matches the starting device", () => {
  it("categories, waves, race status and riders on course agree; a second judge's GO changes nothing", () => {
    const device = planWaveStart(categories, riders, request("09:00:00"));
    const server = serverState();
    apply(server, queueOf(device, "2026-12-05T09:00:00"), 1_000);

    for (const c of device.categories) {
      expect([server.categories[c.uuid!].status, server.categories[c.uuid!].heat]).toEqual([c.status, c.heat]);
    }
    expect(server.race.status).toBe("running");
    const onCourseDevice = [...device.riderChanges.values()].map((ch) => ch.apply(ch.row).uuid).sort();
    const onCourseServer = Object.values(server.riders).filter((r) => !!r.timeStartRace).map((r) => r.uuid).sort();
    expect(onCourseServer).toEqual(onCourseDevice);
    expect(onCourseServer).toHaveLength(3);

    // Judge B was offline and gives the same start 40 seconds later: the first start stands.
    const before = JSON.stringify(server);
    const late = queueOf(planWaveStart(categories, riders, request("09:00:40")), "2026-12-05T09:00:40")
      .map((a) => [a.type, applyAction(server, a, 41_000)] as const);
    // Unchanged server rule: B's saved wave arrives after the GO and is refused ("locked"); B's GO is a no-op.
    expect(late.map(([type, r]) => [type, r.applied])).toEqual([["CategoryEdited", false], ["CategoryEdited", false], ["WaveStarted", true]]);
    expect(JSON.stringify(server)).toBe(before);
  });
});
