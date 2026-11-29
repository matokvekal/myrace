import { describe, expect, it } from "vitest";
import {
  CLASSIFICATION_POLICY_V1,
  CURRENT_CLASSIFICATION_POLICY,
  categoryPolicyVersion,
  isRemoved,
  lapsDown,
  lapsDownText,
  orderWithRemovals,
  policyFor,
  removalLabel,
  removalPatch,
  NOT_REMOVED,
  type RemovalRankable,
} from "..";

/** A rider as the policy sees it. */
const r = (uuid: string, laps: number, rule: "pct80" | "lapped" | null = null, at: number | null = null, seq: number | null = null, policy: string | null = null): RemovalRankable => ({
  uuid, lapsCounter: laps, removedRule: rule, removedAt: at, removedSeq: seq, removedPolicy: policy,
});
const ids = (list: RemovalRankable[]) => list.map((x) => x.uuid);

describe("policy v1: the order of removed riders (approved D7)", () => {
  const v1 = policyFor(CLASSIFICATION_POLICY_V1);

  it("more completed laps rank higher", () => {
    expect(v1.compareRemoved(r("a", 4, "pct80", 10, 1), r("b", 3, "lapped", 99, 9))).toBeLessThan(0);
    expect(v1.compareRemoved(r("a", 2, "pct80", 99, 9), r("b", 3, "lapped", 10, 1))).toBeGreaterThan(0);
  });
  it("equal laps: the rider removed LATER ranks higher", () => {
    expect(v1.compareRemoved(r("a", 3, "pct80", 2000), r("b", 3, "lapped", 1000))).toBeLessThan(0);
    expect(v1.compareRemoved(r("a", 3, "lapped", 1000), r("b", 3, "pct80", 2000))).toBeGreaterThan(0);
  });
  it("equal laps and time: the later event sequence ranks higher", () => {
    expect(v1.compareRemoved(r("a", 3, "pct80", 1000, 90), r("b", 3, "pct80", 1000, 88))).toBeLessThan(0);
    expect(v1.compareRemoved(r("a", 3, "pct80", 1000, 88), r("b", 3, "pct80", 1000, 90))).toBeGreaterThan(0);
  });
  it("80% and LAPPED are ranked together; the rule only labels the result", () => {
    const list = [r("x", 3, "lapped", 100, 1), r("y", 3, "pct80", 200, 2)];
    expect(ids(list.slice().sort(v1.compareRemoved))).toEqual(["y", "x"]);
  });
  it("is a total order: identical in everything still never ties (rider id)", () => {
    expect(v1.compareRemoved(r("a", 3, "pct80", 1, 1), r("b", 3, "pct80", 1, 1))).not.toBe(0);
    expect(v1.compareRemoved(r("a", 3, "pct80", 1, 1), r("a", 3, "pct80", 1, 1))).toBe(0);
  });
  it("is deterministic whatever the input order (all permutations of 4 riders)", () => {
    const base = [r("a", 4, "pct80", 10, 1), r("b", 3, "lapped", 50, 7), r("c", 3, "pct80", 50, 9), r("d", 3, "lapped", 20, 3)];
    const expected = ["a", "c", "b", "d"];
    const perms = (xs: RemovalRankable[]): RemovalRankable[][] => (xs.length <= 1 ? [xs] : xs.flatMap((x, i) => perms([...xs.slice(0, i), ...xs.slice(i + 1)]).map((p) => [x, ...p])));
    for (const p of perms(base)) expect(ids(p.slice().sort(v1.compareRemoved))).toEqual(expected);
  });
});

describe("orderWithRemovals", () => {
  it("returns the SAME array when nobody is removed (the existing ranking is untouched)", () => {
    const sorted = [r("a", 5), r("b", 4), r("c", 4)];
    expect(orderWithRemovals(sorted)).toBe(sorted);
  });
  it("normal riders keep their order and come first; removed riders follow in policy order", () => {
    // already in the existing comparator's order (laps desc, then arrival): a, b(removed), c, d(removed), e(removed)
    const sorted = [r("a", 5), r("b", 4, "pct80", 100, 1), r("c", 4), r("d", 3, "lapped", 300, 3), r("e", 3, "pct80", 200, 2)];
    expect(ids(orderWithRemovals(sorted))).toEqual(["a", "c", "b", "d", "e"]);
  });
  it("a normal finisher one lap down still ranks above a removed rider with more laps", () => {
    const sorted = [r("fin", 4), r("rem", 4, "pct80", 1, 1)];
    expect(ids(orderWithRemovals([sorted[1], sorted[0]]))).toEqual(["fin", "rem"]);
    const lapped = [r("rem5", 5, "lapped", 1, 1), r("fin3", 3)];
    expect(ids(orderWithRemovals(lapped))).toEqual(["fin3", "rem5"]);
  });
  it("the worked example of the implementation plan", () => {
    const list = [
      r("101", 5), r("102", 5), r("104", 4),
      r("108", 3, "lapped", 1040, 88), r("107", 3, "pct80", 1040, 90), r("106", 3, "lapped", 1045, 95), r("105", 4, "pct80", 1041, 91),
    ];
    expect(ids(orderWithRemovals(list))).toEqual(["101", "102", "104", "105", "106", "107", "108"]);
  });
});

describe("policy versions are frozen per category", () => {
  it("a category keeps the version of its EARLIEST removal", () => {
    const removed = [r("late", 3, "pct80", 500, 9, "commissaire-removal-v2"), r("first", 3, "lapped", 100, 2, "commissaire-removal-v1")];
    expect(categoryPolicyVersion(removed)).toBe("commissaire-removal-v1");
  });
  it("a removal without a recorded version uses the current policy", () => {
    expect(categoryPolicyVersion([r("a", 3, "pct80", 1, 1)])).toBe(CURRENT_CLASSIFICATION_POLICY);
  });
  it("an unknown (newer) version falls back to the newest known policy instead of failing", () => {
    expect(policyFor("commissaire-removal-v99").version).toBe(CURRENT_CLASSIFICATION_POLICY);
    const list = [r("a", 3, "pct80", 1, 1, "commissaire-removal-v99"), r("b", 3, "lapped", 2, 2, "commissaire-removal-v99")];
    expect(ids(orderWithRemovals(list))).toEqual(["b", "a"]);
  });
  it("a new removal in a category adopts the category's existing policy, not the current default", () => {
    const earlier = { ...r("a", 3, "pct80", 1, 1, "commissaire-removal-v0-frozen"), lapsCounter: 3 };
    const patch = removalPatch("lapped", { atMs: 50, lapsCounter: 2 }, [earlier]);
    expect(patch.removedPolicy).toBe("commissaire-removal-v0-frozen");
    expect(removalPatch("lapped", { atMs: 50, lapsCounter: 2 }).removedPolicy).toBe(CURRENT_CLASSIFICATION_POLICY);
  });
});

describe("removal fields and labels", () => {
  it("removalPatch records rule, time, laps, policy; the sequence is filled by the server", () => {
    expect(removalPatch("pct80", { atMs: 123, lapsCounter: 2 })).toEqual({ removedRule: "pct80", removedAt: 123, removedLaps: 2, removedSeq: null, removedPolicy: CLASSIFICATION_POLICY_V1 });
    expect(removalPatch("lapped", { atMs: 1, lapsCounter: 0, seq: 7 }).removedSeq).toBe(7);
  });
  it("NOT_REMOVED clears every field", () => {
    expect(NOT_REMOVED).toEqual({ removedRule: null, removedAt: null, removedLaps: null, removedSeq: null, removedPolicy: null });
    expect(isRemoved(NOT_REMOVED)).toBe(false);
    expect(isRemoved({ removedRule: "lapped" })).toBe(true);
  });
  it("labels: rule and laps down", () => {
    expect(removalLabel({ removedRule: "pct80", lapsCounter: 3 }, 5)).toBe("80% / -2 LAPS");
    expect(removalLabel({ removedRule: "lapped", lapsCounter: 4 }, 5)).toBe("LAPPED / -1 LAP");
    expect(removalLabel({ removedRule: "pct80", lapsCounter: 5 }, 5)).toBe("80%");
    expect(removalLabel({ removedRule: "lapped", lapsCounter: 2 }, null)).toBe("LAPPED");
    expect(removalLabel({ removedRule: null, lapsCounter: 2 }, 5)).toBeNull();
    expect(lapsDown(5, 7)).toBe(0);
    expect(lapsDownText(1)).toBe("-1 LAP");
    expect(lapsDownText(0)).toBe("");
  });
});
