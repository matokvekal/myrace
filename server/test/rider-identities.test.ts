import { describe, expect, it } from "vitest";
import { identitiesBefore } from "../src/races/riderIdentities.js";

const seed = { a: { uuid: "a", bibNumber: 1, firstName: "Ann", lastName: "One", category: "Elite", heat: 1, phone: "050" } };

describe("riders as they were in the audit log", () => {
  const before = identitiesBefore(seed, [
    { seq: 1, type: "RiderAdded", payload: { rider: { uuid: "b", bibNumber: 2, firstName: "Bo", lastName: "Two", category: "Junior" } } },
    { seq: 2, type: "RiderEdited", payload: { riderUuid: "a", changes: { category: "Masters" } } },
    { seq: 3, type: "RiderDeleted", payload: { riderUuid: "a" } },
    { seq: 4, type: "RiderEdited", payload: { riderUuid: "b", changes: { bibNumber: 22 } } },
    { seq: 5, type: "RiderDeleted", payload: { riderUuid: "b" } },
    { seq: 6, type: "RidersImported", payload: { riders: [{ uuid: "c", bibNumber: 3 }] } },
    { seq: 7, type: "RiderDeleted", payload: { riderUuid: "c" } },
  ]);

  it("gives the previous category of a moved rider and who a removed rider was", () => {
    expect(before.get(2)).toMatchObject({ category: "Elite", bibNumber: 1 });
    expect(before.get(3)).toMatchObject({ category: "Masters", lastName: "One" });
    expect(before.get(5)).toMatchObject({ bibNumber: 22, lastName: "Two" });
    expect(before.get(7)).toEqual({ bibNumber: 3 });
  });

  it("keeps identity fields only", () => {
    expect(before.get(2)).not.toHaveProperty("phone");
  });
});
