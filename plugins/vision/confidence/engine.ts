/**
 * Multi-dimensional confidence for one rider's crossing: BIB, CROSSING and POSITION, each HIGH / MEDIUM / LOW / UNKNOWN,
 * with the reasons that produced it. Pure rules over observations: it knows nothing about any OCR engine (a read is a number,
 * a confidence, a model name and the picture it came from) and it never changes an observation.
 *
 * Independence: the same picture read by several models, or read twice, is ONE piece of evidence. Distinct pictures of the
 * same camera count separately only when captured at least `frameGapMs` apart (neighbouring video frames are nearly the same
 * picture). Different cameras and judge registrations are independent of each other.
 *
 * Nothing here assigns DNF or counts an unconfirmed crossing: `decide` only says "count" / "do not count" and "review".
 * The default rules are starting values, NOT yet validated against real race data (see `calibrate`).
 */
export type Level = "HIGH" | "MEDIUM" | "LOW" | "UNKNOWN";
/** What the Harvey-ball icon shows. VERY_HIGH = HIGH that a judge confirmed or two independent cameras agree on. */
export type Display = "UNKNOWN" | "LOW" | "MEDIUM" | "HIGH" | "VERY_HIGH";
export type Dimension = "bib" | "crossing" | "position";

export interface Reason { dimension: Dimension; code: string; text: string; effect: "raises" | "lowers" | "sets" }
export interface Result { level: Level; display: Display; reasons: Reason[] }
export interface Confidence { bib: Result; crossing: Result; position: Result }

/** One read of a number. `frameId` identifies the picture: same cameraId + same frameId = same image. */
export interface BibObservation {
  source: "camera" | "judge";
  cameraId?: string;
  model?: string;
  frameId?: string;
  tMs: number;
  bib: string;
  /** Recogniser confidence 0..1 (cameras only). */
  confidence?: number;
}
export interface CrossingObservation {
  source: "camera" | "judge";
  cameraId?: string;
  tMs: number;
  uncertaintyMs: number;
  /** Extrapolated: the rider was first seen at or past the line. */
  estimated?: boolean;
  /** The rider's track was followed without a break through the line (cameras). */
  continuousTrack?: boolean;
  /** The front wheel, not the box centre, was used. */
  frontWheel?: boolean;
}
export interface Neighbours {
  /** Time to the previous and next crossing, any camera, ms (null = none close by). */
  gapBeforeMs: number | null;
  gapAfterMs: number | null;
  /** Uncertainty of those neighbours, ms. */
  neighbourUncertaintyMs?: number;
  /** Rider boxes overlapped at the crossing (proximity / occlusion). */
  overlapped?: boolean;
  /** Cameras that agree on the order relative to the neighbours. */
  orderAgreedByCameras?: number;
}

export interface Rules {
  frameGapMs: number;
  /** Camera read confidence below this does not count as a read. */
  minReadConfidence: number;
  bibHighFrames: number;
  bibMediumFrames: number;
  /** Share of independent evidence the leading number needs. */
  majority: number;
  crossingHighUncertaintyMs: number;
  crossingMediumUncertaintyMs: number;
  /** Two cameras agree on a crossing time within this many ms (added to their uncertainties). */
  crossingAgreeMs: number;
  /** Order is HIGH when the gap to each neighbour is at least this multiple of the combined uncertainty. */
  positionHighFactor: number;
  /** A number outside the start list is capped at LOW. */
  startListCap: boolean;
}
export const DEFAULT_RULES: Rules = {
  frameGapMs: 100, minReadConfidence: 0.6, bibHighFrames: 3, bibMediumFrames: 2, majority: 0.6,
  crossingHighUncertaintyMs: 100, crossingMediumUncertaintyMs: 300, crossingAgreeMs: 150, positionHighFactor: 2, startListCap: true,
};

export function validateRules(r: Rules): string[] {
  const bad: string[] = [];
  if (!(r.frameGapMs >= 0)) bad.push("frameGapMs must be 0 or more");
  if (!(r.minReadConfidence >= 0 && r.minReadConfidence <= 1)) bad.push("minReadConfidence must be between 0 and 1");
  if (!(r.bibHighFrames > r.bibMediumFrames && r.bibMediumFrames >= 1)) bad.push("bibHighFrames must exceed bibMediumFrames (at least 1)");
  if (!(r.majority > 0.5 && r.majority <= 1)) bad.push("majority must be above 0.5 and at most 1");
  if (!(r.crossingHighUncertaintyMs > 0 && r.crossingMediumUncertaintyMs > r.crossingHighUncertaintyMs)) bad.push("crossing uncertainty limits must increase: high < medium");
  if (!(r.crossingAgreeMs >= 0)) bad.push("crossingAgreeMs must be 0 or more");
  if (!(r.positionHighFactor >= 1)) bad.push("positionHighFactor must be at least 1");
  return bad;
}

const ORDER: Level[] = ["UNKNOWN", "LOW", "MEDIUM", "HIGH"];
const up = (l: Level): Level => ORDER[Math.min(3, ORDER.indexOf(l) + 1)]!;
const down = (l: Level): Level => (l === "UNKNOWN" ? l : ORDER[Math.max(1, ORDER.indexOf(l) - 1)]!);
const min = (a: Level, b: Level): Level => (ORDER.indexOf(a) <= ORDER.indexOf(b) ? a : b);
const result = (level: Level, reasons: Reason[], veryHigh = false): Result => ({ level, display: level === "HIGH" && veryHigh ? "VERY_HIGH" : level, reasons });
const R = (dimension: Dimension, code: string, text: string, effect: Reason["effect"]): Reason => ({ dimension, code, text, effect });

/** Distinct pictures: per camera, reads closer than frameGapMs (or with the same frameId) are one picture. */
function pictures(obs: BibObservation[], rules: Rules): BibObservation[][] {
  const groups: BibObservation[][] = [];
  const byCamera = new Map<string, BibObservation[]>();
  for (const o of obs) byCamera.set(o.cameraId ?? "?", [...(byCamera.get(o.cameraId ?? "?") ?? []), o]);
  for (const list of byCamera.values()) {
    const sorted = [...list].sort((a, b) => a.tMs - b.tMs);
    let current: BibObservation[] = [];
    for (const o of sorted) {
      const same = current.length > 0 && (o.frameId !== undefined && o.frameId === current[0]!.frameId || o.tMs - current[0]!.tMs < rules.frameGapMs);
      if (same) current.push(o); else { if (current.length) groups.push(current); current = [o]; }
    }
    if (current.length) groups.push(current);
  }
  return groups;
}

export function bibConfidence(obs: BibObservation[], rules: Rules = DEFAULT_RULES, startList?: ReadonlySet<string>): { result: Result; bib: string | null } {
  const judge = obs.filter((o) => o.source === "judge");
  const usable = obs.filter((o) => o.source === "camera" && (o.confidence ?? 0) >= rules.minReadConfidence);
  const reasons: Reason[] = [];
  // number -> evidence units (a picture counts once for each number read on it, best confidence)
  const units = new Map<string, { frames: number; cameras: Set<string>; models: Set<string>; conf: number }>();
  for (const g of pictures(usable, rules)) {
    for (const bib of new Set(g.map((o) => o.bib))) {
      const mine = g.filter((o) => o.bib === bib);
      const u = units.get(bib) ?? { frames: 0, cameras: new Set(), models: new Set(), conf: 0 };
      u.frames++; u.cameras.add(mine[0]!.cameraId ?? "?"); mine.forEach((o) => o.model && u.models.add(o.model)); u.conf += Math.max(...mine.map((o) => o.confidence ?? 0));
      units.set(bib, u);
    }
  }
  const total = [...units.values()].reduce((s, u) => s + u.frames, 0);
  const ranked = [...units].sort((a, b) => b[1].frames - a[1].frames);
  const judgeBibs = new Set(judge.map((o) => o.bib));
  if (judgeBibs.size > 1) return { bib: null, result: result("LOW", [R("bib", "judge-conflict", "Judges registered different numbers for this crossing", "sets")]) };
  const judged = [...judgeBibs][0] ?? null;
  const lead = ranked[0];
  const bib = judged ?? lead?.[0] ?? null;
  if (!bib) return { bib: null, result: result("UNKNOWN", [R("bib", "no-read", "No usable read of a number and no judge registration", "sets")]) };
  const mine = units.get(bib);
  let level: Level;
  let veryHigh = false;
  if (judged) {
    level = "HIGH";
    reasons.push(R("bib", "judge", "A judge registered this number", "sets"));
    if (mine) { veryHigh = true; reasons.push(R("bib", "judge+camera", `A camera also read it (${mine.frames} picture(s))`, "raises")); }
    else if (lead && lead[0] !== judged) { level = "LOW"; veryHigh = false; reasons.push(R("bib", "camera-disagrees", `Cameras read ${lead[0]} instead (${lead[1].frames} picture(s))`, "lowers")); }
  } else {
    const share = lead![1].frames / total;
    const frames = lead![1].frames;
    level = frames >= rules.bibHighFrames ? "HIGH" : frames >= rules.bibMediumFrames ? "MEDIUM" : "LOW";
    reasons.push(R("bib", "frames", `${frames} distinct picture(s) agree on ${bib}${lead![1].models.size > 1 ? `, ${lead![1].models.size} models` : ""} (repeat reads of one picture count once)`, "sets"));
    if (lead![1].cameras.size >= 2) { level = up(level); veryHigh = level === "HIGH"; reasons.push(R("bib", "cameras", `${lead![1].cameras.size} independent cameras agree`, "raises")); }
    if (share < rules.majority) { level = min(level, "LOW"); reasons.push(R("bib", "conflict", `Only ${Math.round(share * 100)}% of the pictures agree: other numbers were read`, "lowers")); }
    const avg = lead![1].conf / frames;
    if (avg < 0.8 && level === "HIGH") { level = "MEDIUM"; reasons.push(R("bib", "weak-reads", `Average read confidence ${avg.toFixed(2)} is low`, "lowers")); }
  }
  if (startList && rules.startListCap && !startList.has(bib)) { level = min(level, "LOW"); veryHigh = false; reasons.push(R("bib", "not-listed", "The number is not in the start list: never guessed or corrected", "lowers")); }
  return { bib, result: result(level, reasons, veryHigh) };
}

export function crossingConfidence(obs: CrossingObservation[], rules: Rules = DEFAULT_RULES): { result: Result; tMs: number | null } {
  if (!obs.length) return { tMs: null, result: result("UNKNOWN", [R("crossing", "none", "No crossing was observed by a camera or a judge", "sets")]) };
  const judge = obs.find((o) => o.source === "judge");
  const scored = obs.filter((o) => o.source === "camera").map((o) => {
    let level: Level = o.uncertaintyMs <= rules.crossingHighUncertaintyMs ? "HIGH" : o.uncertaintyMs <= rules.crossingMediumUncertaintyMs ? "MEDIUM" : "LOW";
    const why: Reason[] = [R("crossing", "uncertainty", `${o.cameraId ?? "camera"}: time uncertainty ±${Math.round(o.uncertaintyMs)} ms`, "sets")];
    if (o.estimated) { level = min(level, "LOW"); why.push(R("crossing", "estimated", `${o.cameraId ?? "camera"}: rider first seen at or past the line, time extrapolated`, "lowers")); }
    if (o.continuousTrack === false) { level = down(level); why.push(R("crossing", "track-break", `${o.cameraId ?? "camera"}: the track broke near the line`, "lowers")); }
    if (o.frontWheel) why.push(R("crossing", "front-wheel", `${o.cameraId ?? "camera"}: front wheel position used`, "raises"));
    return { o, level, why };
  });
  const reasons = scored.flatMap((s) => s.why);
  let best = scored.reduce<(typeof scored)[number] | null>((b, s) => (!b || ORDER.indexOf(s.level) > ORDER.indexOf(b.level) ? s : b), null);
  let level: Level = best?.level ?? "UNKNOWN";
  let tMs = best?.o.tMs ?? judge?.tMs ?? null;
  let veryHigh = false;
  // Independent cameras that agree on the time confirm each other; ones that disagree cast doubt on both.
  const cams = new Map<string, (typeof scored)[number]>();
  for (const s of scored) { const k = s.o.cameraId ?? "?"; if (!cams.has(k) || ORDER.indexOf(s.level) > ORDER.indexOf(cams.get(k)!.level)) cams.set(k, s); }
  if (cams.size >= 2) {
    const list = [...cams.values()];
    const spread = Math.max(...list.map((s) => s.o.tMs)) - Math.min(...list.map((s) => s.o.tMs));
    const allowed = rules.crossingAgreeMs + Math.max(...list.map((s) => s.o.uncertaintyMs));
    if (spread <= allowed) { level = up(level); veryHigh = level === "HIGH"; reasons.push(R("crossing", "cameras-agree", `${list.length} cameras agree on the time within ${Math.round(spread)} ms`, "raises")); }
    else { level = min(level, "LOW"); reasons.push(R("crossing", "cameras-disagree", `Cameras differ by ${Math.round(spread)} ms (allowed ${Math.round(allowed)} ms)`, "lowers")); }
  }
  if (judge) {
    reasons.push(R("crossing", "judge", "A judge registered this crossing", "sets"));
    if (!scored.length) level = "HIGH";
    else if (Math.abs(judge.tMs - (best?.o.tMs ?? judge.tMs)) <= rules.crossingAgreeMs + (best?.o.uncertaintyMs ?? 0)) { level = "HIGH"; veryHigh = true; reasons.push(R("crossing", "judge+camera", "Judge and camera agree on the time", "raises")); }
    else { level = ORDER.indexOf(level) > 2 ? level : "MEDIUM"; reasons.push(R("crossing", "judge-differs", "The judge's time differs from the camera's; both are kept", "lowers")); }
    tMs = judge.tMs; // the judge's registration is the official time; the camera's stays an observation
    best = best;
  }
  return { tMs, result: result(level, reasons, veryHigh) };
}

export function positionConfidence(crossing: Level, n: Neighbours | null, uncertaintyMs: number, rules: Rules = DEFAULT_RULES): Result {
  if (crossing === "UNKNOWN" || !n) return result("UNKNOWN", [R("position", "no-crossing", "No crossing, so no position", "sets")]);
  const reasons: Reason[] = [];
  const need = (gap: number | null) => (gap === null ? Infinity : gap / Math.max(1, uncertaintyMs + (n.neighbourUncertaintyMs ?? uncertaintyMs)));
  const worst = Math.min(need(n.gapBeforeMs), need(n.gapAfterMs));
  let level: Level;
  if (worst >= rules.positionHighFactor) { level = "HIGH"; reasons.push(R("position", "separated", n.gapBeforeMs === null && n.gapAfterMs === null ? "Alone near the line" : `Gap to the nearest crossing is ${worst.toFixed(1)}x the combined time uncertainty`, "sets")); }
  else if (worst >= 1) { level = "MEDIUM"; reasons.push(R("position", "close", `Gap to the nearest crossing is only ${worst.toFixed(1)}x the combined time uncertainty`, "sets")); }
  else { level = "LOW"; reasons.push(R("position", "tied", "The time intervals of this crossing and a neighbour overlap: the order cannot be told", "sets")); }
  if (n.overlapped) { level = down(level); reasons.push(R("position", "overlap", "Riders overlapped at the line (proximity or occlusion)", "lowers")); }
  if ((n.orderAgreedByCameras ?? 0) >= 2) { level = up(level); reasons.push(R("position", "cameras-order", `${n.orderAgreedByCameras} cameras agree on the order`, "raises")); }
  // The order cannot be surer than the crossing itself.
  if (ORDER.indexOf(level) > ORDER.indexOf(crossing)) { level = crossing; reasons.push(R("position", "capped", "Capped by the crossing confidence", "lowers")); }
  return result(level, reasons, level === "HIGH" && (n.orderAgreedByCameras ?? 0) >= 2);
}

export interface RiderEvidence { bib: BibObservation[]; crossing: CrossingObservation[]; neighbours: Neighbours | null; startList?: ReadonlySet<string> }

export function assess(e: RiderEvidence, rules: Rules = DEFAULT_RULES): Confidence & { bibValue: string | null; crossingMs: number | null } {
  const b = bibConfidence(e.bib, rules, e.startList);
  const c = crossingConfidence(e.crossing, rules);
  const unc = Math.min(...e.crossing.filter((o) => o.source === "camera").map((o) => o.uncertaintyMs), e.crossing.some((o) => o.source === "judge") && !e.crossing.some((o) => o.source === "camera") ? 500 : Infinity);
  return { bib: b.result, crossing: c.result, position: positionConfidence(c.result.level, e.neighbours, Number.isFinite(unc) ? unc : 500, rules), bibValue: b.bib, crossingMs: c.tMs };
}

export type RaceStage = "intermediate" | "final";
export interface Decision {
  /** Counts as a lap / finisher crossing. Only a confirmed crossing counts. */
  count: boolean;
  /** A judge should look at it. */
  review: boolean;
  reasons: string[];
}
/**
 * Policy. Intermediate laps: every confirmed crossing counts whatever its order. Final finish: the same, plus any doubt about the
 * order (or the number) is flagged for the judge. An unconfirmed crossing is never counted and never turns into a DNF: this
 * function has no such output.
 */
export function decide(c: Confidence, stage: RaceStage): Decision {
  const reasons: string[] = [];
  const confirmed = c.crossing.level === "HIGH" || c.crossing.level === "MEDIUM";
  if (!confirmed) reasons.push(c.crossing.level === "UNKNOWN" ? "no crossing observed" : "crossing not confirmed: not counted, judge to review");
  let review = !confirmed && c.crossing.level !== "UNKNOWN";
  if (c.bib.level === "LOW" || c.bib.level === "UNKNOWN") { review = true; reasons.push("number uncertain: judge to confirm"); }
  if (stage === "final" && (c.position.level === "LOW" || c.position.level === "UNKNOWN")) { review = true; reasons.push("finishing order uncertain: judge to review"); }
  if (stage === "final" && c.position.level === "MEDIUM") { review = true; reasons.push("finishing order close: judge to check"); }
  return { count: confirmed, review, reasons };
}

/** Post-race statistics: how many riders at each level, and (with the judges' final truth) how often each level was right. */
export interface Row { confidence: Confidence; bibRight?: boolean; crossingRight?: boolean; positionRight?: boolean }
export function calibrate(rows: Row[]): Record<Dimension, Record<Level, { n: number; right: number | null; of: number }>> {
  const out = {} as Record<Dimension, Record<Level, { n: number; right: number | null; of: number }>>;
  for (const d of ["bib", "crossing", "position"] as const) {
    out[d] = {} as Record<Level, { n: number; right: number | null; of: number }>;
    for (const l of ORDER) {
      const mine = rows.filter((r) => r.confidence[d].level === l);
      const key = `${d}Right` as "bibRight" | "crossingRight" | "positionRight";
      const known = mine.filter((r) => r[key] !== undefined);
      out[d][l] = { n: mine.length, right: known.length ? known.filter((r) => r[key]).length : null, of: known.length };
    }
  }
  return out;
}
