import { beforeEach, describe, expect, it } from "vitest";
import { applyAction, deriveRider, groupPhaseOf, rankRiders, type RiderMark } from "../engine";
import { authorizeAction, effectiveAccess } from "../access";
import { categoryResultFingerprint } from "../approval";
import { makeAction, makeCategory, makeRaceState, makeRider, resetHarnessIds, T0 } from "../testing";
import type { RaceState, SharedRider } from "../state";
import { legacyRankRiders } from "../../../app/test/ranking/legacy/legacyRankRiders";

/** UCI 80% / LAPPED, part F2: the RiderRemoved action, the crossing cut-off and the classification in the rules engine. */
const MIN = 60_000;
let seq = 0;
const lap = (at: number): RiderMark => ({ actionId: `a${++seq}`, seq, type: "AddLap", at });
beforeEach(() => {
  resetHarnessIds();
  seq = 0;
});

function setup(rules: { rule80?: boolean; ruleLapped?: boolean } = { rule80: true, ruleLapped: true }, riders = 3) {
  const cat = makeCategory({ name: "Elite", heat: 1, laps: 5, status: "running", startedAt: T0, ...rules });
  const list = Array.from({ length: riders }, (_, i) => makeRider({ category: "Elite", heat: 1, bibNumber: i + 1, raceStatus: "running", timeStartRace: "10:00:00" }));
  const state = makeRaceState({ categories: [cat], riders: list });
  return { state, cat, list };
}
const remove = (state: RaceState, r: SharedRider, rule: "pct80" | "lapped" | null, atMs: number) =>
  applyAction(state, makeAction("RiderRemoved", { riderUuid: r.uuid, rule }, { atMs }), atMs);

describe("RiderRemoved: when it is accepted", () => {
  it("records rule, time, laps and the policy version; the rider leaves the board but is NOT a DNF", () => {
    const { state, list } = setup();
    deriveRider(state, list[0].uuid, [lap(T0 + 8 * MIN), lap(T0 + 16 * MIN)]);
    const res = remove(state, list[0], "pct80", T0 + 17 * MIN);
    expect(res.applied).toBe(true);
    const r = state.riders[list[0].uuid];
    expect(r).toMatchObject({ removedRule: "pct80", removedAt: T0 + 17 * MIN, removedLaps: 2, removedSeq: null, removedPolicy: "commissaire-removal-v1", status: "standing" });
    deriveRider(state, r.uuid, [lap(T0 + 8 * MIN), lap(T0 + 16 * MIN)]);
    expect(state.riders[r.uuid]).toMatchObject({ raceStatus: "finished", lapsCounter: 2, removedLaps: 2, status: "standing" });
    expect(res.applied && res.changes.rederive.has(r.uuid)).toBe(true);
  });

  it("is refused (locked) when that rule is not enabled for the category — each rule on its own", () => {
    const only80 = setup({ rule80: true, ruleLapped: false });
    expect(remove(only80.state, only80.list[0], "lapped", T0 + MIN)).toEqual({ applied: false, reason: "locked" });
    expect(remove(only80.state, only80.list[0], "pct80", T0 + MIN).applied).toBe(true);
    const onlyLapped = setup({ rule80: false, ruleLapped: true });
    expect(remove(onlyLapped.state, onlyLapped.list[0], "pct80", T0 + MIN)).toEqual({ applied: false, reason: "locked" });
    expect(remove(onlyLapped.state, onlyLapped.list[0], "lapped", T0 + MIN).applied).toBe(true);
    const none = setup({});
    expect(remove(none.state, none.list[0], "pct80", T0 + MIN)).toEqual({ applied: false, reason: "locked" });
    expect(none.state.riders[none.list[0].uuid].removedRule ?? null).toBeNull();
  });

  it("is refused for DNF / DSQ / DNS, for a rider no longer racing, in an ignored category, for an unknown rider", () => {
    const { state, list } = setup();
    for (const [i, status] of (["DNF", "DSQ", "DNS"] as const).entries()) {
      state.riders[list[i].uuid].status = status;
      expect(remove(state, state.riders[list[i].uuid], "pct80", T0 + MIN)).toEqual({ applied: false, reason: "locked" });
    }
    const fin = setup();
    fin.state.riders[fin.list[0].uuid].raceStatus = "finished";
    expect(remove(fin.state, fin.state.riders[fin.list[0].uuid], "lapped", T0 + MIN)).toEqual({ applied: false, reason: "locked" });
    const ign = setup();
    ign.state.categories[ign.cat.uuid].ignored = true;
    expect(remove(ign.state, ign.list[0], "pct80", T0 + MIN)).toEqual({ applied: false, reason: "locked" });
    expect(applyAction(state, makeAction("RiderRemoved", { riderUuid: "nope", rule: "pct80" }), T0)).toEqual({ applied: false, reason: "invalid" });
  });

  it("changing the rule of an existing removal keeps its time and order", () => {
    const { state, list } = setup();
    remove(state, list[0], "pct80", T0 + 10 * MIN);
    state.riders[list[0].uuid].removedSeq = 42;
    expect(remove(state, state.riders[list[0].uuid], "lapped", T0 + 50 * MIN).applied).toBe(true);
    expect(state.riders[list[0].uuid]).toMatchObject({ removedRule: "lapped", removedAt: T0 + 10 * MIN, removedSeq: 42 });
  });

  it("a later removal in the category adopts the category's recorded policy", () => {
    const { state, list } = setup();
    state.riders[list[0].uuid].removedRule = "pct80";
    state.riders[list[0].uuid].removedAt = T0;
    state.riders[list[0].uuid].removedSeq = 1;
    state.riders[list[0].uuid].removedPolicy = "commissaire-removal-v1";
    remove(state, list[1], "lapped", T0 + MIN);
    expect(state.riders[list[1].uuid].removedPolicy).toBe("commissaire-removal-v1");
  });
});

describe("reinstatement", () => {
  it("clears the removal and counts the crossings that were ignored while removed", () => {
    const { state, list } = setup();
    const marks = [lap(T0 + 8 * MIN), lap(T0 + 16 * MIN), lap(T0 + 24 * MIN)];
    deriveRider(state, list[0].uuid, marks);
    remove(state, list[0], "lapped", T0 + 17 * MIN);
    deriveRider(state, list[0].uuid, marks);
    expect(state.riders[list[0].uuid]).toMatchObject({ lapsCounter: 2, raceStatus: "finished" }); // the 24-min crossing is after the removal
    expect(remove(state, state.riders[list[0].uuid], null, T0 + 30 * MIN).applied).toBe(true);
    expect(state.riders[list[0].uuid]).toMatchObject({ removedRule: null, removedAt: null, removedLaps: null, removedSeq: null, removedPolicy: null });
    deriveRider(state, list[0].uuid, marks);
    expect(state.riders[list[0].uuid]).toMatchObject({ lapsCounter: 3, raceStatus: "running" });
  });
  it("is allowed even if the rule was switched off meanwhile; reinstating a rider who is not removed is a no-op", () => {
    const { state, list, cat } = setup();
    remove(state, list[0], "pct80", T0 + MIN);
    state.categories[cat.uuid].rule80 = false;
    expect(remove(state, state.riders[list[0].uuid], null, T0 + 2 * MIN).applied).toBe(true);
    expect(state.riders[list[0].uuid].removedRule ?? null).toBeNull();
    const before = JSON.stringify(state.riders[list[1].uuid]);
    expect(remove(state, list[1], null, T0 + 3 * MIN)).toEqual({ applied: true, changes: expect.objectContaining({ rederive: new Set() }) });
    expect(JSON.stringify(state.riders[list[1].uuid])).toBe(before);
  });
});

describe("crossings after the removal", () => {
  it("do not change the result; earlier ones that arrive late (offline) still count; a lap-count correction is honoured", () => {
    const { state, list } = setup();
    const r = state.riders[list[0].uuid];
    r.removedRule = "pct80";
    r.removedAt = T0 + 20 * MIN;
    deriveRider(state, r.uuid, [lap(T0 + 8 * MIN), lap(T0 + 16 * MIN), lap(T0 + 25 * MIN), lap(T0 + 33 * MIN)]);
    expect(state.riders[r.uuid]).toMatchObject({ lapsCounter: 2, removedLaps: 2, raceStatus: "finished" });
    // a lap recorded late but timed BEFORE the removal
    deriveRider(state, r.uuid, [lap(T0 + 8 * MIN), lap(T0 + 12 * MIN + 30_000), lap(T0 + 16 * MIN), lap(T0 + 25 * MIN)]);
    expect(state.riders[r.uuid].lapsCounter).toBe(3);
    // the appeal: a results judge corrects the count (a human decision, after the removal time)
    deriveRider(state, r.uuid, [lap(T0 + 8 * MIN), lap(T0 + 16 * MIN), { actionId: "c", seq: 99, type: "LapCountCorrection", at: T0 + 40 * MIN, laps: 4 }]);
    expect(state.riders[r.uuid]).toMatchObject({ lapsCounter: 4, removedLaps: 4 });
  });
  it("a rider who is not removed derives exactly as before", () => {
    const { state, list } = setup();
    deriveRider(state, list[0].uuid, [lap(T0 + 8 * MIN), lap(T0 + 16 * MIN), lap(T0 + 24 * MIN)]);
    expect(state.riders[list[0].uuid]).toMatchObject({ lapsCounter: 3, raceStatus: "running" });
    expect(state.riders[list[0].uuid].removedLaps ?? null).toBeNull();
  });
});

describe("classification in rankRiders", () => {
  function grid() {
    const { state, list } = setup({ rule80: true, ruleLapped: true }, 8);
    const [a, b, c, d, e, f, g, h] = list;
    const set = (r: SharedRider, laps: number, arrive: number, extra: Partial<SharedRider> = {}) => Object.assign(state.riders[r.uuid], { lapsCounter: laps, timeArrive: new Date(T0 + arrive * MIN).toISOString(), ...extra });
    set(a, 5, 50, { raceStatus: "finished" });
    set(b, 5, 51, { raceStatus: "finished" });
    set(c, 4, 52, { raceStatus: "finished" }); // normal finisher one lap down
    set(d, 4, 41, { raceStatus: "finished", removedRule: "pct80", removedAt: T0 + 41 * MIN, removedSeq: 91, removedLaps: 4 });
    set(e, 3, 45, { raceStatus: "finished", removedRule: "lapped", removedAt: T0 + 45 * MIN, removedSeq: 95, removedLaps: 3 });
    set(f, 3, 40, { raceStatus: "finished", removedRule: "pct80", removedAt: T0 + 40 * MIN, removedSeq: 90, removedLaps: 3 });
    set(g, 3, 40, { raceStatus: "finished", removedRule: "lapped", removedAt: T0 + 40 * MIN, removedSeq: 88, removedLaps: 3 });
    set(h, 3, 39, { status: "DNF", raceStatus: "finished" });
    return { state, ids: { a, b, c, d, e, f, g, h } };
  }

  it("normal finishers first (existing order), removed after them by laps / later removal / sequence, DNF unclassified", () => {
    const { state, ids } = grid();
    rankRiders(state);
    const pos = (r: SharedRider) => state.riders[r.uuid].position_category;
    expect([ids.a, ids.b, ids.c, ids.d, ids.e, ids.f, ids.g].map(pos)).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(pos(ids.h)).toBe(0); // DNF: unchanged behaviour, no position
  });

  it("is deterministic: the same result for any insertion order of the riders", () => {
    const { state } = grid();
    const reversed: RaceState = { ...state, riders: Object.fromEntries(Object.entries(state.riders).reverse()) };
    rankRiders(state);
    rankRiders(reversed);
    for (const uuid of Object.keys(state.riders)) expect(reversed.riders[uuid].position_category).toBe(state.riders[uuid].position_category);
  });

  it("another category in the same race is ranked EXACTLY as the frozen legacy ranking does", () => {
    const { state } = grid();
    const other = makeCategory({ name: "U23", heat: 1, laps: 4, status: "running", startedAt: T0, rule80: true });
    state.categories[other.uuid] = other;
    for (let i = 0; i < 6; i++) {
      const r = makeRider({ category: "U23", heat: 1, bibNumber: 50 + i, raceStatus: "finished", lapsCounter: 4 - (i % 2), timeArrive: new Date(T0 + (30 + i) * MIN).toISOString() });
      state.riders[r.uuid] = r;
    }
    const legacy = structuredClone(state);
    rankRiders(state);
    legacyRankRiders(legacy);
    for (const r of Object.values(state.riders).filter((x) => x.category === "U23")) {
      expect(r.position_category).toBe(legacy.riders[r.uuid].position_category);
      expect(r.position_race).toBe(legacy.riders[r.uuid].position_race); // overall order is untouched too
    }
  });

  it("a category with rules ON but nobody removed ranks exactly as the legacy ranking", () => {
    const { state, list } = setup({ rule80: true, ruleLapped: true }, 6);
    list.forEach((r, i) => Object.assign(state.riders[r.uuid], { raceStatus: "finished", lapsCounter: 5 - (i % 3), timeArrive: new Date(T0 + (40 + i) * MIN).toISOString() }));
    const legacy = structuredClone(state);
    rankRiders(state);
    legacyRankRiders(legacy);
    for (const r of Object.values(state.riders)) expect([r.position_category, r.position_race]).toEqual([legacy.riders[r.uuid].position_category, legacy.riders[r.uuid].position_race]);
  });

  it("removing then reinstating gives back the original positions", () => {
    const { state, list } = setup({ rule80: true, ruleLapped: true }, 4);
    list.forEach((r, i) => Object.assign(state.riders[r.uuid], { raceStatus: "running", lapsCounter: 3, timeArrive: new Date(T0 + (30 + i) * MIN).toISOString() }));
    rankRiders(state);
    const before = list.map((r) => state.riders[r.uuid].position_category);
    remove(state, list[0], "pct80", T0 + 40 * MIN);
    rankRiders(state);
    expect(state.riders[list[0].uuid].position_category).toBe(4); // last: removed riders follow the normal ones
    remove(state, state.riders[list[0].uuid], null, T0 + 41 * MIN);
    rankRiders(state);
    expect(list.map((r) => state.riders[r.uuid].position_category)).toEqual(before);
  });
});

describe("authorization and approvals", () => {
  it("the owner and a Live/Results judge may remove; a viewer may not", () => {
    const { state, list } = setup();
    const act = makeAction("RiderRemoved", { riderUuid: list[0].uuid, rule: "pct80" });
    expect(authorizeAction(effectiveAccess({ isOwner: true, roles: [], permissions: {} }), act, state).ok).toBe(true);
    expect(authorizeAction(effectiveAccess({ isOwner: false, roles: ["counter"], permissions: {} }), act, state).ok).toBe(true);
    expect(authorizeAction(effectiveAccess({ isOwner: false, roles: ["viewer"], permissions: {} }), act, state)).toEqual({ ok: false, reason: "forbidden" });
  });

  it("the approval fingerprint of a category WITHOUT removals is unchanged; a removal changes it", () => {
    const { state, list, cat } = setup();
    deriveRider(state, list[0].uuid, [lap(T0 + 8 * MIN)]);
    const plain = categoryResultFingerprint(state, cat.uuid);
    // explicit nulls (what the database returns for every existing rider) must hash exactly like absent fields
    for (const r of Object.values(state.riders)) Object.assign(r, { removedRule: null, removedAt: null, removedLaps: null, removedSeq: null, removedPolicy: null });
    expect(categoryResultFingerprint(state, cat.uuid)).toBe(plain);
    expect(plain).not.toContain("pct80");
    remove(state, list[0], "pct80", T0 + 9 * MIN);
    expect(categoryResultFingerprint(state, cat.uuid)).not.toBe(plain);
    expect(categoryResultFingerprint(state, cat.uuid)).toContain("pct80");
    remove(state, state.riders[list[0].uuid], null, T0 + 10 * MIN);
    expect(categoryResultFingerprint(state, cat.uuid)).toBe(plain);
  });
});

describe("taps for a removed rider", () => {
  it("a crossing AFTER the removal is refused visibly (locked); one timed BEFORE it (an offline lap arriving late) is accepted; a lap-count correction is accepted", () => {
    const { state, list } = setup();
    remove(state, list[0], "pct80", T0 + 20 * MIN);
    const lapAt = (min: number) => applyAction(state, makeAction("AddLap", { riderUuid: list[0].uuid }, { atMs: T0 + min * MIN }), T0 + min * MIN);
    expect(lapAt(25)).toEqual({ applied: false, reason: "locked" });
    expect(applyAction(state, makeAction("RiderFinished", { riderUuid: list[0].uuid }, { atMs: T0 + 26 * MIN }), T0 + 26 * MIN)).toEqual({ applied: false, reason: "locked" });
    expect(lapAt(12).applied).toBe(true);
    expect(applyAction(state, makeAction("LapCountCorrection", { riderUuid: list[0].uuid, laps: 3 }, { atMs: T0 + 40 * MIN }), T0 + 40 * MIN).applied).toBe(true);
    // a rider who is not removed is accepted at any time, as before
    expect(applyAction(state, makeAction("AddLap", { riderUuid: list[1].uuid }, { atMs: T0 + 25 * MIN }), T0 + 25 * MIN).applied).toBe(true);
  });
});

describe("a removed rider and the group's bell / finish", () => {
  it("never supplies the bell (or the finish) to the other riders of the category; reinstating gives it back", () => {
    const { state, cat, list } = setup({ rule80: true, ruleLapped: true }, 3);
    state.categories[cat.uuid].laps = 3;
    // A rides two laps (laps - 1: the group bell), B and C have not crossed yet
    deriveRider(state, list[0].uuid, [lap(T0 + 8 * MIN), lap(T0 + 16 * MIN)]);
    expect(groupPhaseOf(state, state.categories[cat.uuid], list[1].uuid).bellAt).toBe(T0 + 16 * MIN);
    remove(state, list[0], "lapped", T0 + 17 * MIN);
    deriveRider(state, list[0].uuid, [lap(T0 + 8 * MIN), lap(T0 + 16 * MIN)]);
    expect(groupPhaseOf(state, state.categories[cat.uuid], list[1].uuid).bellAt).toBeNull();
    remove(state, state.riders[list[0].uuid], null, T0 + 18 * MIN);
    deriveRider(state, list[0].uuid, [lap(T0 + 8 * MIN), lap(T0 + 16 * MIN)]);
    expect(groupPhaseOf(state, state.categories[cat.uuid], list[1].uuid).bellAt).toBe(T0 + 16 * MIN);
  });
});

describe("a removed rider who is later marked DNF / DSQ / DNS", () => {
  it("is unclassified (DNF behaviour unchanged); clearing the status brings the removal and its place back", () => {
    const { state, list } = setup({ rule80: true, ruleLapped: true }, 3);
    list.forEach((r, i) => Object.assign(state.riders[r.uuid], { raceStatus: "running", lapsCounter: 3, timeArrive: new Date(T0 + (30 + i) * MIN).toISOString() }));
    remove(state, list[0], "pct80", T0 + 40 * MIN);
    rankRiders(state);
    const place = state.riders[list[0].uuid].position_category;
    expect(place).toBe(3);
    state.riders[list[0].uuid].status = "DNF";
    rankRiders(state);
    expect(state.riders[list[0].uuid].position_category).toBe(0);
    state.riders[list[0].uuid].status = "standing";
    rankRiders(state);
    expect(state.riders[list[0].uuid]).toMatchObject({ removedRule: "pct80", position_category: place });
  });
});

