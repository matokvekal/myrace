/** UCI rules F2 (migration 017), no database: the RiderRemoved payload, the column list and the migration file. */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { payloadError } from "../src/races/schemas";
import { RIDER_COLUMNS } from "../src/races/repo";
import { migrationFiles } from "../src/db/migrate";
import { ACTION_TYPES } from "../../src/shared/race/actions";

const U = "00000000-0000-4000-8000-0000000000aa";
const sql = readFileSync(join(__dirname, "../sql/017-uci-removal.sql"), "utf8");
const code = sql.split("\n").filter((l) => !l.trim().startsWith("--")).join("\n");

describe("RiderRemoved payload", () => {
  it("accepts a removal under either rule and a reinstatement (rule null)", () => {
    expect(payloadError("RiderRemoved", { riderUuid: U, rule: "pct80" })).toBeNull();
    expect(payloadError("RiderRemoved", { riderUuid: U, rule: "lapped" })).toBeNull();
    expect(payloadError("RiderRemoved", { riderUuid: U, rule: null })).toBeNull();
  });
  it("refuses anything else: unknown rule, missing rule, extra fields (a device cannot set time, laps or order)", () => {
    expect(payloadError("RiderRemoved", { riderUuid: U, rule: "dnf" })).not.toBeNull();
    expect(payloadError("RiderRemoved", { riderUuid: U })).not.toBeNull();
    expect(payloadError("RiderRemoved", { riderUuid: "x", rule: "pct80" })).not.toBeNull();
    for (const extra of [{ removedAt: 1 }, { removedLaps: 2 }, { removedSeq: 3 }, { removedPolicy: "v9" }]) {
      expect(payloadError("RiderRemoved", { riderUuid: U, rule: "pct80", ...extra })).not.toBeNull();
    }
  });
  it("is in the catalog right after StatusCorrection", () => {
    expect(ACTION_TYPES.indexOf("RiderRemoved")).toBe(ACTION_TYPES.indexOf("StatusCorrection") + 1);
  });
});

describe("storage", () => {
  it("the five removal fields are loaded and saved with the other rider columns", () => {
    for (const c of ["removedRule", "removedAt", "removedLaps", "removedSeq", "removedPolicy"]) expect(RIDER_COLUMNS).toContain(c);
  });
  it("migration 017 is discovered by the runner, after 016", () => {
    const files = migrationFiles();
    expect(files).toContain("017-uci-removal.sql");
    expect(files.indexOf("017-uci-removal.sql")).toBeGreaterThan(files.indexOf("016-uci-rule-flags.sql"));
  });
  it("migration 017 is additive: nullable columns only, nothing dropped or rewritten, no foreign keys", () => {
    for (const col of ["removedRule", "removedAt", "removedLaps", "removedSeq", "removedPolicy"]) {
      expect(code).toMatch(new RegExp(`ADD COLUMN IF NOT EXISTS "${col}"`));
    }
    expect(code).not.toMatch(/ADD COLUMN[^;]*NOT NULL/); // every existing rider stays valid (all NULL = not removed)
    expect(code).not.toMatch(/\b(DELETE|TRUNCATE|UPDATE|REFERENCES|FOREIGN KEY)\b/i);
    expect(code.match(/\bDROP\b/gi)).toHaveLength(1); // only the old CHECK, replaced by a wider one
    expect(code).toMatch(/DROP CONSTRAINT IF EXISTS race_events_type_check/);
    expect(code).toMatch(/"removedRule" IN \('pct80', 'lapped'\)/);
    expect(code).toMatch(/INSERT INTO schema_migrations \(version\) VALUES \('017-uci-removal'\) ON CONFLICT/);
  });
  it("the widened CHECK lists exactly the action catalog (so no action can be refused by the database)", () => {
    const from = code.indexOf("race_events_type_check CHECK");
    const listed = [...code.slice(from, code.indexOf("'RaceAdmin'));") + 12).matchAll(/'(\w+)'/g)].map((m) => m[1]);
    expect(listed).toEqual([...ACTION_TYPES]);
  });
});
