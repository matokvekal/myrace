import { useCallback, useEffect, useMemo, useState, type ReactElement } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { api } from "../services/live/liveClient";
import { groupCrossings, type CameraInfo, type CrossingGroup, type WireObservation } from "./crossings";
import { EvidenceViewer } from "./EvidenceViewer";
import { HarveyBall, LABEL, type Display } from "./HarveyBall";

interface Status { enabled: boolean; maxCameras?: number; mode?: string }
const dot = { green: "●", amber: "◐", red: "○" } as const;

/**
 * Judge-only VISION screen (private beta: platform administrators). Shows what the cameras saw, with a confidence ball beside
 * the number and beside the race position (no extra columns). Never shown on public results, spectator pages or the TV Board.
 */
export default function VisionPage(): ReactElement {
  const { id: raceUuid = "" } = useParams();
  const navigate = useNavigate();
  const [status, setStatus] = useState<Status | null>(null);
  const [cameras, setCameras] = useState<CameraInfo[]>([]);
  const [obs, setObs] = useState<WireObservation[]>([]);
  const [open, setOpen] = useState<string | null>(null);
  const [viewing, setViewing] = useState<{ id: string; label: string; at: number } | null>(null);

  const load = useCallback(async () => {
    try {
      const s = await api<Status>("GET", `/races/${raceUuid}/vision`);
      setStatus(s);
      if (!s.enabled) return;
      setCameras((await api<{ cameras: CameraInfo[] }>("GET", `/races/${raceUuid}/vision/cameras`)).cameras);
      setObs((await api<{ observations: WireObservation[] }>("GET", `/races/${raceUuid}/vision/observations`)).observations);
    } catch { setStatus({ enabled: false }); }
  }, [raceUuid]);
  useEffect(() => { void load(); const t = setInterval(() => void load(), 10_000); return () => clearInterval(t); }, [load]);

  const crossings = useMemo(() => groupCrossings(obs), [obs]);
  if (status === null) return <p role="status">Loading…</p>;
  if (!status.enabled) return <main><p>VISION is not available for this race.</p><button onClick={() => navigate(`/race/${raceUuid}`)}>Back to race</button></main>;

  const name = (id: string) => cameras.find((c) => c.cameraId === id);
  return (
    <main style={{ padding: 12 }} data-testid="vision-page">
      <h1>VISION <small>beta · {status.mode?.replace("_", " ")} · shadow: cameras never change official results</small></h1>
      <section aria-label="Cameras">
        {cameras.map((c) => <span key={c.cameraId} style={{ marginRight: 12 }} title={`${c.role} camera, ${c.status}`}>{dot[c.status]} {c.name} ({c.role})</span>)}
        {!cameras.length && <em>No camera has reported yet.</em>}
      </section>
      <ol style={{ listStyle: "none", padding: 0 }}>
        {crossings.map((g, i) => <Row key={g.key} g={g} index={i + 1} open={open === g.key} toggle={() => setOpen(open === g.key ? null : g.key)} name={name} onPhoto={(o, label) => setViewing({ id: o.id, label, at: o.capturedAt })} />)}
      </ol>
      {viewing && <EvidenceViewer raceUuid={raceUuid} observationId={viewing.id} label={viewing.label} capturedAt={viewing.at} onClose={() => setViewing(null)} />}
    </main>
  );
}

function Row({ g, index, open, toggle, name, onPhoto }: { g: CrossingGroup; index: number; open: boolean; toggle(): void; name(id: string): CameraInfo | undefined; onPhoto(o: WireObservation, label: string): void }): ReactElement {
  const c = g.confidence;
  const t = new Date(g.tMs).toLocaleTimeString([], { hour12: false });
  return (
    <li style={{ padding: "6px 0", borderBottom: "1px solid rgba(128,128,128,.4)" }}>
      <button onClick={toggle} aria-expanded={open} aria-label={`Confidence details for crossing ${index}`} style={{ all: "unset", cursor: "pointer", display: "flex", gap: 10, alignItems: "center" }}>
        <span>{index}</span>
        <strong>{g.bib ?? "no BIB"}</strong>
        <HarveyBall level={c.bib.display} what="BIB" />
        <span>{t}</span>
        <span aria-hidden>position</span>
        <HarveyBall level={c.position.display} what="Position" />
      </button>
      {open && (
        <div data-testid="confidence-details" style={{ marginLeft: 22 }}>
          {(["bib", "crossing", "position"] as const).map((d) => (
            <div key={d}><HarveyBall level={c[d].display as Display} what={d} /> <strong>{d.toUpperCase()}</strong>: {LABEL[c[d].display as Display]}
              <ul>{c[d].reasons.map((r, i) => <li key={i}>{r.text}</li>)}</ul></div>
          ))}
          <div>Cameras: {g.observations.map((o) => `${name(o.cameraId)?.name ?? "camera"} (${name(o.cameraId)?.role ?? "?"})`).join(", ")}. Judge confirmations: none recorded.</div>
          {g.observations.map((o) => (
            o.hasEvidence ? <button key={o.id} onClick={() => onPhoto(o, `${name(o.cameraId)?.name ?? "camera"} crossing photo`)}>Show photo · {name(o.cameraId)?.name ?? "camera"}</button> : <span key={o.id}> No photo from {name(o.cameraId)?.name ?? "camera"}. </span>
          ))}
        </div>
      )}
    </li>
  );
}
