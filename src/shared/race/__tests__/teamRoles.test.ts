import { describe, it, expect } from "vitest";
import { canApproveCategory, canApproveRaceResults, canManageRace, effectiveAccess, authorizeAction, type MemberPermissions } from "../access";
import { MEMBER_ROLES, type MemberRole } from "../roles";
import { TEAM_COLUMNS, cellState, setColumn, type TeamAccess } from "../teamRoles";
import { makeAction, makeCategory, makeRaceState } from "../testing";

const member = (roles: MemberRole[], permissions: MemberPermissions = {}): TeamAccess => ({ roles, permissions });
const cells = (m: TeamAccess) => TEAM_COLUMNS.filter((c) => cellState(m, c) !== "off").map((c) => (cellState(m, c) === "partial" ? `${c}~` : c));
const accessOf = (m: TeamAccess) => effectiveAccess({ isOwner: false, roles: m.roles, permissions: m.permissions });
const category = makeCategory({ name: "Elite", heat: 1, status: "finished" });

describe("TEAM table → stored roles", () => {
  it("ticks map to roles; several operational roles combine; none left = viewer", () => {
    let m = member(["viewer"]);
    expect(cells(m)).toEqual(["viewer"]);
    m = setColumn(m, "start", true);
    expect(m.roles).toEqual(["start", "checkin"]);
    m = setColumn(m, "finish", true);
    expect(cells(m)).toEqual(["start", "finish"]);
    m = setColumn(setColumn(m, "start", false), "finish", false);
    expect(m.roles).toEqual(["viewer"]);
  });

  it("ADMIN includes every operational column; viewer clears everything", () => {
    const admin = setColumn(member(["counter"]), "admin", true);
    expect(admin.roles).toEqual(["admin"]);
    expect(cells(admin)).toEqual(["admin", "start", "finish", "standings", "approve"]);
    expect(setColumn(admin, "viewer", true).roles).toEqual(["viewer"]);
  });

  it("only stored roles come out of it", () => {
    for (const c of TEAM_COLUMNS) for (const r of setColumn(member([]), c, true).roles) expect(MEMBER_ROLES).toContain(r);
  });

  it("keeps wave limits and screen overrides", () => {
    const m = setColumn(member(["counter"], { waves: [2], screens: { map: { view: false } } }), "standings", true);
    expect(m.permissions).toEqual({ waves: [2], screens: { map: { view: false } } });
  });

  it("a judge from before 019 keeps category approval until APPROVE is decided", () => {
    const legacy = member(["counter", "results"], { approveCategories: true });
    expect(cellState(legacy, "approve")).toBe("partial");
    expect(canApproveCategory(accessOf(legacy), category)).toBe(true);
    expect(canApproveRaceResults({ isOwner: false, access: accessOf(legacy) })).toBe(false);
    expect(canApproveCategory(accessOf(setColumn(legacy, "start", true)), category)).toBe(true);
    const off = setColumn(setColumn(legacy, "approve", true), "approve", false);
    expect(off.permissions.approveCategories).toBeUndefined();
    expect(canApproveCategory(accessOf(off), category)).toBe(false);
  });
});

describe("what each column allows", () => {
  const state = makeRaceState({ categories: [makeCategory({ name: "Elite", heat: 1, status: "running" })], riders: [] });
  const may = (roles: MemberRole[], type: "WaveStarted" | "WaveFinished") => authorizeAction(accessOf(member(roles)), makeAction(type, { heat: 1 }), state).ok;

  it("FINISH finishes a wave but does not start it, correct results or approve", () => {
    expect(may(["counter"], "WaveStarted")).toBe(false);
    expect(may(["counter"], "WaveFinished")).toBe(true);
    expect(accessOf(member(["counter"])).screens.results.update).toBe(false);
    expect(canApproveCategory(accessOf(member(["counter"])), category)).toBe(false);
    expect(may(["viewer"], "WaveFinished")).toBe(false);
  });

  it("APPROVE approves, and writes nothing", () => {
    const access = accessOf(member(["approve"]));
    expect(canApproveCategory(access, category)).toBe(true);
    expect(canApproveRaceResults({ isOwner: false, access })).toBe(true);
    expect(canApproveRaceResults({ isOwner: false, access, trial: true })).toBe(false);
    expect(Object.values(access.screens).some((s) => s.create || s.update || s.delete)).toBe(false);
    expect(canManageRace({ isOwner: false, access })).toBe(false);
  });

  it("only an admin with the whole race manages it", () => {
    expect(canManageRace({ isOwner: false, access: accessOf(member(["admin"])) })).toBe(true);
    expect(canManageRace({ isOwner: false, access: accessOf(member(["admin"], { waves: [1] })) })).toBe(false);
    expect(canManageRace({ isOwner: false, access: accessOf(member(["start", "counter", "checkin", "results"])) })).toBe(false);
  });
});
