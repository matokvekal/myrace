/**
 * Replays the recorded dataset for every strategy, speed profile and engine option, and writes the tables.
 * Run by tests/evaluate.mjs (vite-node).
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { STRATEGIES, type StrategyId } from "../pipeline/strategies";
import type { RunId } from "./simulate";
import { BENCH_FPS, SCENARIOS } from "./scenarios";
import { simulate, type CachedFrame, type Outcome, type Profile, type SimOptions } from "./simulate";

const arg = (name: string, fallback: string) => {
  const i = process.argv.indexOf(`--${name}`);
  return i < 0 ? fallback : process.argv[i + 1]!;
};

if (process.argv.includes("--list")) {
  process.stdout.write(JSON.stringify(SCENARIOS.map((s) => s.name)));
  process.exit(0);
}

const root = process.cwd();
const median = (l: number[]) => (l.length ? [...l].sort((a, b) => a - b)[Math.floor(l.length / 2)]! : 0);
const engines = arg("engines", "v6-1536").split(",");
const label = arg("label", "strategies");

interface Recording { frames: CachedFrame[]; thumb: { w: number; h: number }; detMs: number; recMs: number }
function load(engine: string, scenario: string): Recording {
  const raw = JSON.parse(readFileSync(join(root, "reports/dataset", `${engine}.${scenario}.json`), "utf8")) as {
    thumb: { w: number; h: number };
    frames: { thumb: string; detMs: number; recMs: number; reads: CachedFrame["reads"] }[];
  };
  return {
    thumb: raw.thumb,
    detMs: median(raw.frames.map((f) => f.detMs)),
    recMs: median(raw.frames.filter((f) => f.reads.length).map((f) => f.recMs / f.reads.length)),
    frames: raw.frames.map((f) => ({ thumb: new Uint8Array(Buffer.from(f.thumb, "base64")), reads: f.reads })),
  };
}

const data = new Map(engines.map((e) => [e, SCENARIOS.map((s) => load(e, s.name))]));
/** This PC's measured speed per engine; the phones are ASSUMED multiples of it, not measurements. */
const speed = new Map<string, Profile>(engines.map((e) => [e, { detMs: median(data.get(e)!.map((r) => r.detMs)), recMs: median(data.get(e)!.map((r) => r.recMs)) }]));
const PROFILES = { "half PC time": 0.5, "PC": 1, "2x PC time": 2, "4x PC time": 4 };
const strategies: RunId[] = ["baseline", ...(Object.keys(STRATEGIES) as StrategyId[])];

interface Row { engine: string; strategy: RunId; profile: string; variant: string; scenario: string; outcome: Outcome }
const rows: Row[] = [];
function measure(engine: string, strategy: RunId, profile: keyof typeof PROFILES, variant: string, extra: Partial<SimOptions> = {}) {
  const base = speed.get(engine)!;
  SCENARIOS.forEach((scenario, i) => {
    const r = data.get(engine)![i]!;
    const outcome = simulate(scenario, r.frames, { strategy, profile: { detMs: base.detMs * PROFILES[profile], recMs: base.recMs * PROFILES[profile] }, fps: BENCH_FPS, thumb: r.thumb, ...extra });
    rows.push({ engine, strategy, profile, variant, scenario: scenario.name, outcome });
  });
}

for (const engine of engines) {
  for (const strategy of strategies) {
    for (const profile of Object.keys(PROFILES) as (keyof typeof PROFILES)[]) measure(engine, strategy, profile, "plain");
    measure(engine, strategy, "PC", "shaky camera", { shaky: true });
    measure(engine, strategy, "PC", "numeric only", { digitsOnly: true });
    measure(engine, strategy, "PC", "quick confirm", { tracker: { quickConfidence: 0.97 } });
    measure(engine, strategy, "PC", "no start list", { tracker: { startList: new Set() } });
  }
}

function total(list: Row[]) {
  const sum = (f: (o: Outcome) => number) => list.reduce((s, r) => s + f(r.outcome), 0);
  const matched = sum((o) => o.comparison.matched.length);
  const reported = matched + sum((o) => o.comparison.unexpected.length);
  const expected = matched + sum((o) => o.comparison.missed.length);
  const delays = list.flatMap((r) => r.outcome.delays).sort((a, b) => a - b);
  const q = (p: number) => (delays.length ? (delays[Math.min(delays.length - 1, Math.floor(delays.length * p))]! / 1000).toFixed(1) : "-");
  return {
    found: `${matched}/${expected}`,
    precision: reported ? `${Math.round((100 * matched) / reported)}%` : "-",
    wrong: reported - matched - sum((o) => o.comparison.duplicates),
    duplicates: sum((o) => o.comparison.duplicates),
    suppressed: sum((o) => o.suppressedRepeats),
    delay: `${q(0.5)} / ${q(0.95)} s`,
    backlog: `${(Math.max(...list.map((r) => r.outcome.backlogMs)) / 1000).toFixed(1)} s`,
    buffered: Math.max(...list.map((r) => r.outcome.peakBuffered)),
    recognized: sum((o) => o.boxesRecognized),
    detections: sum((o) => o.detectCalls),
  };
}

const table = (head: string[], body: (string | number)[][]) => [head, head.map(() => "---"), ...body].map((r) => `| ${r.join(" | ")} |`).join("\n");
const pick = (f: Partial<Row>) => rows.filter((r) => Object.entries(f).every(([k, v]) => r[k as keyof Row] === v));
const riders = SCENARIOS.reduce((s, x) => s + x.plates.length, 0);
const lines: string[] = [`# Strategy comparison (generated by tests/evaluate.mjs)`, ``, `${SCENARIOS.length} synthetic scenarios, ${riders} rider passages, captured at ${BENCH_FPS} fps (the live harness offers strategy A up to 30 fps).`, `Measured on this PC: ${engines.map((e) => `${e} det ${Math.round(speed.get(e)!.detMs)} ms + ${Math.round(speed.get(e)!.recMs)} ms per box`).join("; ")}.`, `Other speed profiles multiply these times; they are assumptions, not phone measurements.`];

for (const engine of engines) {
  lines.push(``, `## ${engine}: all scenarios`, ``);
  lines.push(table(["strategy", "speed", "found", "precision", "wrong", "dupl.", "repeats held back", "delay median / p95", "longest backlog", "frames held max", "detector runs", "crops read"],
    strategies.flatMap((s) => Object.keys(PROFILES).map((p) => {
      const t = total(pick({ engine, strategy: s, profile: p, variant: "plain" }));
      return [s, p, t.found, t.precision, t.wrong, t.duplicates, t.suppressed, t.delay, t.backlog, t.buffered, t.detections, t.recognized];
    }))));
  lines.push(``, `### ${engine}: found per scenario at PC speed`, ``);
  lines.push(table(["scenario", ...strategies], SCENARIOS.map((sc) => [sc.name, ...strategies.map((s) => {
    const t = total(pick({ engine, strategy: s, profile: "PC", variant: "plain", scenario: sc.name }));
    return `${t.found}${t.wrong || t.duplicates ? ` (+${t.wrong + t.duplicates} bad)` : ""}`;
  })])));
  lines.push(``, `### ${engine}: options at PC speed (found, wrong, duplicates)`, ``);
  lines.push(table(["option", ...strategies], ["plain", "shaky camera", "numeric only", "quick confirm", "no start list"].map((v) => [v, ...strategies.map((s) => {
    const t = total(pick({ engine, strategy: s, profile: "PC", variant: v }));
    return `${t.found}, ${t.wrong}, ${t.duplicates}`;
  })])));
}

writeFileSync(join(root, "reports/dataset", `${label}.md`), lines.join("\n") + "\n");
writeFileSync(join(root, "reports/dataset", `${label}.json`), JSON.stringify(rows.map((r) => ({ ...r, outcome: { ...r.outcome, comparison: { matched: r.outcome.comparison.matched.map((m) => m.bib), missed: r.outcome.comparison.missed.map((m) => m.bib), unexpected: r.outcome.comparison.unexpected.map((u) => u.bib), duplicates: r.outcome.comparison.duplicates } } }))));
process.stdout.write(lines.join("\n") + "\n");
