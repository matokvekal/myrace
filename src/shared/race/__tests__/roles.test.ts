import { describe, it, expect, beforeEach } from "vitest";
import { MEMBER_ROLES, PERMISSIONS, PERMISSION_MATRIX, ROLES, grantFor, isMemberRole, type Grant, type Permission, type Role } from "../roles";
import { authorizeAction, effectiveAccess, type EffectiveAccess } from "../access";
import type { RaceAction } from "../actions";
import { makeAction, makeCategory, makeRaceState, makeRider, resetHarnessIds, TEST_USER_ID } from "../testing";

/**
 * Story 2.1 — PRD FR-10 as data, one test per table row ("–" = no access), and
 * proof that the role defaults in access.ts give exactly those rights.
 */

type Row = [label: string, permission: Permission, expected: Record<Role, Grant | null>];

const FR10: Row[] = [
  ["See the live race, boards, results", "viewRace",
    { owner: "all", admin: "all", start: "all", counter: "all", checkin: "all", results: "all", approve: "all", viewer: "all" }],
  ["Edit race setup (categories, laps, start times)", "editSetup",
    { owner: "all", admin: "all", start: null, counter: null, checkin: null, results: null, approve: null, viewer: null }], // 0.3.6
  ["Add/edit riders, bibs, late entries", "editRiders",
    { owner: "all", admin: "all", start: null, counter: null, checkin: "all", results: null, approve: null, viewer: null }],
  ["Check riders in, set DNS before start", "checkIn",
    { owner: "all", admin: "all", start: null, counter: null, checkin: "all", results: null, approve: null, viewer: null }],
  ["Start waves, countdown", "runWaves",
    { owner: "all", admin: "all", start: "all", counter: null, checkin: null, results: null, approve: null, viewer: null }],
  ["Finish waves and categories (019: the finish judge too)", "finishWaves",
    { owner: "all", admin: "all", start: "all", counter: "all", checkin: null, results: null, approve: null, viewer: null }],
  ["Add Lap, Undo, resolve Jokers", "recordLaps",
    { owner: "all", admin: "all", start: null, counter: "inScope", checkin: null, results: null, approve: null, viewer: null }],
  ["Correct a rider's lap count", "correctLapCount",
    { owner: "all", admin: "all", start: null, counter: "inScope", checkin: null, results: "inScope", approve: null, viewer: null }],
  ["Set DNF / DSQ during the race", "setRaceStatus",
    { owner: "all", admin: "all", start: null, counter: "inScope", checkin: null, results: "inScope", approve: null, viewer: null }],
  ["Race settings (first-finish-all-finish etc.)", "raceSettings",
    { owner: "all", admin: "all", start: null, counter: null, checkin: null, results: null, approve: null, viewer: null }], // 0.3.6
  ["Approve results", "approveResults",
    { owner: "all", admin: "all", start: null, counter: null, checkin: null, results: null, approve: "all", viewer: null }],
  ["Manage members, view the Audit history", "manageMembers",
    { owner: "all", admin: "all", start: null, counter: null, checkin: null, results: null, approve: null, viewer: null }],
  ["Publish, Finish Race, Amend (019: admins too)", "finalize",
    { owner: "all", admin: "all", start: null, counter: null, checkin: null, results: null, approve: null, viewer: null }],
  ["Delete race, transfer ownership", "deleteRace",
    { owner: "all", admin: null, start: null, counter: null, checkin: null, results: null, approve: null, viewer: null }],
];

describe("FR-10 permission matrix", () => {
  it.each(FR10)("%s", (_label, permission, expected) => {
    for (const role of ROLES) expect([role, grantFor(role, permission)]).toEqual([role, expected[role]]);
  });

  it("covers every FR-10 row exactly once, in order", () => {
    expect(FR10.map(([, p]) => p)).toEqual([...PERMISSIONS]);
    expect(Object.keys(PERMISSION_MATRIX).sort()).toEqual([...PERMISSIONS].sort());
  });

  it("member roles are the stored roles; owner comes from the race", () => {
    expect(MEMBER_ROLES).toEqual(["admin", "start", "counter", "checkin", "results", "approve", "viewer"]); // results: 011, approve: 019
    expect(isMemberRole("owner")).toBe(false);
    expect(isMemberRole("viewer")).toBe(true);
  });
});

/** One representative Action per FR-10 write row, against a race with a running wave 1. */
describe("role defaults give exactly the FR-10 rights", () => {
  beforeEach(() => resetHarnessIds());

  const setup = () => {
    const upcoming = makeCategory({ name: "Kids", heat: 2, status: "upcoming" });
    const running = makeCategory({ name: "Elite Men", heat: 1, status: "running" });
    const racer = makeRider({ category: "Elite Men", heat: 1, raceStatus: "running" });
    const waiting = makeRider({ category: "Kids", heat: 2 });
    const state = makeRaceState({ categories: [running, upcoming], riders: [racer, waiting] });
    const rows: Partial<Record<Permission, RaceAction>> = {
      editSetup: makeAction("CategoryEdited", { categoryUuid: upcoming.uuid, changes: { laps: 4 } }),
      editRiders: makeAction("RiderEdited", { riderUuid: waiting.uuid, changes: { bibNumber: 12 } }),
      checkIn: makeAction("RiderCheckedIn", { riderUuid: waiting.uuid, checked: true }),
      runWaves: makeAction("WaveStarted", { heat: 2 }),
      finishWaves: makeAction("WaveFinished", { heat: 1 }),
      recordLaps: makeAction("AddLap", { riderUuid: racer.uuid }),
      correctLapCount: makeAction("LapCountCorrection", { riderUuid: racer.uuid, laps: 2 }),
      setRaceStatus: makeAction("StatusCorrection", { riderUuid: racer.uuid, status: "DNF" }),
      raceSettings: makeAction("SettingChanged", { changes: { leaderFinishAll: false } }),
      manageMembers: makeAction("MemberChanged", { userId: "someone-else", roles: ["counter"], permissions: {} }),
      finalize: makeAction("Finalized", { version: 1, token: "t" }),
    };
    return { state, rows, upcoming };
  };

  const accessFor = (role: Role): EffectiveAccess =>
    role === "owner" ? effectiveAccess({ isOwner: true, roles: [] }) : effectiveAccess({ isOwner: false, roles: [role] });

  it.each(Object.entries({
    editSetup: "edit race setup", editRiders: "add/edit riders", checkIn: "check in", runWaves: "start waves", finishWaves: "finish waves",
    recordLaps: "add laps", correctLapCount: "correct lap count", setRaceStatus: "DNF/DSQ",
    raceSettings: "race settings", manageMembers: "manage members", finalize: "finalize",
  }) as [Permission, string][])("%s (%s)", (permission) => {
    const { state, rows } = setup();
    const action = rows[permission]!;
    for (const role of ROLES) {
      const allowed = authorizeAction(accessFor(role), action, state).ok;
      const grant = grantFor(role, permission);
      // A limited grant allows the representative action only when it lies within the limit:
      // editSetup's action changes laps (not a start time); raceSettings' changes a race-operation setting.
      const expected = grant === null ? false : grant === "startTimesOnly" ? false : true;
      expect([role, allowed]).toEqual([role, expected]);
    }
  });

  it("0.3.6: Start changes no start times, waves or other category fields — it only freezes a derived wave", () => {
    const { state, upcoming } = setup();
    const start = accessFor("start");
    const edit = (changes: Record<string, unknown>) => authorizeAction(start, makeAction("CategoryEdited", { categoryUuid: upcoming.uuid, changes }), state).ok;
    expect(edit({ startTime: "11:30" })).toBe(false);
    expect(edit({ heat: 4 })).toBe(false); // has a wave: moving it is configuration
    expect(edit({ laps: 5 })).toBe(false);
    upcoming.heat = null; // wave derived from start times: Start writes it down when starting
    expect(edit({ heat: 2 })).toBe(true);
    expect(edit({ heat: 2, startTime: "11:30" })).toBe(false);
    upcoming.status = "running";
    expect(edit({ heat: 2 })).toBe(false);
    expect(authorizeAction(accessFor("admin"), makeAction("CategoryEdited", { categoryUuid: upcoming.uuid, changes: { startTime: "11:30" } }), state).ok).toBe(true);
  });

  it("0.3.6: race settings — first-finish-all-finish included — are owner/admin only", () => {
    const { state } = setup();
    expect(authorizeAction(accessFor("start"), makeAction("SettingChanged", { changes: { autoColor: false } }), state).ok).toBe(false);
    expect(authorizeAction(accessFor("start"), makeAction("SettingChanged", { changes: { leaderFinishAll: false } }), state).ok).toBe(false);
    expect(authorizeAction(accessFor("admin"), makeAction("SettingChanged", { changes: { leaderFinishAll: false } }), state).ok).toBe(true);
  });

  it("nobody can change the owner's membership", () => {
    const { state } = setup();
    const change = makeAction("MemberChanged", { userId: TEST_USER_ID, roles: null, permissions: {} });
    expect(authorizeAction(accessFor("admin"), change, state)).toEqual({ ok: false, reason: "forbidden" });
  });
});
