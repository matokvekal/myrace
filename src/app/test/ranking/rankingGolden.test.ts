/**
 * UCI 80% / LAPPED — Phase A: golden master of the CURRENT behaviour of all five ranking paths.
 *
 * `fixtures/ranking-golden.json` was recorded from commit 35d5c36 (1.2.1-rc.8) BEFORE any UCI code.
 * For each of the 1,000 seeded scenarios it holds a digest of every path's output (engine, client,
 * Board, spectator LIVE overall / by category, RESULTS order), plus the full readable output of the
 * first few scenarios. A later change that moves any digest is a regression until explained.
 *
 *   UPDATE_RANKING_GOLDEN=1 npx vitest run src/app/test/ranking/rankingGolden.test.ts
 * rewrites the file. Only ever do that on a commit that is meant to change ranking — and say so in
 * the review. Never to make a failing run pass.
 */
import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { buildScenario, SCENARIO_COUNT, seeds } from "./scenarios";
import { runPaths } from "./rankingPaths";

const FILE = join(dirname(fileURLToPath(import.meta.url)), "fixtures", "ranking-golden.json");
const PATHS = ["engine", "client", "board", "liveOverall", "liveCategory", "results"] as const;
const READABLE = 6;

const digest = (v: unknown) => createHash("sha256").update(JSON.stringify(v)).digest("hex").slice(0, 16);

function record() {
  const digests: Record<string, string[]> = Object.fromEntries(PATHS.map((p) => [p, [] as string[]]));
  const readable: Record<string, unknown> = {};
  for (const seed of seeds()) {
    const out = runPaths(buildScenario(seed));
    for (const p of PATHS) digests[p].push(digest(out[p]));
    if (seed < 1000 + READABLE) readable[String(seed)] = out;
  }
  return { recordedAt: "commit 35d5c36 (1.2.1-rc.8), before UCI work", scenarios: SCENARIO_COUNT, firstSeed: 1000, digests, readable };
}

describe("ranking golden master (current behaviour of every path)", () => {
  if (process.env.UPDATE_RANKING_GOLDEN === "1") {
    it("rewrites the golden file", () => {
      writeFileSync(FILE, JSON.stringify(record(), null, 1) + "\n");
      expect(existsSync(FILE)).toBe(true);
    }, 120_000);
    return;
  }

  const golden = JSON.parse(readFileSync(FILE, "utf8")) as ReturnType<typeof record>;

  // Run every scenario once and share the digests between the tests below.
  let current: Record<string, string[]> | null = null;
  const currentDigests = () => {
    if (current) return current;
    const d: Record<string, string[]> = Object.fromEntries(PATHS.map((p) => [p, [] as string[]]));
    for (const seed of seeds()) {
      const out = runPaths(buildScenario(seed));
      for (const p of PATHS) d[p].push(digest(out[p]));
    }
    return (current = d);
  };

  it("covers 1,000 scenarios on every path", () => {
    expect(golden.scenarios).toBe(SCENARIO_COUNT);
    for (const p of PATHS) expect(golden.digests[p]).toHaveLength(SCENARIO_COUNT);
  });

  for (const p of PATHS) {
    it(`${p}: all 1,000 scenarios produce exactly the recorded result`, () => {
      const changed: number[] = [];
      const now = currentDigests()[p];
      for (const [i, seed] of seeds().entries()) if (now[i] !== golden.digests[p][i]) changed.push(seed);
      expect(changed.slice(0, 10), `${changed.length} scenario(s) changed on '${p}'; first seeds`).toEqual([]);
    }, 120_000);
  }

  it("the readable scenarios match field by field (so a diff is easy to read)", () => {
    for (const [seed, expected] of Object.entries(golden.readable)) {
      expect(JSON.parse(JSON.stringify(runPaths(buildScenario(Number(seed))))), `seed ${seed}`).toEqual(expected);
    }
  });
});
