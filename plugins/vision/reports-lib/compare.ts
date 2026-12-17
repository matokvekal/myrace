/**
 * Field-trial comparison. Pure: observations in, numbers out. Every figure states its denominator, and nothing here changes
 * an observation. Observation times are the cameras' ORIGINAL capture times; OCR or upload time is never used.
 *
 * Reference = the official crossings (judges, or an imported RFID list). Matching an observation to a reference crossing is by
 * time window only (never by the number read), so a wrong number is a wrong number and not a missed rider.
 */
import { calibrate, type Confidence, type Level } from "../confidence/engine";

export interface Reference { bib: string; tMs: number }
export interface ObsRead { model: string; bib: string | null; confidence: number }
export interface Obs {
  id: string; cameraId: string; role: "front" | "rear"; tMs: number; uncertaintyMs: number; reads: ObsRead[];
  confidence?: Pick<Confidence, "bib" | "crossing" | "position"> | null;
}
export interface Options { windowMs: number; minReadConfidence: number }
export const DEFAULTS: Options = { windowMs: 1500, minReadConfidence: 0.5 };

export interface Figures {
  label: string;
  /** Official crossings this source could have seen. */
  reference: number;
  /** Official crossings with at least one observation in the window. */
  detected: number;
  missed: number;
  /** Observations that match no official crossing (false detections or riders the reference lacks). */
  extra: number;
  /** Official crossings seen more than once by the same source (duplicates). */
  duplicates: number;
  /** Among detected crossings: number read right / wrong / not read. */
  bibRight: number; bibWrong: number; bibNone: number;
  /** Signed time error vs the reference, ms: median and 95th percentile of the absolute error. */
  timeMedianMs: number | null; timeP95Ms: number | null;
  /** Share of pairs of detected riders that the source orders like the reference. null = fewer than 2. */
  orderAgreement: number | null;
}

const pct = (xs: number[], p: number) => { if (!xs.length) return null; const s = [...xs].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.max(0, Math.ceil(p * s.length) - 1))]!; }; // nearest rank
const median = (xs: number[]) => { if (!xs.length) return null; const s = [...xs].sort((a, b) => a - b); const m = s.length >> 1; return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2; };

/** For one source (a set of observations and a way to read a number from each): the figures against the reference. */
export function figures(label: string, ref: Reference[], obs: Obs[], bibOf: (o: Obs) => string | null, opt: Options = DEFAULTS): Figures {
  // One-to-one, nearest first: an observation belongs to at most ONE official crossing (a bunch is closer together than the window).
  const candidates = ref.flatMap((r, ri) => obs.map((o) => ({ ri, o, d: Math.abs(o.tMs - r.tMs) }))).filter((c) => c.d <= opt.windowMs).sort((x, y) => x.d - y.d);
  const owner = new Map<string, number>();
  const per: Obs[][] = ref.map(() => []);
  for (const c of candidates) { if (owner.has(c.o.id)) continue; owner.set(c.o.id, c.ri); per[c.ri]!.push(c.o); }
  const pairs = ref.map((r, i) => ({ r, near: per[i]! }));
  const seen = pairs.filter((p) => p.near.length);
  let right = 0, wrong = 0, none = 0;
  const err: number[] = [];
  for (const p of seen) {
    const reads = p.near.map(bibOf);
    if (reads.includes(p.r.bib)) right++; else if (reads.some((b) => b !== null)) wrong++; else none++;
    err.push(p.near[0]!.tMs - p.r.tMs);
  }
  let agree = 0, total = 0;
  const ordered = seen.map((p) => ({ ref: p.r.tMs, obs: p.near[0]!.tMs }));
  for (let i = 0; i < ordered.length; i++) for (let j = i + 1; j < ordered.length; j++) { total++; if (Math.sign(ordered[i]!.ref - ordered[j]!.ref) === Math.sign(ordered[i]!.obs - ordered[j]!.obs)) agree++; }
  return {
    label, reference: ref.length, detected: seen.length, missed: ref.length - seen.length,
    extra: obs.filter((o) => !owner.has(o.id)).length,
    duplicates: pairs.filter((p) => p.near.length > 1 && new Set(p.near.map((o) => o.cameraId)).size < p.near.length).length,
    bibRight: right, bibWrong: wrong, bibNone: none,
    timeMedianMs: median(err.map((e) => Math.abs(e))), timeP95Ms: pct(err.map((e) => Math.abs(e)), 0.95),
    orderAgreement: total ? agree / total : null,
  };
}

/** The number a model read on an observation (best read at or above the confidence floor). */
export const bibOfModel = (model: string | null, floor = DEFAULTS.minReadConfidence) => (o: Obs): string | null => {
  const reads = o.reads.filter((r) => (model === null || r.model === model) && r.bib && r.confidence >= floor).sort((a, b) => b.confidence - a.confidence);
  return reads[0]?.bib ?? null;
};

export interface Report {
  reference: string;
  rows: { cameras: Figures[]; roles: Figures[]; models: Figures[]; combined: Figures };
  /** Model A against model B on the SAME observations: how often each read right, and how often they agreed. */
  modelPair: { a: string; b: string; bothRight: number; onlyA: number; onlyB: number; neither: number; agreeWhenBothRead: number | null } | null;
  confidence: ReturnType<typeof calibrate> | null;
}

export function compare(referenceName: string, ref: Reference[], obs: Obs[], models: string[], opt: Options = DEFAULTS): Report {
  const anyModel = bibOfModel(null, opt.minReadConfidence);
  const cameraIds = [...new Set(obs.map((o) => o.cameraId))].sort();
  const rows = {
    cameras: cameraIds.map((c) => figures(`camera ${c.slice(0, 4)} (${obs.find((o) => o.cameraId === c)!.role})`, ref, obs.filter((o) => o.cameraId === c), anyModel, opt)),
    roles: (["front", "rear"] as const).map((r) => figures(`${r} cameras`, ref, obs.filter((o) => o.role === r), anyModel, opt)),
    models: models.map((m) => figures(`model ${m}`, ref, obs, bibOfModel(m, opt.minReadConfidence), opt)),
    combined: figures("all cameras combined", ref, obs, anyModel, opt),
  };
  let modelPair: Report["modelPair"] = null;
  if (models.length >= 2) {
    const [a, b] = models as [string, string];
    const A = bibOfModel(a, opt.minReadConfidence), B = bibOfModel(b, opt.minReadConfidence);
    let bothRight = 0, onlyA = 0, onlyB = 0, neither = 0, bothRead = 0, same = 0;
    for (const r of ref) {
      // only observations where BOTH models ran: a stopped lane is not "wrong"
      const near = obs.filter((o) => Math.abs(o.tMs - r.tMs) <= opt.windowMs && o.reads.some((x) => x.model === a) && o.reads.some((x) => x.model === b));
      if (!near.length) continue;
      const ra = near.some((o) => A(o) === r.bib), rb = near.some((o) => B(o) === r.bib);
      if (ra && rb) bothRight++; else if (ra) onlyA++; else if (rb) onlyB++; else neither++;
      const x = near.map(A).find((v) => v), y = near.map(B).find((v) => v);
      if (x && y) { bothRead++; if (x === y) same++; }
    }
    modelPair = { a, b, bothRight, onlyA, onlyB, neither, agreeWhenBothRead: bothRead ? same / bothRead : null };
  }
  // Confidence statistics: was each level right? (BIB right = a near observation read the reference number.)
  const rowsC = obs.filter((o) => o.confidence).map((o) => {
    const r = ref.reduce<Reference | null>((best, x) => (Math.abs(x.tMs - o.tMs) <= opt.windowMs && (!best || Math.abs(x.tMs - o.tMs) < Math.abs(best.tMs - o.tMs)) ? x : best), null);
    return { confidence: o.confidence as Confidence, bibRight: r ? anyModel(o) === r.bib : undefined, crossingRight: r !== null };
  });
  return { reference: referenceName, rows, modelPair, confidence: rowsC.length ? calibrate(rowsC) : null };
}

const fmt = (v: number | null, d = 0) => (v === null ? "" : d ? v.toFixed(d) : String(Math.round(v)));
const cell = (raw: string) => { const s = /^[=+@-]/.test(raw) ? `'${raw}` : raw; return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; }; // a leading = + @ - would be a formula in a spreadsheet
/** CSV for spreadsheets: one row per source. Contains bib numbers only through counts, no names. */
export function toCsv(r: Report): string {
  const head = ["reference", "source", "official crossings", "detected", "missed", "extra detections", "duplicates", "bib right", "bib wrong", "bib not read", "time error median ms", "time error p95 ms", "order agreement"];
  const all = [...r.rows.cameras, ...r.rows.roles, ...r.rows.models, r.rows.combined];
  const lines = all.map((f) => [r.reference, f.label, f.reference, f.detected, f.missed, f.extra, f.duplicates, f.bibRight, f.bibWrong, f.bibNone, fmt(f.timeMedianMs), fmt(f.timeP95Ms), fmt(f.orderAgreement, 3)].map((x) => cell(String(x))).join(","));
  return "\ufeff" + [head.join(","), ...lines].join("\r\n") + "\r\n";
}
export type { Level };
