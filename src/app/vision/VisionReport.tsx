/**
 * Comparison report of the field trial: cameras against the judges, front against rear, model against model, combined coverage,
 * confidence statistics. Computed in the browser from what the server stores (observations and accepted laps), exported as CSV.
 * Judges are NOT assumed to be right: without an independent ground truth (video review, RFID) every figure is "agreement with the
 * judges' registrations", and says so.
 */
import { useMemo, useState, type ReactElement } from "react";
import { compare, toCsv, type Figures, type Obs, type Reference } from "../../../plugins/vision/reports-lib/compare";
import type { CameraInfo, CrossingGroup, WireObservation } from "./crossings";

export interface Lap { bib: string; tMs: number; source: "judge" | "camera" }
const pct = (n: number, d: number) => (d ? `${Math.round((100 * n) / d)}%` : "–");
const ms = (v: number | null) => (v === null ? "–" : `${Math.round(v)} ms`);

export function buildReport(obs: WireObservation[], cameras: CameraInfo[], laps: Lap[], groups: CrossingGroup[], reference: "judge" | "all") {
  const role = (id: string): "front" | "rear" => (cameras.find((c) => c.cameraId === id)?.role === "rear" ? "rear" : "front");
  const level = new Map<string, CrossingGroup["confidence"]>();
  for (const g of groups) for (const o of g.observations) level.set(o.id, g.confidence);
  const o: Obs[] = obs.map((x) => ({ id: x.id, cameraId: x.cameraId, role: role(x.cameraId), tMs: x.capturedAt, uncertaintyMs: x.uncertaintyMs, reads: x.reads.filter((r) => r.bib).map((r) => ({ model: r.model, bib: r.bib, confidence: r.confidence })), confidence: level.get(x.id) ?? null }));
  const ref: Reference[] = laps.filter((l) => reference === "all" || l.source === "judge").map((l) => ({ bib: l.bib, tMs: l.tMs }));
  const models = [...new Set(o.flatMap((x) => x.reads.map((r) => r.model)))].sort();
  return compare(reference === "judge" ? "judges' registrations (not verified ground truth)" : "all official laps (not verified ground truth)", ref, o, models);
}

function Table({ title, rows }: { title: string; rows: Figures[] }): ReactElement | null {
  if (!rows.length) return null;
  return (
    <table style={{ borderCollapse: "collapse", margin: "8px 0", width: "100%" }}>
      <caption style={{ textAlign: "start", fontWeight: 700 }}>{title}</caption>
      <thead><tr>{["Source", "Reference", "Detected", "Missed", "Extra", "Duplicates", "BIB right", "BIB wrong", "Not read", "Time error (median / p95)", "Order agreement"].map((h) => <th key={h} scope="col" style={{ textAlign: "start", padding: "2px 6px", fontSize: 12 }}>{h}</th>)}</tr></thead>
      <tbody>{rows.map((f) => (
        <tr key={f.label} style={{ borderTop: "1px solid rgba(128,128,128,.4)" }}>
          <th scope="row" style={{ textAlign: "start", padding: "2px 6px" }}>{f.label}</th>
          <td>{f.reference}</td><td>{f.detected} ({pct(f.detected, f.reference)})</td><td>{f.missed}</td><td>{f.extra}</td><td>{f.duplicates}</td>
          <td>{f.bibRight} ({pct(f.bibRight, f.detected)})</td><td>{f.bibWrong}</td><td>{f.bibNone}</td><td>{ms(f.timeMedianMs)} / {ms(f.timeP95Ms)}</td><td>{f.orderAgreement === null ? "–" : pct(f.orderAgreement, 1)}</td>
        </tr>))}</tbody>
    </table>
  );
}

export function VisionReport({ obs, cameras, laps, groups }: { obs: WireObservation[]; cameras: CameraInfo[]; laps: Lap[]; groups: CrossingGroup[] }): ReactElement {
  const [reference, setReference] = useState<"judge" | "all">("judge");
  const report = useMemo(() => buildReport(obs, cameras, laps, groups, reference), [obs, cameras, laps, groups, reference]);
  const judge = laps.filter((l) => l.source === "judge").length, camera = laps.filter((l) => l.source === "camera").length;
  const download = () => {
    const blob = new Blob([toCsv(report)], { type: "text/csv;charset=utf-8" });
    const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(blob), download: `vision-comparison-${new Date().toISOString().replace(/[:.]/g, "-")}.csv` });
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
  };
  const c = report.confidence;
  return (
    <section aria-label="Comparison report" data-testid="vision-report">
      <h2>Experimental comparison</h2>
      <p style={{ maxWidth: 720, overflowWrap: "anywhere" }}>Compared with <strong>{reference === "judge" ? "the judges' registrations" : "all accepted laps"}</strong>. This is agreement, not proof: judges can be wrong too, and there is no independent ground truth (video review or RFID) in this race. Laps registered: {judge} by judges (tap, voice, keypad), {camera} by cameras.</p>
      <label>Reference <select value={reference} onChange={(e) => setReference(e.target.value as "judge" | "all")}><option value="judge">Judges' registrations</option><option value="all">All accepted laps (judges and cameras)</option></select></label>{" "}
      <button type="button" onClick={download} data-testid="vision-csv">Export CSV</button>
      <div style={{ overflowX: "auto" }}>
        <Table title="Combined camera coverage" rows={[report.rows.combined]} />
        <Table title="Individual cameras" rows={report.rows.cameras} />
        <Table title="Front versus rear" rows={report.rows.roles.filter((r) => r.reference)} />
        <Table title="Recognition models" rows={report.rows.models} />
      </div>
      {report.modelPair && <p>Models {report.modelPair.a} and {report.modelPair.b} on the same observations: both right {report.modelPair.bothRight}, only {report.modelPair.a} {report.modelPair.onlyA}, only {report.modelPair.b} {report.modelPair.onlyB}, neither {report.modelPair.neither}; same number when both read: {report.modelPair.agreeWhenBothRead === null ? "–" : pct(report.modelPair.agreeWhenBothRead, 1)}.</p>}
      {c && <details><summary>Confidence statistics (thresholds are experimental, not yet validated on real races)</summary><pre style={{ whiteSpace: "pre-wrap" }}>{JSON.stringify(c, null, 1)}</pre></details>}
      <p><small>Recognition latency and camera uptime are reported by each camera in VISION Control (camera health); offline synchronisation is counted by the pending number on the camera screen.</small></p>
    </section>
  );
}
