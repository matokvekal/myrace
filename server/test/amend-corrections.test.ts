/** Feature 3 (no database): the corrections an amendment may apply to an official result. */
import { beforeEach, describe, expect, it } from "vitest";
import { applyCorrection } from "../src/results/corrections";
import { canApproveRaceResults, effectiveAccess } from "../../src/shared/race/access";
import { categoryResultFingerprint } from "../../src/shared/race/approval";
import { deriveRider, rankRiders } from "../../src/shared/race/engine";
import { makeCategory, makeRaceState, makeRider, resetHarnessIds, T0 } from "../../src/shared/race/testing";

const RACE = "00000000-0000-4000-8000-000000000001";
beforeEach(() => resetHarnessIds());

/** An official (finished) race: two categories, riders finished. */
function officialRace() {
  const elite = makeCategory({ name: "Elite", heat: 1, laps: 3, status: "finished", startedAt: T0, finishedAt: T0 + 3_600_000, rule80: true });
  const masters = makeCategory({ name: "Masters", heat: 1, laps: 3, status: "finished", startedAt: T0, finishedAt: T0 + 3_600_000 });
  const mk = (category: string, bib: number, laps: number) =>
    makeRider({ category, bibNumber: bib, heat: 1, raceStatus: "finished", lapsCounter: laps, totalLaps: 3, timeArrive: new Date(T0 + (50 + bib) * 60_000).toISOString(), elapsedTimeFromStart: "50:00" });
  const e1 = mk("Elite", 1, 3), e2 = mk("Elite", 2, 3), m1 = mk("Masters", 11, 3), m2 = mk("Masters", 12, 3);
  const state = makeRaceState({ race: { status: "finished" }, categories: [elite, masters], riders: [e1, e2, m1, m2] });
  rankRiders(state);
  return { state, elite, masters, e1, e2, m1, m2 };
}
const owner = () => effectiveAccess({ isOwner: true, roles: [], permissions: {} });

describe("who may amend (the route's gate)", () => {
  it("the owner and an admin with the whole race in scope; not a scoped judge, a counter, or a trial user", () => {
    const admin = effectiveAccess({ isOwner: false, roles: ["admin"], permissions: {} });
    expect(canApproveRaceResults({ isOwner: true, roles: [], access: owner() })).toBe(true);
    expect(canApproveRaceResults({ isOwner: false, roles: ["admin"], access: admin })).toBe(true);
    expect(canApproveRaceResults({ isOwner: false, roles: ["admin"], access: admin, trial: true })).toBe(false);
    expect(canApproveRaceResults({ isOwner: false, roles: ["counter"], access: effectiveAccess({ isOwner: false, roles: ["counter"], permissions: {} }) })).toBe(false);
    const scoped = effectiveAccess({ isOwner: false, roles: ["admin"], permissions: { waves: [2] } });
    expect(canApproveRaceResults({ isOwner: false, roles: ["admin"], access: scoped })).toBe(false);
  });
});

describe("applyCorrection", () => {
  it("a status correction changes that rider, and ONLY that category's result (the other approval stays valid)", () => {
    const { state, elite, masters, e1, e2, m1 } = officialRace();
    const eliteBefore = categoryResultFingerprint(state, elite.uuid);
    const mastersBefore = categoryResultFingerprint(state, masters.uuid);
    const out = applyCorrection(state, owner(), { type: "StatusCorrection", payload: { riderUuid: e1.uuid, status: "DSQ" } }, RACE);
    expect(out.ok).toBe(true);
    expect(state.riders[e1.uuid].status).toBe("DSQ");
    deriveRider(state, e1.uuid, []);
    rankRiders(state);
    expect(state.riders[e2.uuid].position_category).toBe(1); // the next rider moves up
    expect(categoryResultFingerprint(state, elite.uuid)).not.toBe(eliteBefore); // Elite's approval would be withdrawn
    expect(categoryResultFingerprint(state, masters.uuid)).toBe(mastersBefore); // Masters stays approved
    expect(state.riders[m1.uuid].status).toBe("standing");
  });

  it("a lap-count correction is accepted and asks for the rider to be re-derived", () => {
    const { state, e1 } = officialRace();
    const out = applyCorrection(state, owner(), { type: "LapCountCorrection", payload: { riderUuid: e1.uuid, laps: 2 } }, RACE);
    expect(out.ok && out.changes.rederive.has(e1.uuid)).toBe(true);
  });

  it("refuses a malformed correction (400), a kind that is not allowed, and an unknown rider (409)", () => {
    const { state } = officialRace();
    expect(applyCorrection(state, owner(), { type: "StatusCorrection", payload: { riderUuid: "x", status: "DSQ" } }, RACE)).toMatchObject({ ok: false, status: 400, code: "invalid" });
    expect(applyCorrection(state, owner(), { type: "LapCountCorrection", payload: { riderUuid: "00000000-0000-4000-8000-0000000000ff", laps: -1 } }, RACE)).toMatchObject({ ok: false, status: 400 });
    expect(applyCorrection(state, owner(), { type: "AddLap" as never, payload: { riderUuid: "00000000-0000-4000-8000-0000000000ff" } }, RACE)).toMatchObject({ ok: false }); // the route's schema never lets this through
    expect(applyCorrection(state, owner(), { type: "StatusCorrection", payload: { riderUuid: "00000000-0000-4000-8000-0000000000ff", status: "DSQ" } }, RACE)).toMatchObject({ ok: false, status: 409, code: "correction_refused" });
  });

  it("checks the member's rights and scope like a live action", () => {
    const { state, e1 } = officialRace();
    const viewer = effectiveAccess({ isOwner: false, roles: ["viewer"], permissions: {} });
    expect(applyCorrection(state, viewer, { type: "StatusCorrection", payload: { riderUuid: e1.uuid, status: "DSQ" } }, RACE)).toMatchObject({ ok: false, status: 403, code: "forbidden" });
    const wave2Only = effectiveAccess({ isOwner: false, roles: ["admin"], permissions: { waves: [2] } });
    expect(applyCorrection(state, wave2Only, { type: "StatusCorrection", payload: { riderUuid: e1.uuid, status: "DSQ" } }, RACE)).toMatchObject({ ok: false, status: 403, code: "out_of_scope" });
    expect(state.riders[e1.uuid].status).toBe("standing"); // a refused correction changes nothing
  });

  it("reinstating a rider removed under a UCI rule is possible after the race is official; removing a finished rider is not", () => {
    const { state, e1, e2 } = officialRace();
    Object.assign(state.riders[e1.uuid], { removedRule: "pct80", removedAt: T0 + 1000, removedLaps: 2, removedSeq: 5, removedPolicy: "commissaire-removal-v1" });
    expect(applyCorrection(state, owner(), { type: "RiderRemoved", payload: { riderUuid: e1.uuid, rule: null } }, RACE).ok).toBe(true);
    expect(state.riders[e1.uuid].removedRule).toBeNull();
    // A finisher cannot be newly removed any more (the engine only removes a rider still racing).
    expect(applyCorrection(state, owner(), { type: "RiderRemoved", payload: { riderUuid: e2.uuid, rule: "pct80" } }, RACE)).toMatchObject({ ok: false, status: 409 });
  });

  it("refuses a correction that changes nothing (no new signed version for a no-op)", () => {
    const { state, e1 } = officialRace();
    expect(applyCorrection(state, owner(), { type: "LapCountCorrection", payload: { riderUuid: e1.uuid, laps: 3 } }, RACE)).toMatchObject({ ok: false, status: 409, code: "correction_refused" });
    expect(applyCorrection(state, owner(), { type: "StatusCorrection", payload: { riderUuid: e1.uuid, status: "running" } }, RACE)).toMatchObject({ ok: false, status: 409 }); // already standing
    expect(applyCorrection(state, owner(), { type: "RiderRemoved", payload: { riderUuid: e1.uuid, rule: null } }, RACE)).toMatchObject({ ok: false, status: 409 }); // not removed
    expect(applyCorrection(state, owner(), { type: "StatusCorrection", payload: { riderUuid: e1.uuid, status: "DSQ" } }, RACE).ok).toBe(true);
    expect(applyCorrection(state, owner(), { type: "StatusCorrection", payload: { riderUuid: e1.uuid, status: "DSQ" } }, RACE)).toMatchObject({ ok: false, status: 409 }); // twice
  });

  it("the action it returns carries the id the route stores on the event (the audit trail points at a real row)", () => {
    const { state, e1 } = officialRace();
    const out = applyCorrection(state, owner(), { type: "StatusCorrection", payload: { riderUuid: e1.uuid, status: "DNF" } }, RACE);
    expect(out.ok && /^[0-9a-f-]{36}$/.test(out.action.actionId)).toBe(true);
  });
});

