/**
 * The seam between the harness pipeline and the COMMISSAIRE app when the page runs inside the CAMERA modal (?embed=1).
 * The pipeline only calls these optional hooks; nothing here knows about races, riders or laps. The host decides what a crossing means.
 */
export const EMBED = new URLSearchParams(location.search).has("embed");
/** The models and detector files: next to the page for the lab, under /vision-assets/ for the app (never inside the app's public/). */
// The page is same-origin with the app, so a link must never point it at another place: only the API's ticket path (or the dev server's).
const requested = new URLSearchParams(location.search).get("assets");
const allowed = (p: string) => /^\/api\/v1\/vision\/assets\/[A-Za-z0-9_.-]+\/$/.test(p) || (import.meta.env.DEV && p === "/vision-assets/");
export const ASSETS_BASE = requested !== null && allowed(requested) ? requested : import.meta.env.BASE_URL;

export interface CrossingMessage {
  id: string; trackId: number; bib: string;
  /** Wall clock (epoch ms) when the front wheel reached the line. Never changed by a late number. */
  atMs: number; uncertaintyMs: number; estimated: boolean; confidence: number | null;
  camera: { id: string; name: string; role: "front" | "rear"; position: string };
  model: string;
}
export interface HeartbeatInfo { ok: boolean; status: number; limit: boolean; mode: string | null; cameras: { cameraId: string; name: string; role: string; status: string }[]; designated: boolean | null; queue: number }

export const embedHooks: {
  registered?: (c: CrossingMessage) => void;
  status?: (text: string) => void;
  error?: (message: string) => void;
  heartbeat?: (h: HeartbeatInfo) => void;
} = {};
