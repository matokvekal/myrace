import { useEffect, useRef, useState, type ReactElement } from "react";
import { api } from "../services/live/liveClient";

type State = "idle" | "pending" | "ready" | "unavailable";
interface Props { raceUuid: string; observationId: string; label: string; capturedAt: number; onClose(): void }

/**
 * Judge-only photo of one crossing, asked from the camera that holds it. Nothing is preloaded: the request starts when the
 * viewer opens. The picture is kept in memory in this window only (revoked on close); the server never stores it.
 */
export function EvidenceViewer({ raceUuid, observationId, label, capturedAt, onClose }: Props): ReactElement {
  const [state, setState] = useState<State>("pending");
  const [src, setSrc] = useState<string | null>(null);
  const [zoom, setZoom] = useState(1);
  const url = useRef<string | null>(null);

  useEffect(() => {
    let live = true;
    const base = `/races/${raceUuid}/vision/evidence/requests`;
    (async () => {
      try {
        const started = await api<{ id?: string; state: State; message?: string }>("POST", base, { observationId });
        if (!live) return;
        if (started.state === "unavailable" || !started.id) return setState("unavailable");
        for (let i = 0; i < 40 && live; i++) { // the camera answers on its next heartbeat (about 10 s)
          const r = await api<{ state: State; image?: string; contentType?: string }>("GET", `${base}/${started.id}`);
          if (!live) return;
          if (r.state === "ready" && r.image) {
            const bytes = Uint8Array.from(atob(r.image), (c) => c.charCodeAt(0));
            url.current = URL.createObjectURL(new Blob([bytes], { type: r.contentType ?? "image/jpeg" }));
            setSrc(url.current);
            return setState("ready");
          }
          if (r.state === "unavailable") return setState("unavailable");
          await new Promise((res) => setTimeout(res, 2500));
        }
        if (live) setState("unavailable");
      } catch { if (live) setState("unavailable"); }
    })();
    return () => { live = false; if (url.current) URL.revokeObjectURL(url.current); };
  }, [raceUuid, observationId]);

  const when = new Date(capturedAt).toLocaleTimeString([], { hour12: false });
  return (
    <div role="dialog" aria-label="Evidence viewer" data-testid="evidence-viewer" style={{ border: "1px solid currentColor", borderRadius: 8, padding: 10, marginTop: 8 }}>
      <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
        <strong>{label} · {when}</strong>
        <button onClick={onClose} aria-label="Close evidence">×</button>
      </div>
      {state === "pending" && <p role="status">Asking the camera for the photo… (up to a minute)</p>}
      {state === "unavailable" && <p role="status" data-testid="evidence-unavailable">Evidence currently unavailable</p>}
      {state === "ready" && src && (
        <>
          <div style={{ overflow: "auto", maxHeight: 360 }}>
            <img src={src} alt={`Crossing photo, ${when}`} style={{ width: `${zoom * 100}%`, maxWidth: "none", display: "block" }} />
          </div>
          <label>Zoom <input type="range" min={1} max={4} step={0.25} value={zoom} onChange={(e) => setZoom(Number(e.target.value))} /></label>{" "}
          <a href={src} download={`crossing-${new Date(capturedAt).toISOString().replace(/[:.]/g, "-")}.jpg`}>Download image</a>
        </>
      )}
    </div>
  );
}
