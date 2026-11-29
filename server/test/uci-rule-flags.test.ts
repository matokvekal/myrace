/** UCI rules F1 (migration 016), no database: the payload schema, the column list and the migration file. */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { payloadError } from "../src/races/schemas";
import { CATEGORY_COLUMNS } from "../src/races/repo";
import { migrationFiles } from "../src/db/migrate";

const U = "00000000-0000-4000-8000-0000000000aa";
const sql = readFileSync(join(__dirname, "../sql/016-uci-rule-flags.sql"), "utf8");
const baseCategory = { uuid: U, name: "Elite", subCategory: null, laps: 4, heat: 1, startTime: null, color: null, linkGroup: null, importOrder: null };

describe("CategoryEdited / CategoryAdded payloads", () => {
  it("accept the two switches as booleans", () => {
    expect(payloadError("CategoryEdited", { categoryUuid: U, changes: { rule80: true, ruleLapped: false } })).toBeNull();
    expect(payloadError("CategoryAdded", { category: { ...baseCategory, rule80: true, ruleLapped: true } })).toBeNull();
  });
  it("refuse anything else (strict: no string, no number, no unknown key)", () => {
    expect(payloadError("CategoryEdited", { categoryUuid: U, changes: { rule80: "yes" } })).not.toBeNull();
    expect(payloadError("CategoryEdited", { categoryUuid: U, changes: { ruleLapped: 1 } })).not.toBeNull();
    expect(payloadError("CategoryEdited", { categoryUuid: U, changes: { rule100: true } })).not.toBeNull();
  });
  it("a payload WITHOUT the switches is still valid (older apps keep working)", () => {
    expect(payloadError("CategoryEdited", { categoryUuid: U, changes: { laps: 5 } })).toBeNull();
    expect(payloadError("CategoryAdded", { category: baseCategory })).toBeNull();
  });
});

describe("storage", () => {
  it("the switches are loaded and saved with the other category columns", () => {
    expect(CATEGORY_COLUMNS).toContain("rule80");
    expect(CATEGORY_COLUMNS).toContain("ruleLapped");
  });
  it("migration 016 is discovered by the runner", () => {
    expect(migrationFiles()).toContain("016-uci-rule-flags.sql");
  });
  it("migration 016 is additive and defaults every existing category to OFF", () => {
    expect(sql).toMatch(/ADD COLUMN IF NOT EXISTS "rule80" boolean NOT NULL DEFAULT false/);
    expect(sql).toMatch(/ADD COLUMN IF NOT EXISTS "ruleLapped" boolean NOT NULL DEFAULT false/);
    const code = sql.split("\n").filter((l) => !l.trim().startsWith("--")).join("\n");
    expect(code).not.toMatch(/\b(DROP|DELETE|TRUNCATE|UPDATE|REFERENCES|FOREIGN KEY)\b/i);
    expect(code).toMatch(/INSERT INTO schema_migrations \(version\) VALUES \('016-uci-rule-flags'\) ON CONFLICT/);
  });
});

describe("WaveStarted overlap (feature 2)", () => {
  const start = { heat: 2, categoryUuids: [U] };
  it("accepts overlap: true only; a start without it is unchanged", () => {
    expect(payloadError("WaveStarted", start)).toBeNull();
    expect(payloadError("WaveStarted", { ...start, overlap: true })).toBeNull();
    expect(payloadError("WaveStarted", { ...start, overlap: false })).not.toBeNull();
    expect(payloadError("WaveStarted", { ...start, overlap: "yes" })).not.toBeNull();
    expect(payloadError("WaveStarted", { heat: 2, overlaps: true })).not.toBeNull();
  });
});

describe("minimum lap setting (feature 4): the existing range, 0 = off", () => {
  const change = (minLapSeconds: unknown) => payloadError("SettingChanged", { changes: { minLapSeconds } });
  it("accepts 0 (off), the quick choices, the old choices and the engine's maximum", () => {
    for (const v of [0, 60, 180, 300, 600, 30, 90, 3600]) expect(change(v), String(v)).toBeNull();
  });
  it("refuses a negative, fractional, non-numeric or too large value", () => {
    for (const v of [-1, 1.5, "180", null, 3601]) expect(change(v), String(v)).not.toBeNull();
  });
});

