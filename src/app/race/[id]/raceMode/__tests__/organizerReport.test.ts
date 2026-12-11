import { describe, expect, it } from "vitest";
import { buildSchedule, DEFAULT_WAVE_GAP_MINUTES } from "../../schedule/Schedule";
import { dnsRows, reportCounts, startRows, withWaves } from "../organizerReport";
import { riderEditChanges, sharedCheckInChanges } from "@/stores/checkInChangesStore";
import useRiderStore from "@/stores/ridersStore";

const cat = (id: number, name: string, heat: number, startTime: string, extra = {}) =>
  ({ id, raceUuid: "R", name, subCategory: null, heat, startTime, status: "upcoming", ...extra }) as never;
const rider = (id: number, category: string, status = "standing", extra = {}) =>
  ({ id, raceUuid: "R", bibNumber: id, firstName: "F", lastName: `L${id}`, category, subCategory: null, status, ...extra }) as never;

const schedule = buildSchedule(
  [cat(1, "Elite", 1, "09:00", { status: "running" }), cat(2, "Masters", 2, "09:30")],
  DEFAULT_WAVE_GAP_MINUTES,
);
const riders = [rider(1, "Elite", "standing", { timeStartRace: "09:02:11" }), rider(2, "Masters", "DNS")];

describe("organizer report", () => {
  it("shows scheduled and actual start times", () => {
    expect(startRows(schedule, riders)).toEqual([
      { wave: 1, category: "Elite", scheduled: "09:00", actual: "09:02" },
      { wave: 2, category: "Masters", scheduled: "09:30", actual: "" },
    ]);
  });

  it("lists DNS riders however the status was set, and counts them once", () => {
    const dns = dnsRows(schedule, riders);
    expect(dns).toMatchObject([{ wave: 2, bib: 2, category: "Masters" }]);
    expect(reportCounts([], dns).get(2)).toBe(1);
    const change = { timestamp: "", kind: "status" as const, wave: 2, bib: 2, riderName: "", text: "standing → DNS", by: "" };
    expect(reportCounts([change], dns).get(2)).toBe(1);
  });

  it("reads CREATE / rider-card edits: removed, moved category, with the category's wave", () => {
    const removed = riderEditChanges({ action: "DELETE_RIDER", timestamp: "t", by: "Org", before: { bibNumber: 7, firstName: "A", lastName: "B", category: "Masters" } });
    const moved = riderEditChanges({
      action: "EDIT_RIDER", timestamp: "t", by: "Org",
      before: { bibNumber: 8, firstName: "C", lastName: "D", category: "Elite", team: "X" },
      after: { bibNumber: 8, firstName: "C", lastName: "D", category: "Masters", team: "X" },
    });
    expect(withWaves([...removed, ...moved], schedule).map((c) => [c.kind, c.text, c.wave])).toEqual([
      ["removed", "Removed from Masters", 2],
      ["category", "Elite → Masters", 2],
    ]);
  });

  it("shared race: removed riders and category moves show even before race day", () => {
    useRiderStore.setState({ riders: [rider(1, "Masters", "standing", { uuid: "a", heat: 2 })] });
    const early = new Date(2026, 10, 1, 12, 0).toISOString();
    const out = sharedCheckInChanges(
      [
        { seq: 1, type: "RiderEdited", heat: 2, eventAt: early, userName: "Org", riderUuid: "a", category: "Masters", previousCategory: "Elite" },
        { seq: 2, type: "RiderDeleted", heat: 1, eventAt: early, userName: "Org", riderUuid: "gone", bibNumber: 9, firstName: "Gil", lastName: "Gone", category: "Elite" },
      ],
      { uuid: "R", date: "2026-11-08" },
    );
    expect(out.map((c) => [c.kind, c.text, c.bib, c.riderName])).toEqual([
      ["removed", "Removed from Elite", 9, "Gone Gil"],
      ["category", "Elite → Masters", 1, "L1 F"],
    ]);
  });
});
