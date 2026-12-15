/** Children's privacy (TASK-031): server-side name masking and who may change the settings. No database. */
import { describe, expect, it, beforeEach } from "vitest";
import { authorizeAction, effectiveAccess, projectPublicState } from "../../src/shared/race/access";
import { nameInitial } from "../../src/shared/race/publicNames";
import { makeAction, makeCategory, makeRaceState, makeRider, resetHarnessIds } from "../../src/shared/race/testing";

beforeEach(() => resetHarnessIds());

const build = (cat: Record<string, unknown>, rider: Record<string, unknown> = {}) => {
  const c = makeCategory({ name: "U12", heat: 1, ...cat });
  const r = makeRider({ category: "U12", heat: 1, bibNumber: 7, firstName: "Daniel", middleName: "Ben", lastName: "Cohen", ...rider });
  return makeRaceState({ categories: [c], riders: [r] });
};
const pub = (state: ReturnType<typeof build>) => projectPublicState(state).riders[0] as Record<string, unknown>;

describe("public names", () => {
  it("children's category: first-name initial + full surname, middle name dropped, original untouched", () => {
    const state = build({ childrenCategory: true });
    const p = pub(state);
    expect(p).toMatchObject({ firstName: "D.", lastName: "Cohen", middleName: null, bibNumber: 7 });
    expect(Object.values(state.riders)[0]).toMatchObject({ firstName: "Daniel", middleName: "Ben" });
  });
  it("full names only with the organizer's consent confirmation", () => {
    expect(pub(build({ childrenCategory: true, showFullNamePublicly: true }))).toMatchObject({ firstName: "Daniel", lastName: "Cohen" });
    expect(pub(build({ childrenCategory: false, showFullNamePublicly: false }))).toMatchObject({ firstName: "Daniel" });
  });
  it("a hidden rider shows the bib only, even when the category allows full names", () => {
    const p = pub(build({ childrenCategory: true, showFullNamePublicly: true }, { hideNamePublicly: true }));
    expect(p).toMatchObject({ firstName: "", lastName: "", bibNumber: 7 });
    expect(p).not.toHaveProperty("hideNamePublicly");
  });
  it("adult categories and old races (flags absent) are unchanged", () => {
    expect(pub(build({}))).toMatchObject({ firstName: "Daniel", middleName: "Ben", lastName: "Cohen" });
    expect(pub(build({ childrenCategory: null, showFullNamePublicly: null }))).toMatchObject({ firstName: "Daniel" });
  });
  it("Hebrew and English initials", () => {
    expect(pub(build({ childrenCategory: true }, { firstName: "דניאל", lastName: "כהן" }))).toMatchObject({ firstName: "ד.", lastName: "כהן" });
    expect(nameInitial("  daniel")).toBe("D.");
    expect(nameInitial("")).toBe("");
  });
  it("never exposes birth date, email or phone", () => {
    const p = pub(build({ childrenCategory: true }, { birthDate: "2015-01-01", email: "a@b.c", phone: "050" }));
    for (const f of ["birthDate", "email", "phone", "comment"]) expect(p).not.toHaveProperty(f);
  });
});

describe("who may change the settings", () => {
  const judge = effectiveAccess({ isOwner: false, roles: ["start", "counter", "checkin"], permissions: {} });
  const owner = effectiveAccess({ isOwner: true, roles: [], permissions: {} });
  const state = build({});
  const cat = Object.values(state.categories)[0]!;
  const rider = Object.values(state.riders)[0]!;
  const editCat = (changes: Record<string, unknown>) => makeAction("CategoryEdited", { categoryUuid: cat.uuid, changes });
  const editRider = (changes: Record<string, unknown>) => makeAction("RiderEdited", { riderUuid: rider.uuid, changes });

  it("owner may; an invited judge may not", () => {
    expect(authorizeAction(owner, editCat({ childrenCategory: true }), state).ok).toBe(true);
    expect(authorizeAction(owner, editCat({ showFullNamePublicly: true }), state).ok).toBe(true);
    expect(authorizeAction(owner, editRider({ hideNamePublicly: true }), state).ok).toBe(true);
    expect(authorizeAction(judge, editCat({ childrenCategory: true }), state).ok).toBe(false);
    expect(authorizeAction(judge, editCat({ showFullNamePublicly: true }), state).ok).toBe(false);
    expect(authorizeAction(judge, editRider({ hideNamePublicly: true }), state).ok).toBe(false);
  });
});

describe("hidden rider display", () => {
  it("shows the bib only; named riders show their name", async () => {
    const { publicDisplayName } = await import("../../src/shared/race/publicNames");
    expect(publicDisplayName({ firstName: "", middleName: null, lastName: "", bibNumber: 7 })).toBe("#7");
    expect(publicDisplayName({ firstName: "D.", lastName: "Cohen", bibNumber: 7 })).toBe("D. Cohen");
  });
});
