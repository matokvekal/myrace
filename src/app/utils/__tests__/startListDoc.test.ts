import { describe, expect, it } from "vitest";
import { riderListDoc } from "../startListDoc";
import { toCsv, toHtml } from "../shareTable";

const cat = (id: number, name: string, heat: number, startTime: string, extra = {}) =>
  ({ id, raceUuid: "R", name, subCategory: null, heat, startTime, ...extra }) as never;
const rider = (bibNumber: number, lastName: string, category: string) =>
  ({ id: bibNumber, raceUuid: "R", bibNumber, firstName: "A", lastName, category, subCategory: null, phone: "050", team: "Club" }) as never;
const t = (_key: string, fallback: string) => fallback;

describe("rider list document", () => {
  const doc = riderListDoc(
    "Cup",
    [rider(7, "Late", "Masters"), rider(3, "Early", "Elite"), rider(2, "=HYPERLINK(1)", "Elite"), rider(9, "Out", "Hidden")],
    [cat(1, "Elite", 1, "09:00"), cat(2, "Masters", 2, "09:30"), cat(3, "Hidden", 3, "10:00", { ignored: true })],
    t,
  );

  it("holds only bib, name, category, wave and start time, in start order", () => {
    expect(doc.sections).toHaveLength(1);
    expect(doc.sections[0].columns).toEqual(["Bib", "Name", "Category", "Wave", "Start time"]);
    expect(doc.sections[0].rows.map((r) => [r[0], r[2], r[3], r[4]])).toEqual([
      [2, "Elite", 1, "09:00"],
      [3, "Elite", 1, "09:00"],
      [7, "Masters", 2, "09:30"],
    ]);
    expect(JSON.stringify(doc)).not.toMatch(/050|Club/);
  });

  it("writes a CSV Excel reads (BOM) that cannot run a formula, and escapes HTML", () => {
    const csv = toCsv(doc);
    expect(csv.charCodeAt(0)).toBe(0xfeff);
    expect(csv).toContain("'=HYPERLINK(1) A");
    expect(toHtml({ fileName: "x", title: "<b>", sections: [] })).toContain("&lt;b&gt;");
  });
});
