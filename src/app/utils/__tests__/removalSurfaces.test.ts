import { describe, expect, it } from "vitest";
import calculatePositions from "../calculatePosition";
import { buildCategoryResults } from "../boardResults";
import { getRiderStatusInfo } from "../statusChip";
import { planWaveFinish } from "../waveFinish";
import { computeFinalRiders } from "../finalizeRace";
import { makeCategory, makeRider } from "@/test/factories";

/** UCI removal on the app's result surfaces: status chip, Board rows, Finish Wave / Finish Race. */
const at = (min: number) => `2026-06-01T10:${String(min).padStart(2, "0")}:00.000Z`;

describe("status chip", () => {
  it("shows the rule and the laps down for a removed rider; DNF/DNS/DSQ keep their own chip; no removal = unchanged", () => {
    expect(getRiderStatusInfo({ status: "standing", raceStatus: "finished", removedRule: "pct80", lapsCounter: 3, totalLaps: 5 }).label).toBe("80% / -2 LAPS");
    expect(getRiderStatusInfo({ status: "standing", raceStatus: "finished", removedRule: "lapped", lapsCounter: 4, totalLaps: 5 }).label).toBe("LAPPED / -1 LAP");
    expect(getRiderStatusInfo({ status: "standing", raceStatus: "finished", removedRule: "lapped" }).label).toBe("LAPPED");
    expect(getRiderStatusInfo({ status: "DNF", raceStatus: "finished", removedRule: "pct80", lapsCounter: 3, totalLaps: 5 }).label).toBe("DNF");
    expect(getRiderStatusInfo({ status: "standing", raceStatus: "finished" }).label).toBe("Finish");
    expect(getRiderStatusInfo({ status: "standing", raceStatus: "running", removedRule: null }).label).toBe("Running");
  });
});

describe("Board results", () => {
  const field = () => [
    makeRider({ id: 1, bibNumber: 1, lapsCounter: 5, totalLaps: 5, raceStatus: "finished", timeArrive: at(50) }),
    makeRider({ id: 2, bibNumber: 2, lapsCounter: 4, totalLaps: 5, raceStatus: "finished", timeArrive: at(52) }),
    makeRider({ id: 3, bibNumber: 3, lapsCounter: 4, totalLaps: 5, raceStatus: "finished", timeArrive: at(41), removedRule: "pct80", removedAt: 41, removedSeq: 9, removedLaps: 4 }),
    makeRider({ id: 4, bibNumber: 4, lapsCounter: 3, totalLaps: 5, raceStatus: "finished", timeArrive: at(45), removedRule: "lapped", removedAt: 45, removedSeq: 10, removedLaps: 3 }),
    makeRider({ id: 5, bibNumber: 5, lapsCounter: 3, totalLaps: 5, raceStatus: "finished", status: "DNF" }),
  ];

  it("keeps the classified order (normal riders first), shows the reason on removed riders and DNF after them", () => {
    const all = field();
    const positioned = calculatePositions(all);
    const rows = buildCategoryResults([...positioned, ...all.filter((r) => r.status === "DNF")]);
    expect(rows.map((r) => [r.rider.bibNumber, r.position, r.label])).toEqual([
      [1, 1, null],
      [2, 2, null],
      [3, 3, "80% / -1 LAP"], // 4 laps, still behind the normal finisher with 4 laps
      [4, 4, "LAPPED / -2 LAPS"],
      [5, null, "DNF"],
    ]);
  });

  it("without any removal the rows are produced exactly as before (laps first, no labels)", () => {
    const plain = field().map((r) => ({ ...r, removedRule: null, removedAt: null, removedSeq: null, removedLaps: null }));
    const rows = buildCategoryResults([...calculatePositions(plain), ...plain.filter((r) => r.status === "DNF")]);
    expect(rows.map((r) => [r.rider.bibNumber, r.position, r.label])).toEqual([[1, 1, null], [3, 2, null], [2, 3, null], [4, 4, null], [5, null, "DNF"]]);
  });
});

describe("Finish Wave and Finish Race never overwrite a removal", () => {
  const cat = makeCategory({ name: "Men Elite", status: "running", laps: 5, heat: 1 });
  const removed = makeRider({ id: 11, bibNumber: 11, category: "Men Elite", raceStatus: "finished", status: "standing", lapsCounter: 3, totalLaps: 5, timeArrive: at(40), removedRule: "pct80", removedAt: 40, removedSeq: 3, removedLaps: 3, removedPolicy: "commissaire-removal-v1" });
  const racing = makeRider({ id: 12, bibNumber: 12, category: "Men Elite", raceStatus: "running", status: "standing", lapsCounter: 4, totalLaps: 5, timeArrive: at(48) });

  it("planWaveFinish leaves the removed rider alone and closes out only the rider still racing", () => {
    const plan = planWaveFinish([cat], [removed, racing], removed.raceUuid, new Date("2026-06-01T11:00:00Z"));
    expect(plan.closedOut.map((r) => r.id)).toEqual([12]);
    for (const r of [...plan.finalized, ...plan.closedOut, ...plan.markedDNS]) expect(r.id === 11 ? r.removedRule : "x").not.toBe(null);
    expect(plan.finalized.find((r) => r.id === 11)).toMatchObject({ removedRule: "pct80", removedLaps: 3, removedSeq: 3 });
  });

  it("the final classification keeps the removal, status and place of a removed rider", () => {
    const final = computeFinalRiders([removed, racing], new Date("2026-06-01T11:00:00Z"), [cat]);
    const r = final.find((x) => x.id === 11)!;
    expect(r).toMatchObject({ removedRule: "pct80", removedAt: 40, removedSeq: 3, removedLaps: 3, removedPolicy: "commissaire-removal-v1", raceStatus: "finished" });
    expect(r.status).not.toBe("DNF");
    expect(final.find((x) => x.id === 12)!.position_category).toBe(1); // the normal rider is classified ahead of the removed one
    expect(r.position_category).toBe(2);
  });
});
