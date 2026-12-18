import { useCallback, useEffect, useMemo, useState, type ReactElement } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { api } from "../services/live/liveClient";
import { groupCrossings, type CameraInfo, type CrossingGroup, type WireObservation } from "./crossings";
import { EvidenceViewer } from "./EvidenceViewer";
import { HarveyBall, LABEL, type Display } from "./HarveyBall";
import { serverRaceOf } from "./useVisionAccess";
import { VisionReport, type Lap } from "./VisionReport";
import { VISION_MODES, type VisionMode } from "../../shared/vision/modes";

interface Status { enabled: boolean; maxCameras?: number; mode?: string }
const MODE_TEXT: Record<VisionMode, string> = {
  HYBRID: "Hybrid: judges and cameras both register; the first valid registration of a passage wins, repeats are ignored.",
  COMMISSAIRE_ONLY: "Commissaire only: judges register; cameras only observe for comparison and change nothing official.",
  CAMERA_ONLY: "Camera only: cameras register; judges monitor and correct in Results (their own taps are refused).",
};
const dot = { green: "●", amber: "◐", red: "○" } as const;

/**
 * Judge-only VISION screen (private beta: platform administrators). Shows what the cameras saw, with a confidence ball beside
 * the number and beside the race position (no extra columns). Never shown on public results, spectator pages or the TV Board.
 */
export default function VisionPage(): ReactElement {
  const { id: localId = "" } = useParams();
  const raceUuid = serverRaceOf(localId) ?? localId; // the server's id for this local race
  const navigate = useNavigate();
  const [status, setStatus] = useState<Status | null>(null);
  const [cameras, setCameras] = useState<CameraInfo[]>([]);
  const [obs, setObs] = useState<WireObservation[]>([]);
  const [open, setOpen] = useState<string | null>(null);
  const [laps, setLaps] = useState<Lap[]>([]);
  const [modeError, setModeError] = useState<string | null>(null);
  const [viewing, setViewing] = useState<{ id: string; label: string; at: number } | null>(null);

  const load = useCallback(async () => {
    try {
      const s = await api<Status>("GET", `/races/${raceUuid}/vision`);
      setStatus(s);
      if (!s.enabled) return;
      setCameras((await api<{ cameras: CameraInfo[] }>("GET", `/races/${raceUuid}/vision/cameras`)).cameras);
      setObs((await api<{ observations: WireObservation[] }>("GET", `/races/${raceUuid}/vision/observations?limit=2000`)).observations ?? []);
      setLaps(((await api<{ laps?: Lap[] }>("GET", `/races/${raceUuid}/vision/reference`)).laps) ?? []);
    } catch (e) {
      // Not for this user / race: say so. A dropped connection or a server hiccup keeps what is on screen.
      if ((e as { status?: number }).status === 404) setStatus({ enabled: false });
      else setStatus((s) => s ?? { enabled: false });
    }
  }, [raceUuid]);
  useEffect(() => { void load(); const t = setInterval(() => void load(), 10_000); return () => clearInterval(t); }, [load]);

  const setMode = async (mode: VisionMode) => {
    setModeError(null);
    try { await api("PUT", `/races/${raceUuid}/vision/mode`, { mode }); setStatus((s) => (s ? { ...s, mode } : s)); }
    catch (e) { setModeError((e as Error).message); }
  };
  const crossings = useMemo(() => groupCrossings(obs), [obs]);
  if (status === null) return <p role="status">Loading…</p>;
  if (!status.enabled) return <main style={{ padding: 16 }}><p>VISION is not available for this race.</p><button onClick={() => navigate(`/race/${localId}`)}>Back to race</button></main>;

  const name = (id: string) => cameras.find((c) => c.cameraId === id);
  return (
    <main style={{ padding: 16, maxWidth: 1100, margin: "0 auto", background: "var(--surface, #fff)", color: "var(--ink, #111)", minHeight: "100dvh", boxSizing: "border-box", width: "100%", overflowWrap: "anywhere" }} data-testid="vision-page">
      <h1>VISION <small>private beta</small></h1>
      <fieldset style={{ maxWidth: 720, minWidth: 0, boxSizing: "border-box" }}><legend>Race operation mode</legend>
        {VISION_MODES.map((m) => (
          <label key={m} style={{ display: "block", margin: "4px 0" }}>
            <input type="radio" name="vision-mode" checked={status.mode === m} onChange={() => void setMode(m)} /> <strong>{m.replace("_", " ")}</strong>{m === "HYBRID" ? " (default)" : ""}<br /><small>{MODE_TEXT[m]}</small>
          </label>))}
        <small>Changing the mode never changes laps that are already accepted. The server enforces it.</small>
        {modeError && <p role="alert">{modeError}</p>}
      </fieldset>
      <section aria-label="Cameras">
        <p style={{ margin: "4px 0" }}>Licence: {status.maxCameras} camera(s) at the same time. Statistics: {crossings.length} crossing(s) seen, {obs.length} observation(s).</p>
        {cameras.map((c) => <span key={c.cameraId} style={{ marginRight: 12 }} title={`${c.role} camera, ${c.status}`}>{dot[c.status]} {c.name} ({c.role}{(c as { position?: string }).position ? `, ${(c as { position?: string }).position}` : ""}) {c.status === "green" ? "operational" : c.status === "amber" ? "waiting" : "unavailable"}</span>)}
        {!cameras.length && <em>No camera has reported yet.</em>}
      </section>
      <ol style={{ listStyle: "none", padding: 0 }}>
        {crossings.map((g, i) => <Row key={g.key} g={g} index={i + 1} open={open === g.key} toggle={() => setOpen(open === g.key ? null : g.key)} name={name} onPhoto={(o, label) => setViewing({ id: o.id, label, at: o.capturedAt })} />)}
      </ol>
      <VisionReport obs={obs} cameras={cameras} laps={laps} groups={crossings} />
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
