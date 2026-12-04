import { describe, expect, it, vi } from "vitest";
import * as XLSX from "xlsx";

/** Capture the workbook the export would write instead of downloading a file. */
const written = vi.hoisted(() => ({ wb: null as unknown }));
vi.mock("xlsx", async (importOriginal) => {
  const real = await importOriginal<typeof import("xlsx")>();
  return { ...real, writeFile: (wb: unknown) => { written.wb = wb; } };
});

import { exportRaceToXlsx } from "../raceExport";
import { importRaceFromXlsx } from "../raceImport";
import { makeCategory, makeRider } from "@/test/factories";
import type { RaceProps } from "@/types/types";

const race = { id: 1, uuid: "race-1", name: "Export Cup", date: "2026-06-01", status: "running" } as RaceProps;

async function roundTrip(riders: ReturnType<typeof makeRider>[], cat = makeCategory({ name: "Elite", rule80: true, ruleLapped: true })) {
  written.wb = null;
  await exportRaceToXlsx(race, [cat], riders, "", "tester");
  const wb = written.wb as XLSX.WorkBook;
  const buffer = XLSX.write(wb, { type: "array", bookType: "xlsx" });
  const file = new File([buffer], "race.xlsx");
  return importRaceFromXlsx(file);
}

describe("export / import and the UCI removal", () => {
  it("keeps the category switches and a rider's removal through a file", async () => {
    const removed = makeRider({ id: 7, bibNumber: 17, lapsCounter: 2, removedRule: "lapped", removedAt: 1_700_000_000_000, removedLaps: 2, removedSeq: 41, removedPolicy: "commissaire-removal-v1" });
    const plain = makeRider({ id: 8, bibNumber: 18 });
    const out = await roundTrip([removed, plain]);
    expect(out.categories[0]).toMatchObject({ name: "Elite", rule80: true, ruleLapped: true });
    const a = out.riders.find((r) => r.bibNumber === 17)!;
    expect(a).toMatchObject({ removedRule: "lapped", removedAt: 1_700_000_000_000, removedLaps: 2, removedSeq: 41, removedPolicy: "commissaire-removal-v1" });
    const b = out.riders.find((r) => r.bibNumber === 18)!;
    expect(b.removedRule ?? null).toBeNull();
    expect("removedAt" in b).toBe(false); // a rider without a removal gets no removal fields at all
  });

  it("a file written by an older app (no UCI columns) imports exactly as before: switches off, nobody removed", async () => {
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([["Field", "Value"], ["uuid", "race-old"], ["name", "Old Cup"]]), "Race");
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([["id", "raceUuid", "name", "laps", "heat", "status"], [1, "race-old", "Elite", 4, 1, "finished"]]), "Categories");
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([["id", "raceUuid", "bibNumber", "category", "status", "raceStatus"], [1, "race-old", 5, "Elite", "standing", "finished"]]), "Riders");
    const file = new File([XLSX.write(wb, { type: "array", bookType: "xlsx" })], "old.xlsx");
    const out = await importRaceFromXlsx(file);
    expect(out.categories[0].rule80).toBe(false);
    expect(out.categories[0].ruleLapped).toBe(false);
    expect(out.riders[0].removedRule ?? null).toBeNull();
    expect("removedAt" in out.riders[0]).toBe(false);
  });
});
