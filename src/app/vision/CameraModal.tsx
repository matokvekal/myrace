/**
 * The CAMERA modal of LIVE: ~80% of the screen, the live picture at once, no wizard. The camera page runs in a same-origin iframe
 * (plugins/vision, loaded only now); this component is the bridge: it tells the page which race and riders it serves, and turns every
 * validated crossing the page reports into a normal registration through `register` (the heat page's recordLap). Closing the modal
 * removes the page, which stops capture and recognition.
 */
import { useEffect, useMemo, useRef, useState, type ReactElement } from "react";
import { createPortal } from "react-dom";
import type { RiderProps } from "@/types/types";
import useRiderStore from "@/stores/ridersStore";
import useRaceStore from "@/stores/racesStore";
import useCategoryStore from "@/stores/categoryStore";
import { isFromCamera } from "../../../plugins/vision/embed/protocol";
import type { FromCamera, ToCamera } from "../../../plugins/vision/embed/protocol";
import { visionModeOf } from "./mode";
import { raceStateOf } from "./raceState";
import { createRegistrar, type Deps } from "./registerCrossing";
import styles from "./camera.module.css";

// Dev server: the plugin serves the page and files directly. Production: the page is a lazy build (dist/vision-camera) and the model
// files come from the API behind a signed ticket, which only a platform administrator can get (see server/src/vision/assets.ts).
// `av` is the asset release: the camera page caches the model files under it, so a new ticket (a new URL every time) does not mean a new download.
async function pageUrl(): Promise<string> {
  if (import.meta.env.DEV) return "/vision-camera.html?embed=1&assets=/vision-assets/&av=dev";
  const { api } = await import("../services/live/liveClient");
  const t = await api<{ base: string; version?: string }>("POST", "/vision/assets/ticket");
  return `${import.meta.env.BASE_URL}vision-camera/index.html?embed=1&assets=${encodeURIComponent(t.base)}${t.version ? `&av=${encodeURIComponent(t.version)}` : ""}`;
}
const currentRaceState = (raceUuid: string) => raceStateOf(useRaceStore.getState().races.find((r) => r.uuid === raceUuid), useCategoryStore.getState().categories.filter((c) => c.raceUuid === raceUuid));
const READY_TIMEOUT_MS = 20_000;

export interface Props {
  raceUuid: string;
  serverUuid: string;
  mode: string | null;
  isRacing: Deps["isRacing"];
  register: Deps["register"];
  onClose(): void;
}

const bibsOf = (raceUuid: string): string[] => [...new Set(useRiderStore.getState().riders.filter((r: RiderProps) => r.raceUuid === raceUuid).map((r: RiderProps) => String(r.bibNumber)))];

export default function CameraModal({ raceUuid, serverUuid, mode, isRacing, register, onClose }: Props): ReactElement {
  const frame = useRef<HTMLIFrameElement>(null);
  const [ready, setReady] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    pageUrl().then((u) => { if (alive) setSrc(u); }, () => { if (alive) setProblem("The VISION model files are not available on this server."); });
    return () => { alive = false; };
  }, []);
  // The latest closures, without restarting the bridge when the page re-renders.
  const live = useRef({ isRacing, register, mode });
  live.current = { isRacing, register, mode };
  const registrar = useMemo(
    () => createRegistrar({ raceUuid, riders: () => useRiderStore.getState().riders, isRacing: (r) => live.current.isRacing(r), mayRegister: () => { if (currentRaceState(raceUuid) !== "active") return false; const m = visionModeOf(raceUuid) ?? live.current.mode; return m === "HYBRID" || m === "CAMERA_ONLY"; }, register: (r, at) => live.current.register(r, at) }),
    [raceUuid],
  );

  useEffect(() => {
    const send = (m: ToCamera) => frame.current?.contentWindow?.postMessage(m, location.origin);
    const token = async () => (await import("../services/live/liveClient")).visionAccess();
    const names = async (): Promise<string[]> => {
      try {
        const { api } = await import("../services/live/liveClient");
        const mine = localStorage.getItem("vision.cameraId");
        return (await api<{ cameras: { cameraId: string; name: string }[] }>("GET", `/races/${serverUuid}/vision/cameras`)).cameras.filter((c) => c.cameraId !== mine).map((c) => c.name);
      } catch { return []; }
    };
    const onMessage = async (e: MessageEvent) => {
      if (e.origin !== location.origin || e.source !== frame.current?.contentWindow || !e.data || typeof e.data !== "object") return;
      if (!isFromCamera(e.data)) return;
      const m = e.data;
      if (m.type === "vision:ready") {
        setReady(true);
        send({ type: "vision:init", raceUuid: serverUuid, bibs: bibsOf(raceUuid), link: await token(), mode: visionModeOf(raceUuid) ?? live.current.mode, usedNames: await names() });
        send({ type: "vision:raceState", state: currentRaceState(raceUuid) });
      } else if (m.type === "vision:needToken") {
        const t = await token();
        if (t) send({ type: "vision:token", token: t.token });
      } else if (m.type === "vision:crossing") {
        const c = m.crossing;
        let outcome;
        try { outcome = registrar(c); } catch { outcome = "refused" as const; } // a camera problem never reaches the race
        send({ type: "vision:result", id: c.id, outcome, bib: c.bib });
      } else if (m.type === "vision:close") onClose();
    };
    const listener = (e: MessageEvent) => void onMessage(e);
    window.addEventListener("message", listener);
    // The rider list follows the race (a late entry, a new wave): sent when its set of numbers changes.
    let last = bibsOf(raceUuid).join(",");
    const unsub = useRiderStore.subscribe(() => { const now = bibsOf(raceUuid); const key = now.join(","); if (key !== last) { last = key; send({ type: "vision:riders", bibs: now }); } });
    const modeTimer = setInterval(() => send({ type: "vision:mode", mode: visionModeOf(raceUuid) }), 15_000);
    // The camera follows the race by itself: a wave starts, the race finishes. Sent whenever it changes.
    let lastState = currentRaceState(raceUuid);
    const onRace = () => { const now = currentRaceState(raceUuid); if (now !== lastState) { lastState = now; send({ type: "vision:raceState", state: now }); } };
    const unsubRace = useRaceStore.subscribe(onRace), unsubCat = useCategoryStore.subscribe(onRace);
    return () => { window.removeEventListener("message", listener); unsub(); unsubRace(); unsubCat(); clearInterval(modeTimer); };
  }, [raceUuid, serverUuid, registrar, onClose]);

  useEffect(() => {
    if (ready) return;
    const t = setTimeout(() => setProblem("The camera module did not start. It may not be installed on this server."), READY_TIMEOUT_MS);
    return () => clearTimeout(t);
  }, [ready]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [onClose]);

  return createPortal(
    <div className={styles.backdrop} data-testid="camera-modal-backdrop" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className={styles.modal} role="dialog" aria-modal="true" aria-label="Camera" data-testid="camera-modal">
        {problem && !ready ? (
          <p className={styles.note} role="alert">{problem} <button type="button" onClick={onClose}>Close</button></p>
        ) : (
          src === null ? <p className={styles.note}>Starting…</p> : <iframe ref={frame} className={styles.frame} title="Camera" src={src} allow="camera; autoplay; screen-wake-lock" data-testid="camera-frame" />
        )}
      </div>
    </div>,
    document.body,
  );
}
