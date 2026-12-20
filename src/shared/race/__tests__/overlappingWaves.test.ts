import { beforeEach, describe, expect, it } from "vitest";
import { applyAction, deriveRider, rankRiders, type RiderMark } from "../engine";
import { makeAction, makeCategory, makeRaceState, makeRider, resetHarnessIds, T0 } from "../testing";

/**
 * Overlapping waves: one wave at a time stays the default; starting alongside a wave that still has riders
 * on course needs the commissaire's explicit confirmation (payload.overlap). Nothing is ever closed for the
 * riders of the earlier wave, each wave keeps its own riders, laps and ranking, and each finishes alone.
 */
const MIN = 60_000;
let seq = 0;
const lap = (at: number): RiderMark => ({ actionId: `a${++seq}`, seq, type: "AddLap", at });
beforeEach(() => {
  resetHarnessIds();
  seq = 0;
});

function race() {
  const w1 = makeCategory({ name: "Elite", heat: 1, laps: 5, status: "running", startedAt: T0 });
  const w2 = makeCategory({ name: "Masters", heat: 2, laps: 3, status: "upcoming" });
  const a1 = makeRider({ category: "Elite", heat: 1, bibNumber: 1, raceStatus: "running", timeStartRace: "10:00:00" });
  const a2 = makeRider({ category: "Elite", heat: 1, bibNumber: 2, raceStatus: "running", timeStartRace: "10:00:00" });
  const b1 = makeRider({ category: "Masters", heat: 2, bibNumber: 11 });
  const b2 = makeRider({ category: "Masters", heat: 2, bibNumber: 12 });
  const state = makeRaceState({ categories: [w1, w2], riders: [a1, a2, b1, b2] });
  return { state, w1, w2, a1, a2, b1, b2 };
}
const startWave2 = (state: ReturnType<typeof race>["state"], overlap?: true, at = T0 + 10 * MIN) =>
  applyAction(state, makeAction("WaveStarted", { heat: 2, ...(overlap ? { overlap } : {}) }, { atMs: at }), at);

describe("the default is unchanged: one wave at a time", () => {
  it("starting Wave 2 while Wave 1 is running is refused, and nothing changes", () => {
    const { state, w2, b1 } = race();
    expect(startWave2(state)).toEqual({ applied: false, reason: "locked" });
    expect(state.categories[w2.uuid].status).toBe("upcoming");
    expect(state.riders[b1.uuid].raceStatus).toBe("upcoming");
  });
  it("starting the next wave once the first is finished still works without any flag", () => {
    const { state, w1, w2 } = race();
    state.categories[w1.uuid].status = "finished";
    state.categories[w1.uuid].finishedAt = T0 + 5 * MIN;
    expect(startWave2(state).applied).toBe(true);
    expect(state.categories[w2.uuid].status).toBe("running");
  });
});

describe("a confirmed overlap", () => {
  it("starts Wave 2 alongside Wave 1: both running, Wave 1's riders untouched, Wave 2's riders started", () => {
    const { state, w1, w2, a1, b1 } = race();
    expect(startWave2(state, true).applied).toBe(true);
    expect(state.categories[w1.uuid].status).toBe("running");
    expect(state.categories[w2.uuid]).toMatchObject({ status: "running", startedAt: T0 + 10 * MIN });
    expect(state.riders[a1.uuid]).toMatchObject({ raceStatus: "running", status: "standing" }); // not closed out
    expect(state.riders[b1.uuid].timeStartRace).not.toBeNull();
    expect(state.race.status).toBe("running");
  });

  it("never closes riders on track of an earlier FINISHED category (the sweep is skipped on a confirmed overlap)", () => {
    const { state, w1, w2, a1 } = race();
    state.categories[w1.uuid].status = "finished";
    state.categories[w1.uuid].finishedAt = T0 + 5 * MIN;
    const third = makeCategory({ name: "Third", heat: 3, laps: 2, status: "running", startedAt: T0 });
    state.categories[third.uuid] = third; // another wave is racing, so a start needs the confirmation
    // without the confirmation: refused
    expect(startWave2(state)).toEqual({ applied: false, reason: "locked" });
    // with it: starts, and the ON TRACK rider of the finished category is NOT turned into a finisher
    expect(startWave2(state, true).applied).toBe(true);
    expect(state.riders[a1.uuid].raceStatus).toBe("running");
    expect(state.riders[a1.uuid].status).toBe("standing");
    expect(state.categories[w2.uuid].status).toBe("running");
  });

  it("the usual start (nothing else running) still closes the on-track riders of a finished category, as before", () => {
    const { state, w1, a1 } = race();
    state.categories[w1.uuid].status = "finished";
    state.categories[w1.uuid].finishedAt = T0 + 5 * MIN;
    expect(startWave2(state).applied).toBe(true);
    expect(state.riders[a1.uuid].status).toBe("finished");
  });

  it("the flag changes nothing when no other wave is running", () => {
    const { state, w1, w2 } = race();
    state.categories[w1.uuid].status = "finished";
    state.categories[w1.uuid].finishedAt = T0 + 5 * MIN;
    expect(startWave2(state, true).applied).toBe(true);
    expect(state.categories[w2.uuid].status).toBe("running");
  });

  it("a rider of Wave 1 keeps recording against Wave 1 (its own start, laps and ranking) while Wave 2 runs", () => {
    const { state, a1, a2, b1, b2 } = race();
    startWave2(state, true, T0 + 10 * MIN);
    deriveRider(state, a1.uuid, [lap(T0 + 8 * MIN), lap(T0 + 16 * MIN), lap(T0 + 24 * MIN)]);
    deriveRider(state, a2.uuid, [lap(T0 + 9 * MIN)]);
    deriveRider(state, b1.uuid, [lap(T0 + 18 * MIN)]); // Wave 2 started at +10: a first lap of 8 minutes
    expect(state.riders[a1.uuid]).toMatchObject({ lapsCounter: 3, elapsedTimeFromStart: "24:00" }); // timed from Wave 1's start
    expect(state.riders[b1.uuid]).toMatchObject({ lapsCounter: 1, elapsedTimeFromStart: "08:00" }); // timed from Wave 2's start
    rankRiders(state);
    expect([a1, a2].map((r) => state.riders[r.uuid].position_category)).toEqual([1, 2]);
    expect([b1, b2].map((r) => state.riders[r.uuid].position_category)).toEqual([1, 2]);
    // the AddLap itself is accepted for a Wave 1 rider
    expect(applyAction(state, makeAction("AddLap", { riderUuid: a1.uuid }, { atMs: T0 + 30 * MIN }), T0 + 30 * MIN).applied).toBe(true);
  });

  it("each wave finishes independently: finishing Wave 1 leaves Wave 2 running, and Wave 2 can finish while Wave 1 races", () => {
    const { state, w1, w2, a1, b1 } = race();
    startWave2(state, true);
    deriveRider(state, b1.uuid, []); // what the server does with the start's re-derive set
    deriveRider(state, a1.uuid, [lap(T0 + 8 * MIN)]);
    expect(applyAction(state, makeAction("WaveFinished", { heat: 1 }, { atMs: T0 + 40 * MIN }), T0 + 40 * MIN).applied).toBe(true);
    expect(state.categories[w1.uuid].status).toBe("finished");
    expect(state.categories[w2.uuid].status).toBe("running"); // untouched
    expect(state.riders[b1.uuid].raceStatus).toBe("running");
    expect(state.riders[a1.uuid].status).toBe("finished"); // Wave 1's own close-out rule, only for Wave 1
    deriveRider(state, b1.uuid, []);
    expect(state.riders[b1.uuid].raceStatus).toBe("running");
  });

  it("finishing Wave 2 first leaves Wave 1's riders on course", () => {
    const { state, w1, w2, a1 } = race();
    startWave2(state, true);
    applyAction(state, makeAction("WaveFinished", { heat: 2 }, { atMs: T0 + 40 * MIN }), T0 + 40 * MIN);
    expect(state.categories[w2.uuid].status).toBe("finished");
    expect(state.categories[w1.uuid].status).toBe("running");
    expect(state.riders[a1.uuid]).toMatchObject({ raceStatus: "running", status: "standing" });
  });

  it("a third overlapping start needs its own confirmation", () => {
    const { state } = race();
    startWave2(state, true);
    const w3 = makeCategory({ name: "Juniors", heat: 3, laps: 2, status: "upcoming" });
    state.categories[w3.uuid] = w3;
    expect(applyAction(state, makeAction("WaveStarted", { heat: 3 }), T0 + 20 * MIN)).toEqual({ applied: false, reason: "locked" });
    expect(applyAction(state, makeAction("WaveStarted", { heat: 3, overlap: true }), T0 + 20 * MIN).applied).toBe(true);
  });
});
