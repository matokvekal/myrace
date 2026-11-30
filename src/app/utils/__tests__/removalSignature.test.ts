import { describe, expect, it } from "vitest";
import { riderResultsDigest } from "../raceSignature";
import { makeRider } from "@/test/factories";

/**
 * UCI removal and signed results: a result signed BEFORE the feature must still verify, so the digest
 * only gains the removal part for a removed rider.
 */
describe("riderResultsDigest and removals", () => {
  const base = () => [
    makeRider({ id: 1, bibNumber: 11, lapsCounter: 5, status: "standing", raceStatus: "finished", position_category: 1, elapsedTimeFromStart: "50:20" }),
    makeRider({ id: 2, bibNumber: 12, lapsCounter: 4, status: "DNF", raceStatus: "finished", position_category: 0, elapsedTimeFromStart: "49:10" }),
  ];

  it("is the same string as before the feature for riders without a removal (absent OR null fields)", () => {
    const legacyDigest = "1:11:5:standing:finished:1:50:20;2:12:4:DNF:finished:0:49:10";
    expect(riderResultsDigest(base())).toBe(legacyDigest);
    const withNulls = base().map((r) => ({ ...r, removedRule: null, removedAt: null, removedLaps: null, removedSeq: null, removedPolicy: null }));
    expect(riderResultsDigest(withNulls)).toBe(legacyDigest);
  });

  it("includes rule, laps, time and policy for a removed rider, so a changed removal breaks the signature", () => {
    const [a, b] = base();
    const removed = { ...a, removedRule: "pct80" as const, removedLaps: 3, removedAt: 1000, removedPolicy: "commissaire-removal-v1" };
    const d = riderResultsDigest([removed, b]);
    expect(d).toContain(":rm:pct80:3:1000:commissaire-removal-v1");
    expect(d).not.toBe(riderResultsDigest([a, b]));
    expect(riderResultsDigest([{ ...removed, removedRule: "lapped" }, b])).not.toBe(d);
    expect(riderResultsDigest([{ ...removed, removedAt: 1001 }, b])).not.toBe(d);
    // the other rider's part is unchanged
    expect(d.endsWith(";2:12:4:DNF:finished:0:49:10")).toBe(true);
  });
});
