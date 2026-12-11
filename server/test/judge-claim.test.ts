/** Which pending assignment an account may claim (TASK-029). Pure: runs without a database. */
import { describe, expect, it } from "vitest";
import { claimableBy, type AssignmentRow } from "../src/members/claim";

const row = (o: Partial<AssignmentRow>): AssignmentRow => ({
  id: "a", email: null, userId: null, roles: ["start"], permissions: {}, createdBy: "owner", createdAt: new Date("2027-01-01T10:00:00Z"), ...o,
});

describe("claimableBy", () => {
  it("an email matches only an account that VERIFIED it", () => {
    const rows = [row({ email: "dana@x.test" })];
    expect(claimableBy(rows, "u1", ["dana@x.test"])?.id).toBe("a");
    expect(claimableBy(rows, "u1", [])).toBeNull(); // typed the address but never verified it
    expect(claimableBy(rows, "u1", ["other@x.test"])).toBeNull();
  });

  it("an assignment addressed to a user is claimed by that user only, whatever email others verified", () => {
    const rows = [row({ userId: "u1", email: "dana@x.test" })];
    expect(claimableBy(rows, "u1", [])?.id).toBe("a");
    expect(claimableBy(rows, "u2", ["dana@x.test"])).toBeNull();
  });

  it("the newest assignment wins", () => {
    const rows = [row({ id: "old", email: "d@x.test" }), row({ id: "new", email: "d@x.test", createdAt: new Date("2027-02-01T10:00:00Z") })];
    expect(claimableBy(rows, "u1", ["d@x.test"])?.id).toBe("new");
  });
});
