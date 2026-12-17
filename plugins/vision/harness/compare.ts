/** Recorded passages against an expected manifest. Matching is by number AND time, never by totals. */
export interface Manifest {
  clip?: string;
  passages: { bib: string; fromSec: number; toSec: number }[];
}

export interface Comparison {
  matched: { bib: string; atSec: number }[];
  missed: Manifest["passages"];
  unexpected: { bib: string; atSec: number }[];
  /** Unexpected passages of a number that had already been matched: a rider counted again. */
  duplicates: number;
  /** matched / EVERY passage reported, duplicates included; null when nothing was reported. */
  precision: number | null;
  /** matched / expected; null for an empty manifest. */
  recall: number | null;
}

/**
 * One expected passage can be matched by one report only, and the other way round. Passages are taken in the
 * order their time window closes, each with the earliest report that fits: that matches as many as possible.
 * `slackSec = Infinity` matches by number only: a live camera shares no clock with the video it films.
 */
export function compareToManifest(manifest: Manifest, seen: { bib: string; atSec: number }[], slackSec = 1): Comparison {
  const open = [...seen].sort((a, b) => a.atSec - b.atSec);
  const matched: Comparison["matched"] = [];
  const missed: Manifest["passages"] = [];
  for (const expected of [...manifest.passages].sort((a, b) => a.toSec - b.toSec)) {
    const i = open.findIndex((s) => s.bib === expected.bib && s.atSec >= expected.fromSec - slackSec && s.atSec <= expected.toSec + slackSec);
    if (i < 0) missed.push(expected);
    else matched.push(...open.splice(i, 1));
  }
  return {
    matched,
    missed,
    unexpected: open,
    duplicates: open.filter((u) => matched.some((m) => m.bib === u.bib)).length,
    precision: seen.length ? matched.length / seen.length : null,
    recall: manifest.passages.length ? matched.length / manifest.passages.length : null,
  };
}

/** A manifest file as typed by a person: say what is wrong instead of failing later. */
export function readManifest(text: string): Manifest {
  const data = JSON.parse(text) as Manifest;
  const ok = Array.isArray(data?.passages) && data.passages.every((p) => typeof p.bib === "string" && Number.isFinite(p.fromSec) && Number.isFinite(p.toSec) && p.toSec >= p.fromSec);
  if (!ok) throw new Error('expected { "passages": [ { "bib": "21", "fromSec": 0, "toSec": 5 } ] }');
  return data;
}
