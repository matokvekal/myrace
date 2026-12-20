/**
 * Test harness: image, recorded video and live camera go through the SAME pipeline: zone crop -> frame
 * strategy -> OCR worker -> tracker. It records nothing in any race.
 */
import { createStrategy as createBaseline } from "../baseline/strategies";
import { keepAwake, openRearCamera, type CameraHandle } from "../camera/cameraSource";
import { zoneConfig, zoneRect } from "../camera/zone";
import { LiveScene } from "../crossing/live";
import { clearCrossings, exportCrossings, getCrossingPhoto, limits as evidenceLimits, saveCrossing, updateCrossing, usage as evidenceUsage } from "../evidence/crossingEvidence";
import { clearEvidence, countEvidence, saveEvidence } from "../evidence/evidenceStore";
import { createStrategy, STRATEGIES, TUNING, type Strategy, type StrategyId } from "../pipeline/strategies";
import type { Job, Thumb } from "../pipeline/types";
import { isBibText, type FrameResult, type OcrRead } from "../recognition/engine";
import { MODEL_SETS, type ModelSetId } from "../recognition/models";
import { filesFor, prefetch, type LoadStats } from "../recognition/assetCache";
import { DEFAULT_TRACKER, type TrackerEvent, type TrackerOptions } from "../tracking/passageTracker";
import { startObjects, type ObjectClient } from "../workers/objects";
import { startRecognizer, type Recognizer } from "../workers/recognizer";
import { ObservationQueue, answerEvidence, sendHeartbeat, type FetchLike, type Link, type WireObservation } from "../sync/visionClient";
import { beep } from "./beep";
import { createOverlay, renderRows } from "./overlay";
import { compareToManifest, readManifest, type Comparison, type Manifest } from "./compare";
import { EMBED, ASSETS_BASE, ASSETS_VERSION, embedHooks, gate } from "./embedHooks";

const overlay = createOverlay(
  { world: document.getElementById("world")!, canvas: document.getElementById("overlay") as HTMLCanvasElement, handleA: document.getElementById("hA")!, handleB: document.getElementById("hB")!, hud: document.getElementById("hud")! },
  (line) => { const s = session ?? last; s?.scene.setLine(line); s?.lane2?.scene.setLine(line); },
);

const $ = <T extends HTMLElement = HTMLInputElement>(id: string) => document.getElementById(id) as unknown as T;
const stage = $<HTMLDivElement>("stage");

/** This phone as a camera: a stable unique id, an automatic name, an editable name, role and position. */
const camera0 = (() => {
  let id = localStorage.getItem("vision.cameraId");
  if (!id) localStorage.setItem("vision.cameraId", (id = crypto.randomUUID()));
  return {
    id,
    get name(): string { return localStorage.getItem("vision.cameraName") || `Camera ${id!.slice(0, 4).toUpperCase()}`; },
    get role(): "front" | "rear" { return localStorage.getItem("vision.cameraRole") === "rear" ? "rear" : "front"; },
    get position(): string { return localStorage.getItem("vision.cameraPosition") ?? ""; },
  };
})();
for (const [id, set] of Object.entries(MODEL_SETS)) {
  $<HTMLSelectElement>("models").add(new Option(set.label, id));
  $<HTMLSelectElement>("modelB").add(new Option(set.label, id));
}
// Field-trial pair: Model A = PP-OCRv5 mobile (default), Model B = PP-OCRv6 tiny (choose it to compare). Both stay freely selectable.
$<HTMLSelectElement>("models").value = "v5-mobile-en";
type RunId = StrategyId | "baseline";
$<HTMLSelectElement>("strategy").add(new Option("Baseline A (frozen, before the fixes)", "baseline"));
for (const [id, label] of Object.entries(STRATEGIES)) $<HTMLSelectElement>("strategy").add(new Option(label, id));
$<HTMLSelectElement>("strategy").value = "latest";

/** Capture rate of the buffering strategies: what the offline benchmark uses, and it bounds memory. */
const CAPTURE_FPS = 12;

interface Logged {
  event: TrackerEvent;
  atSec: number;
  /** First read captured -> decision, ms. Null when the end of the run forced the decision. */
  delayMs: number | null;
  listed: boolean | null;
}

interface Lane { modelId: ModelSetId; recognizer: Recognizer; strategy: Strategy; scene: LiveScene; pumping: Promise<void> | null; working: number | null; failures: number }

interface LoadTiming {
  /** Fetching files that were not on this device yet (0 when everything was cached). */
  downloadMs: number;
  downloadedBytes: number;
  downloadedFiles: number;
  cachedFiles: number;
  /** Starting the models inside their workers (reading the cache, creating the ONNX sessions), per model. */
  recognizerInitMs: number;
  detectorInitMs: number;
  /** From the start of loading until recognition was ready. */
  totalMs: number;
}
interface Session {
  /** Aborted: nothing may touch the page any more. */
  stopped: boolean;
  /** No more capture; queued frames are still being read. */
  finishing: boolean;
  config: ReturnType<typeof readConfig>;
  backend: string;
  recognizer: Recognizer | null;
  /** Model B on the SAME captured frames (comparison lane). Never ahead of capture and never in front of model A. */
  lane2: Lane | null;
  /** Rider/bicycle detector (own worker), null when switched off. */
  objects: ObjectClient | null;
  sessionId: string;
  camera: { id: string; name: string; role: "front" | "rear"; position: string };
  /** Small recent pictures of the whole view, for crossing evidence. Encoded off the main thread, never queued. */
  ring: { tMs: number; blob: Blob }[];
  ringBusy: boolean;
  ringLastMs: number;
  evidence: Map<number, string>;
  /** What the overlay shows: real detections, tracks, plate reads, crossings. */
  scene: LiveScene;
  /** The scanned zone of each queued picture, in picture coordinates, to place reads on the picture. */
  zones: Map<number, { x: number; y: number; w: number; h: number }>;
  det: { done: number[]; infer: number[]; latency: number[]; skipped: number; lastMs: number; errors: number };
  ocrDone: number[];
  ocrLatency: number[];
  strategy: Strategy;
  /** Pixels of the frames the strategy still wants. */
  frames: Map<number, ImageBitmap>;
  working: number | null;
  seq: number;
  capturing: boolean;
  pumping: Promise<void> | null;
  failures: number;
  /** Recent frames that held a number, by capture time: the source of evidence pictures. */
  pictures: Map<number, Blob>;
  events: Logged[];
  samples: { atSec: number; kind: Job["kind"]; reads: OcrRead[]; detMs: number; recMs: number }[];
  samplesDropped: number;
  live: boolean;
  /** Set only when every queued frame was read and every plate decided. */
  completed: boolean;
  source: { kind: string; name: string | null; width: number; height: number };
  errors: string[];
  /** Recognition is loaded and frames may be processed. The preview never waits for this. */
  ready: boolean;
  /** How long loading took: the download (separately) and the initialization of each model. */
  loadTiming: LoadTiming | null;
  /** Wall-clock time of each capture, so that queueing is counted even after a video has stopped. */
  captured: Map<number, number>;
  startedAt: number;
  endedAt: number | null;
  atSec(ms: number): number;
  /** Stops the source (camera, video). */
  release: (() => void)[];
  stop(): void;
}

/** The start list the running tracker reads; the host may update it in place (a rider added, a new wave). */
let liveStartList: Set<string> | null = null;
let session: Session | null = null;
/** Kept after Stop so it can still be exported. */
let last: Session | null = null;
let manifest: Manifest | null = null;
let digitalZoom = 1;
let camera: CameraHandle | null = null;

// Calibration is kept per camera: its finish line and its detection zone.
overlay.useCamera(camera0.id, camera0.role);
const ZONE_KEY = `vision.zone.v1.${camera0.id}`;
const saveZone = (z: unknown) => localStorage.setItem(ZONE_KEY, JSON.stringify(z));
try { zoneConfig.load(JSON.parse(localStorage.getItem(ZONE_KEY) ?? "null")); } catch { zoneConfig.load(null); }

const status = (text: string) => { $<HTMLPreElement>("status").textContent = text; embedHooks.status?.(text); };
const appendStatus = (text: string) => status(`${$<HTMLPreElement>("status").textContent}\n${text}`);
const startList = () => $("startList").value.split(/[^0-9]+/).filter(isBibText);

function readConfig() {
  return {
    strategy: $<HTMLSelectElement>("strategy").value as RunId,
    models: $<HTMLSelectElement>("models").value as ModelSetId,
    modelB: $<HTMLSelectElement>("modelB").value as ModelSetId | "off",
    charset: $<HTMLSelectElement>("charset").value as "full" | "digits",
    localizer: $<HTMLSelectElement>("localizer").value as "off" | "tiles" | "tiles-tilt",
    objects: $<HTMLSelectElement>("objects").value as "off" | "yolox-nano" | "yolox-tiny",
    confirm: $<HTMLSelectElement>("confirm").value,
    requestedBackend: $<HTMLSelectElement>("backend").value as "auto" | "wasm" | "webgpu",
    detMaxSide: Number($<HTMLSelectElement>("side").value),
    ocrFps: Number($("fps").value),
    reads: Number($("reads").value),
    minConfidence: Number($("conf").value),
    stepped: $("stepped").checked,
    startList: startList(),
  };
}

function logError(message: string): void {
  last?.errors.push(message);
  embedHooks.error?.(message);
  const li = document.createElement("li");
  li.textContent = `${new Date().toLocaleTimeString()}  ${message}`;
  $<HTMLOListElement>("errors").prepend(li);
  while ($("errors").childElementCount > 20) $("errors").lastElementChild!.remove();
}

const showEvidenceCount = () =>
  countEvidence().then(
    (n) => ($<HTMLSpanElement>("evidenceCount").textContent = `${n} evidence frames on this device`),
    (e: Error) => logError(`Evidence storage unavailable: ${e.message}`),
  );

function newSession(): { s: Session; loading: Promise<void> } {
  session?.stop();
  delete document.body.dataset.done;
  $<HTMLOListElement>("log").querySelectorAll("img").forEach((i) => URL.revokeObjectURL(i.src));
  $<HTMLOListElement>("log").replaceChildren();
  $<HTMLOutputElement>("lastBib").textContent = "-";
  $<HTMLSpanElement>("lastInfo").textContent = "no BIB recognised yet";
  $<HTMLPreElement>("stats").textContent = "";
  $<HTMLElement>("regList").replaceChildren();
  delete $<HTMLElement>("regList").dataset.sig;
  $<HTMLPreElement>("compare").hidden = true;
  digitalZoom = 1;
  $("zoom").value = "1";

  const config = readConfig();
  TUNING.maxFps = config.ocrFps;
  liveStartList = new Set(config.startList);
  const tracker: TrackerOptions = {
    ...DEFAULT_TRACKER,
    minReads: config.reads,
    minConfidence: config.minConfidence,
    startList: liveStartList,
    quickConfidence: config.confirm === "quick" ? 0.97 : undefined,
  };
  let cancel = () => {};
  let cancelObjects = () => {};
  const s: Session = {
    stopped: false,
    finishing: false,
    config,
    backend: "not loaded",
    recognizer: null,
    lane2: null,
    objects: null,
    sessionId: Date.now().toString(36),
    camera: { id: camera0.id, name: camera0.name, role: camera0.role, position: camera0.position },
    ring: [],
    ringBusy: false,
    ringLastMs: -Infinity,
    evidence: new Map(),
    scene: new LiveScene(overlay.line),
    zones: new Map(),
    det: { done: [], infer: [], latency: [], skipped: 0, lastMs: -Infinity, errors: 0 },
    ocrDone: [],
    ocrLatency: [],
    strategy: config.strategy === "baseline" ? createBaseline("latest", tracker) : createStrategy(config.strategy, tracker),
    completed: false,
    ready: false,
    loadTiming: null,
    source: { kind: "none", name: null, width: 0, height: 0 },
    errors: [],
    frames: new Map(),
    working: null,
    seq: 0,
    capturing: false,
    pumping: null,
    failures: 0,
    pictures: new Map(),
    events: [],
    samples: [],
    samplesDropped: 0,
    live: false,
    startedAt: performance.now(),
    endedAt: null,
    captured: new Map(),
    atSec: (ms) => ms / 1000,
    release: [],
    stop() {
      if (s.stopped) return;
      s.stopped = true;
      s.endedAt ??= performance.now();
      void flushEvidence(s);
      cancel();
      cancelObjects();
      s.recognizer?.stop();
      s.lane2?.recognizer.stop();
      s.objects?.stop();
      s.release.splice(0).forEach((c) => c());
      s.frames.forEach((b) => b.close());
      s.frames.clear();
      stage.querySelectorAll("video, img").forEach((e) => e.remove());
    },
  };
  session = last = s;
  // Sound and the host message belong to a registration the host accepts. In the camera modal the host answers each crossing and the
  // page beeps on "registered" only (embed.ts); the lab page keeps its own beep. Nothing is recorded or reported unless the race is on.
  s.scene.onRegistered = (row) => {
    if (!gate.recording) return;
    if (!EMBED) beep.play("ok");
    try { embedHooks.registered?.(crossingMessage(s, row)); } catch { /* the host never disturbs recognition */ }
  };
  s.scene.onCrossed = (c) => { if (gate.recording) saveCrossingEvidence(s, c); };
  status("Loading models...");
  const loading = loadModels(s, config, tracker, (stop) => (cancel = stop), (stop) => (cancelObjects = stop)).catch((e: Error) => {
    throw s.stopped ? new Error("cancelled") : e;
  });
  return { s, loading };
}

/** Download (once per asset release), then start the selected models in their workers. Runs beside the camera preview, never before it. */
async function loadModels(s: Session, config: Session["config"], tracker: TrackerOptions, onRecognizer: (stop: () => void) => void, onObjects: (stop: () => void) => void): Promise<void> {
  const t0 = performance.now();
  const assetsUrl = new URL(ASSETS_BASE, location.href).href;
  const set = MODEL_SETS[config.models];
  // 1. Download. Only what the selected setup needs: a model that is not selected is neither fetched nor started.
  const files = [
    ...filesFor({ modelSetDet: set.det.name, modelSetRec: set.rec.name, objects: config.objects, wasmRuntime: config.requestedBackend === "wasm" }),
    ...(config.modelB !== "off" && config.modelB !== config.models ? filesFor({ modelSetDet: MODEL_SETS[config.modelB].det.name, modelSetRec: MODEL_SETS[config.modelB].rec.name, objects: "off", wasmRuntime: false }) : []),
  ];
  const dl: LoadStats = await prefetch(assetsUrl, ASSETS_VERSION, files).catch(() => ({ downloadMs: 0, cacheReadMs: 0, downloadedBytes: 0, cachedBytes: 0, downloadedFiles: 0, cachedFiles: 0 }));
  if (s.stopped) throw new Error("cancelled");
  status(`Loading models... (${dl.downloadedFiles ? `downloaded ${(dl.downloadedBytes / 1e6).toFixed(1)} MB in ${Math.round(dl.downloadMs)} ms` : "from this device"})`);
  // 2. Initialization, in the workers. The detector and the recognizer start side by side.
  const objectsStarting = config.objects === "off" ? Promise.resolve(null) : startObjects(assetsUrl, config.objects, onObjects, ASSETS_VERSION).catch((e: Error) => {
    if (!s.stopped) logError(`Rider detector unavailable (number reading continues): ${e.message}`);
    return null;
  });
  const recognizer = await startRecognizer({ assetsUrl, assetsVersion: ASSETS_VERSION, modelSet: config.models, backend: config.requestedBackend, detMaxSide: config.detMaxSide, maxBoxes: 12, charset: config.charset, localizer: config.localizer }, onRecognizer);
  if (s.stopped) {
    recognizer.stop();
    throw new Error("cancelled");
  }
  s.recognizer = recognizer;
  s.objects = await objectsStarting;
  if (s.stopped) { s.objects?.stop(); throw new Error("cancelled"); }
  if (config.modelB !== "off" && config.modelB !== config.models) {
    // Model B: its own worker and its own strategy and scene, fed the identical frames and detector output. A failure here
    // only switches the comparison off; model A and capture carry on.
    try {
      const second = await startRecognizer({ assetsUrl, assetsVersion: ASSETS_VERSION, modelSet: config.modelB, backend: config.requestedBackend, detMaxSide: config.detMaxSide, maxBoxes: 12, charset: config.charset, localizer: config.localizer }, () => {});
      if (s.stopped) { second.stop(); throw new Error("cancelled"); }
      const scene2 = new LiveScene(overlay.line);
      s.lane2 = { modelId: config.modelB, recognizer: second, strategy: config.strategy === "baseline" ? createBaseline("latest", tracker) : createStrategy(config.strategy, tracker), scene: scene2, pumping: null, working: null, failures: 0 };
    } catch (e) { if (!s.stopped) logError(`Model B unavailable (model A continues): ${(e as Error).message}`); }
  }
  s.backend = recognizer.backend;
  s.loadTiming = {
    downloadMs: Math.round(dl.downloadMs), downloadedBytes: dl.downloadedBytes, downloadedFiles: dl.downloadedFiles, cachedFiles: dl.cachedFiles,
    recognizerInitMs: Math.round(recognizer.load?.initMs ?? recognizer.loadMs), detectorInitMs: Math.round(s.objects?.load?.initMs ?? 0), totalMs: Math.round(performance.now() - t0),
  };
  s.ready = true;
  status(`Ready: ${recognizer.backend}, download ${s.loadTiming.downloadMs} ms (${s.loadTiming.downloadedFiles} files fetched, ${s.loadTiming.cachedFiles} cached), initialization: recognizer ${s.loadTiming.recognizerInitMs} ms${s.objects ? `, rider detector ${s.loadTiming.detectorInitMs} ms` : ", rider detector off"}, total ${s.loadTiming.totalMs} ms, isolated=${crossOriginIsolated}`);
}

function show(el: HTMLVideoElement | HTMLImageElement, width: number, height: number): void {
  stage.hidden = false;
  // The box keeps the frame's own shape, so overlay percentages are frame percentages.
  stage.style.aspectRatio = `${width} / ${height}`;
  stage.style.width = `min(100%, calc(70vh * ${width / height}))`;
  if (!el.parentElement) stage.prepend(el);
  el.style.transform = `scale(${digitalZoom})`;
  $("world").style.transform = `scale(${digitalZoom})`;
}

const sizeOf = (source: HTMLVideoElement | HTMLImageElement) =>
  source instanceof HTMLVideoElement ? [source.videoWidth, source.videoHeight] : [source.naturalWidth, source.naturalHeight];

/** The zone only, at full resolution. */
function grab(source: HTMLVideoElement | HTMLImageElement): Promise<ImageBitmap> | null {
  const [vw, vh] = sizeOf(source);
  // Hardware zoom already changes the frame; only digital zoom changes the crop.
  const r = zoneRect(vw!, vh!, camera?.zoom ? 1 : digitalZoom);
  return r.w && r.h ? createImageBitmap(source, r.x, r.y, r.w, r.h) : null;
}

const small = new OffscreenCanvas(384, 81);
const smallContext = small.getContext("2d", { willReadFrequently: true })!;
function thumbnail(zone: ImageBitmap): Thumb {
  const w = 384, h = Math.max(1, Math.round((w * zone.height) / zone.width));
  if (small.height !== h) small.height = h;
  smallContext.drawImage(zone, 0, 0, w, h);
  const rgba = smallContext.getImageData(0, 0, w, h).data;
  const data = new Uint8Array(w * h);
  for (let p = 0; p < data.length; p++) data[p] = (rgba[p * 4]! * 3 + rgba[p * 4 + 1]! * 6 + rgba[p * 4 + 2]!) / 10;
  return { data, w, h };
}

function freeFrames(s: Session): void {
  const keep = new Set([...s.strategy.retained(), ...(s.lane2?.strategy.retained() ?? [])]);
  for (const [seq, bitmap] of s.frames) {
    if (keep.has(seq) || seq === s.working || seq === s.lane2?.working) continue;
    bitmap.close();
    s.frames.delete(seq);
    s.zones.delete(seq);
  }
}

/** Capture side: never waits for OCR. `tMs` is when the picture was taken. */
async function capture(s: Session, source: HTMLVideoElement, tMs: number): Promise<void> {
  if (s.stopped || s.finishing || s.capturing) return;
  s.capturing = true;
  try {
    const zone = await grab(source);
    if (!zone) return;
    if (s.stopped || s.finishing) return zone.close();
    const seq = ++s.seq;
    s.frames.set(seq, zone);
    const [vw, vh] = sizeOf(source);
    const zr = zoneRect(vw!, vh!, camera?.zoom ? 1 : digitalZoom);
    s.zones.set(seq, { x: zr.x / vw!, y: zr.y / vh!, w: zr.w / vw!, h: zr.h / vh! });
    s.captured.set(tMs, performance.now());
    if (s.captured.size > 4000) s.captured.delete(s.captured.keys().next().value!);
    const thumb = thumbnail(zone);
    s.strategy.capture({ seq, tMs, thumb });
    s.lane2?.strategy.capture({ seq, tMs, thumb });
    freeFrames(s);
    void pumpLane2(s);
  } finally {
    s.capturing = false;
  }
}

async function keepPicture(s: Session, frame: ImageBitmap, tMs: number): Promise<void> {
  const scale = Math.min(1, 960 / frame.width);
  const copy = new OffscreenCanvas(Math.round(frame.width * scale), Math.round(frame.height * scale));
  copy.getContext("2d")!.drawImage(frame, 0, 0, copy.width, copy.height);
  s.pictures.set(tMs, await copy.convertToBlob({ type: "image/jpeg", quality: 0.8 }));
  for (const at of s.pictures.keys()) if (tMs - at > 30_000) s.pictures.delete(at);
}

function record(s: Session, list: TrackerEvent[], flushed = false): void {
  const listed = new Set(s.config.startList);
  for (const event of list) {
    const tMs = event.kind === "passage" ? event.lineMs : event.firstSeenMs;
    const capturedAt = s.captured.get(event.firstSeenMs);
    const entry: Logged = {
      event,
      atSec: s.atSec(tMs),
      // Stepped runs stop the source for OCR: a delay would mean nothing there.
      delayMs: flushed || event.kind !== "passage" || capturedAt === undefined || (s.config.stepped && !s.live) ? null : performance.now() - capturedAt,
      listed: event.kind === "passage" && listed.size ? listed.has(event.bib) : null,
    };
    const held = event.kind === "passage" && !registered(s, event);
    if (event.kind === "passage" && !held) {
      const owner = s.scene.validate(event.bib, event.lineMs);
      if (owner !== null) void updateEvidence(s, owner);
    }
    s.events.push(entry);
    const li = document.createElement("li");
    li.className = event.kind;
    li.textContent =
      event.kind === "passage"
        ? `${entry.atSec.toFixed(2)}s  BIB ${event.bib}  conf ${event.confidence.toFixed(2)}  reads ${event.reads}${entry.listed === false ? "  [not in start list]" : ""}${held ? "  (same passage seen again: not registered)" : event.repeat ? "  (repeat)" : ""}${event.maybePartOf ? `  (check: may be part of ${event.maybePartOf})` : ""}`
        : `${entry.atSec.toFixed(2)}s  not confirmed: ${event.reason} (${event.candidates.map((c) => `${c.text}x${c.reads}`).join(", ")})`;
    $<HTMLOListElement>("log").prepend(li);
    if (event.kind === "passage" && !held) {
      $<HTMLOutputElement>("lastBib").textContent = event.bib;
      $<HTMLSpanElement>("lastInfo").textContent = `confidence ${(event.confidence * 100).toFixed(0)}%, ${event.reads} reads${event.repeat ? ", repeat" : ""}`;
    }
    const frame = s.pictures.get(tMs);
    if (!frame) continue;
    const img = document.createElement("img");
    img.src = URL.createObjectURL(frame);
    img.alt = "evidence";
    img.onclick = () => img.classList.toggle("big");
    li.append(img);
    saveEvidence({ eventId: event.eventId, bib: event.kind === "passage" ? event.bib : null, atSec: entry.atSec, savedAt: Date.now(), frame }).then(
      showEvidenceCount,
      (error: Error) => logError(`Evidence not saved: ${error.message}`),
    );
  }
}

/** OCR side: works through whatever the strategy asks for, one job at a time. */
function pump(s: Session): Promise<void> {
  s.pumping ??= (async () => {
    while (!s.stopped && s.recognizer && !s.recognizer.busy) {
      const job = s.strategy.take();
      if (!job) break;
      const frame = s.frames.get(job.frame.seq);
      let result: FrameResult | null = null;
      s.working = job.frame.seq;
      try {
        if (!frame) throw new Error("frame was released too early");
        result = await s.recognizer.run(await createImageBitmap(frame), job.kind, job.kind === "read" ? job.boxes : undefined);
        s.failures = 0;
      } catch (e) {
        if (s.stopped) return;
        const message = (e as Error).message;
        logError(`Recognition failed: ${message}`);
        if (++s.failures >= 5) {
          status(`Recognition stopped after ${s.failures} failures: ${message}`);
          s.stop();
          return;
        }
      }
      if (s.stopped) return;
      s.backend = s.recognizer.backend;
      // A failed job still has to be handed back, or the strategy would wait for it.
      const events = s.strategy.done(job, { boxes: result?.found ?? [], reads: result?.reads ?? [] });
      if (result) {
        s.samples.push({ atSec: s.atSec(job.frame.tMs), kind: job.kind, reads: result.reads, detMs: result.detMs, recMs: result.recMs });
        if (s.samples.length > 5000) { s.samples.shift(); s.samplesDropped++; }
        const zone = s.zones.get(job.frame.seq);
        const wall = s.captured.get(job.frame.tMs);
        if (job.kind !== "detect") {
          if (zone) s.scene.plate(job.frame.tMs, zone, result.reads);
          s.ocrDone.push(performance.now());
          if (wall !== undefined) s.ocrLatency.push(performance.now() - wall);
          if (s.ocrDone.length > 60) { s.ocrDone.shift(); s.ocrLatency.shift(); }
        }
        if (frame && result.reads.some((x) => x.confidence >= s.config.minConfidence && isBibText(x.text))) await keepPicture(s, frame, job.frame.tMs);
        if (s.stopped) return;
      }
      record(s, events);
      s.working = null;
      freeFrames(s);
      showStats(s);
      void pumpLane2(s);
    }
  })().finally(() => (s.pumping = null));
  return s.pumping;
}

/** Model B: runs only while model A is idle, one job at a time; capture never waits for it. */
function pumpLane2(s: Session): Promise<void> {
  const l = s.lane2;
  if (!l || l.pumping) return l?.pumping ?? Promise.resolve();
  l.pumping = (async () => {
    while (!s.stopped && s.lane2 === l && !l.recognizer.busy && !s.recognizer?.busy) {
      const job = l.strategy.take();
      if (!job) break;
      const frame = s.frames.get(job.frame.seq);
      let result: FrameResult | null = null;
      l.working = job.frame.seq;
      try {
        if (!frame) throw new Error("frame was released too early");
        result = await l.recognizer.run(await createImageBitmap(frame), job.kind, job.kind === "read" ? job.boxes : undefined);
        l.failures = 0;
      } catch (e) {
        if (s.stopped) return;
        if (++l.failures >= 5) { logError(`Model B stopped after repeated failures: ${(e as Error).message}`); l.recognizer.stop(); s.lane2 = null; return; }
      }
      const events = l.strategy.done(job, { boxes: result?.found ?? [], reads: result?.reads ?? [] });
      const zone = s.zones.get(job.frame.seq);
      if (result && job.kind !== "detect" && zone) l.scene.plate(job.frame.tMs, zone, result.reads);
      for (const e of events) if (e.kind === "passage" && registered(s, e)) { const owner = l.scene.validate(e.bib, e.lineMs); if (owner !== null) void updateEvidence(s, owner); }
      l.working = null;
      freeFrames(s);
    }
  })().finally(() => { l.pumping = null; });
  return l.pumping;
}

/** What would be registered. Baseline A registered repeats too, and is shown as it was. */
const registered = (s: Session, e: TrackerEvent) => e.kind === "passage" && (!e.repeat || s.config.strategy === "baseline");

const quantile = (list: number[], p: number) => (list.length ? Math.round([...list].sort((a, b) => a - b)[Math.min(list.length - 1, Math.floor(list.length * p))]!) : 0);

function report(s: Session) {
  const whole = s.samples.filter((x) => x.kind === "full");
  const passages = s.events.filter((e) => registered(s, e.event));
  const unconfirmed = s.events.filter((e) => e.event.kind === "unconfirmed").length;
  const median = (list: number[]) => quantile(list, 0.5);
  const det = median(s.samples.filter((x) => x.detMs).map((x) => x.detMs));
  const rec = median(s.samples.filter((x) => x.recMs).map((x) => x.recMs));
  const delays = passages.flatMap((e) => (e.delayMs === null ? [] : [e.delayMs]));
  const seconds = ((s.endedAt ?? performance.now()) - s.startedAt) / 1000;
  return {
    device: navigator.userAgent,
    ...s.config,
    backend: s.backend,
    /** Download and initialization, measured separately. */
    loadTiming: s.loadTiming,
    seconds: Number(seconds.toFixed(1)),
    frames: s.samples.length,
    captured: s.strategy.stats.captured,
    used: s.strategy.stats.used,
    dropped: s.strategy.stats.dropped,
    peakBuffered: s.strategy.stats.peakBuffered,
    // Camera pictures that reached OCR, per second (D's extra recognitions are not new pictures).
    ocrFps: seconds > 0 ? Number((s.strategy.stats.used / seconds).toFixed(1)) : 0,
    // Whole-zone jobs; strategy D has none, so its detector and recognizer medians are added.
    frameMsMedian: whole.length ? median(whole.map((x) => x.detMs + x.recMs)) : det + rec,
    frameMsP95: quantile((whole.length ? whole : s.samples).map((x) => x.detMs + x.recMs), 0.95),
    detMsMedian: det,
    recMsMedian: rec,
    // From capturing the first read of a plate to deciding, including any time spent in a queue.
    confirmMsMedian: delays.length ? quantile(delays, 0.5) : null,
    confirmMsP95: delays.length ? quantile(delays, 0.95) : null,
    passages: passages.length,
    suppressedRepeats: s.events.length - passages.length - unconfirmed,
    unconfirmed,
    // Main thread only; the models live in the worker and are not included.
    heapMB: Math.round(((performance as { memory?: { usedJSHeapSize: number } }).memory?.usedJSHeapSize ?? 0) / 1e6),
  };
}

/** Null without an expected-passages file. */
function comparison(s: Session): (Comparison & { matchedBy: "number and time" | "number only" }) | null {
  if (!manifest) return null;
  const seen = s.events.flatMap((e) => (e.event.kind === "passage" && registered(s, e.event) ? [{ bib: e.event.bib, atSec: e.atSec }] : []));
  return { matchedBy: s.live ? "number only" : "number and time", ...compareToManifest(manifest, seen, s.live ? Infinity : 1) };
}

const exported = (s: Session) => ({
  format: "vision-report/2",
  complete: s.completed,
  source: s.source,
  ...report(s),
  expected: manifest,
  comparison: comparison(s),
  errors: s.errors,
  camera: s.camera,
  crossingLine: overlay.line,
  detector: { model: s.config.objects, ...detectorStats(s) },
  /** Registration list as shown: crossing order by capture time, with the number when validated. */
  registrations: s.scene.rows(),
  events: s.events.map((e) => ({ ...e.event, registered: registered(s, e.event), atSec: e.atSec, delayMs: e.delayMs, listed: e.listed })),
  // Only the last 5000 OCR results are kept.
  readsTruncated: s.samplesDropped > 0,
  reads: s.samples,
});

function showStats(s: Session): void {
  const r = report(s);
  $<HTMLPreElement>("stats").textContent =
    `captured ${r.captured} | read ${r.used} | discarded ${r.dropped} | waiting ${s.frames.size} | OCR ${r.ocrFps} fps | frame median ${r.frameMsMedian} ms, p95 ${r.frameMsP95} ms (det ${r.detMsMedian} / rec ${r.recMsMedian})\n` +
    `passages ${r.passages} | same passage seen again ${r.suppressedRepeats} | unconfirmed ${r.unconfirmed} | decision delay median ${r.confirmMsMedian} ms, p95 ${r.confirmMsP95} ms`;
}

function showComparison(s: Session): void {
  const c = comparison(s);
  if (!c) return;
  const pct = (v: number | null) => (v === null ? "-" : `${Math.round(v * 100)}%`);
  const el = $<HTMLPreElement>("compare");
  el.hidden = false;
  el.textContent = `${c.matchedBy === "number only" ? "Camera run: matched by number only, not by time\n" : ""}precision ${pct(c.precision)} | recall ${pct(c.recall)} | duplicates ${c.duplicates}\nExpected ${manifest!.passages.length}: matched ${c.matched.length}, missed ${c.missed.map((m) => m.bib).join(",") || "none"}, unexpected ${c.unexpected.map((u) => `${u.bib}@${u.atSec.toFixed(1)}s`).join(",") || "none"}`;
}

/** No more frames: read what is still queued, then decide every plate. */
async function finish(s: Session): Promise<void> {
  if (s.stopped || s.finishing) return;
  s.finishing = true;
  s.release.splice(0).forEach((c) => c());
  s.strategy.end();
  appendStatus("Reading what is still waiting... (Stop again to abandon it)");
  while (s.capturing && !s.stopped) await new Promise((r) => setTimeout(r, 20));
  do await pump(s);
  while (!s.stopped && s.recognizer?.busy);
  if (s.stopped) return;
  record(s, s.strategy.flush(), true);
  if (s.lane2) {
    await s.lane2.pumping?.catch(() => {});
    for (const e of s.lane2.strategy.flush()) if (e.kind === "passage") { const o = s.lane2.scene.validate(e.bib, e.lineMs); if (o !== null) void updateEvidence(s, o); }
  }
  await flushEvidence(s);
  s.endedAt = performance.now();
  showStats(s);
  showComparison(s);
  s.completed = true;
  appendStatus(`Done. ${s.events.filter((e) => registered(s, e.event)).length} passages.`);
  document.body.dataset.done = "true";
  s.recognizer?.stop();
  s.objects?.stop();
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const modelKey = (s: Session) => `${s.config.models}${s.config.localizer !== "off" ? "+F" : ""}${s.config.charset === "digits" ? "+digits" : ""}/${s.config.strategy}`;

/** A small picture of the whole view every ~250 ms, encoded asynchronously; a busy encoder skips the moment (never a queue). */
function ringAdd(s: Session, source: HTMLVideoElement | HTMLImageElement, tMs: number): void {
  if (s.stopped || s.ringBusy || tMs - s.ringLastMs < 250) return;
  s.ringBusy = true;
  s.ringLastMs = tMs;
  const [vw, vh] = sizeOf(source);
  const k = Math.min(1, 960 / Math.max(vw!, vh!));
  void (async () => {
    try {
      const bmp = await createImageBitmap(source, { resizeWidth: Math.max(1, Math.round(vw! * k)), resizeHeight: Math.max(1, Math.round(vh! * k)), resizeQuality: "low" });
      const c = new OffscreenCanvas(bmp.width, bmp.height);
      c.getContext("2d")!.drawImage(bmp, 0, 0);
      bmp.close();
      s.ring.push({ tMs, blob: await c.convertToBlob({ type: "image/jpeg", quality: 0.8 }) });
      while (s.ring.length && tMs - s.ring[0]!.tMs > 6000) s.ring.shift();
    } catch { /* evidence is best effort: never disturbs the run */ } finally { s.ringBusy = false; }
  })();
}

/** Every detected crossing gets its photograph, even if its number is never read or a judge already registered the rider. */
function saveCrossingEvidence(s: Session, c: { trackId: number; crossing: { tMs: number; uncertaintyMs: number; estimated?: boolean }; box: { x: number; y: number; w: number; h: number } }): void {
  const near = s.ring.reduce<{ tMs: number; blob: Blob } | null>((best, r) => (!best || Math.abs(r.tMs - c.crossing.tMs) < Math.abs(best.tMs - c.crossing.tMs) ? r : best), null);
  const id = crypto.randomUUID(); // also the observation id: stored with the photo, so it survives a reload
  s.evidence.set(c.trackId, id);
  const wall = clockWall(s, c.crossing.tMs);
  saveCrossing({
    id, raceId: localStorage.getItem("vision.raceId") ?? "", sessionId: s.sessionId, cameraId: s.camera.id, cameraName: s.camera.name, cameraRole: s.camera.role, trackId: c.trackId,
    createdAt: Date.now(), crossingMs: c.crossing.tMs, crossingAtWall: wall, uncertaintyMs: c.crossing.uncertaintyMs, estimated: !!c.crossing.estimated,
    riderBox: c.box, crossingFrame: near && Math.abs(near.tMs - c.crossing.tMs) < 2000 ? near.blob : null, crossingFrameAtMs: near?.tMs ?? null,
    bib: null, confidence: null, models: {},
  }).then(() => { void updateEvidence(s, c.trackId); queueObservation(s, c.trackId); return refreshEvidenceUsage(); }, (e: Error) => logError(`Crossing evidence not saved: ${e.message}`));
}

/** Adds the number result and the best number picture to a crossing's record; never touches its time. */
async function updateEvidence(s: Session, trackId: number): Promise<void> {
  const id = s.evidence.get(trackId), d = s.scene.detail(trackId);
  if (!id || !d) return;
  const best = d.best;
  const top = d.votes[0];
  queueObservation(s, trackId);
  await updateCrossing(id, {
    bib: d.bib ?? null, // only the validated number; a tentative one stays under models
    confidence: best?.confidence ?? null,
    models: modelResults(s, trackId),
  }).catch((e: Error) => logError(`Evidence update failed: ${e.message}`));
}
/** Per model, separately: what each read on this rider. Same frames, same tracks. */
function modelResults(s: Session, trackId: number): Record<string, { bib: string | null; confidence: number; reads: number }> {
  const one = (scene: LiveScene, model: string) => {
    const d = scene.detail(trackId);
    return d ? { [`${model}/${s.config.strategy}`]: { bib: d.bib ?? d.votes[0]?.[0] ?? null, confidence: d.best?.confidence ?? 0, reads: d.votes.reduce((n, [, v]) => n + v, 0) } } : {};
  };
  return { ...one(s.scene, s.config.models), ...(s.lane2 ? one(s.lane2.scene, s.lane2.modelId) : {}) };
}
async function flushEvidence(s: Session): Promise<void> {
  for (const trackId of s.evidence.keys()) await updateEvidence(s, trackId);
  void refreshEvidenceUsage();
}
function clockWall(s: Session, ms: number): number { return s.live ? Date.now() - (performance.now() - ms) : Date.now() - (performance.now() - s.startedAt) + ms; }
// ---- Link to the COMMISSAIRE server (VISION beta): observations, heartbeat, evidence requests -------------------------
const queue = new ObservationQueue(localStorage);
/** Set by the server in the heartbeat answer: is THIS camera the race's evidence camera? null = not known yet. */
let designated: boolean | null = null;
const link = (): Link | null => {
  const baseUrl = ($("linkUrl").value.trim() || "").replace(/\/+$/, ""), raceUuid = $("linkRace").value.trim(), token = sessionStorage.getItem("vision.token") ?? "";
  return baseUrl && /^[0-9a-f-]{36}$/i.test(raceUuid) && token ? { baseUrl, raceUuid, token } : null;
};
const doFetch: FetchLike = (url, init) => fetch(url, { ...init, cache: "no-store" }) as never;
/** One observation per crossing and camera. Original capture time; what each model read; confidence reasons are kept locally. */
function queueObservation(s: Session, trackId: number): void {
  const id = s.evidence.get(trackId);
  const c = s.scene.rows().find((r) => r.trackId === trackId);
  if (!id || !c || c.crossedMs === null) return;
  const models = modelResults(s, trackId);
  const wire: WireObservation = {
    id, cameraId: s.camera.id, trackId, capturedAt: Math.round(clockWall(s, c.crossedMs)), uncertaintyMs: Math.round(c.uncertaintyMs ?? 0), estimated: !!c.estimated, wave: null,
    reads: Object.entries(models).map(([key, m]) => ({ model: modelIdOf(key), strategy: key.split("/")[1] as never, bib: m.bib, confidence: Math.min(1, Math.max(0, m.confidence)), reads: m.reads })),
    confidence: null, hasEvidence: designated ?? $("linkEvidence").checked, // a photo is requested only from the designated evidence camera
  };
  queue.put(wire);
}
/** What the host app needs to register this crossing: the original capture time, who saw it and which model read it. */
function crossingMessage(s: Session, row: { trackId: number | null; bib: string | null; crossedMs: number | null; uncertaintyMs: number | null; estimated: boolean }) {
  const d = row.trackId === null ? null : s.scene.detail(row.trackId);
  return {
    id: (row.trackId !== null ? s.evidence.get(row.trackId) : undefined) ?? `${s.camera.id}:${s.sessionId}:${row.trackId}`,
    trackId: row.trackId ?? -1, bib: row.bib ?? "", atMs: Math.round(clockWall(s, row.crossedMs ?? performance.now())), uncertaintyMs: Math.round(row.uncertaintyMs ?? 0), estimated: row.estimated,
    confidence: d?.best?.confidence ?? null, camera: { ...s.camera }, model: MODEL_IDS[s.config.models] ?? s.config.models,
  };
}
const MODEL_IDS: Record<string, string> = { "v5-mobile-en": "ppocrv5-mobile", "v6-tiny": "ppocrv6-tiny", "digits-crnn": "digits-crnn" };
const modelIdOf = (key: string) => MODEL_IDS[key.split("/")[0]!] ?? key.split("/")[0]!.toLowerCase().replace(/[^a-z0-9.-]/g, "-");
async function syncOnce(): Promise<void> {
  const l = link();
  if (!l) { $<HTMLElement>("linkState").textContent = "not linked"; return; }
  const s = session;
  const hb = await sendHeartbeat(l, {
    cameraId: camera0.id, name: camera0.name, role: camera0.role, position: camera0.position, evidenceCamera: $("linkEvidence").checked,
    models: s ? [MODEL_IDS[s.config.models] ?? s.config.models, ...(s.lane2 ? [MODEL_IDS[s.lane2.modelId] ?? s.lane2.modelId] : [])] : [],
    health: { fps: s ? Number(s.det.done.length > 1 ? (s.det.done.length - 1) / Math.max(0.1, (s.det.done[s.det.done.length - 1]! - s.det.done[0]!) / 1000) : 0) : 0, pendingFrames: s ? s.frames.size : 0, skippedFrames: s?.det.skipped ?? 0, offlineQueue: queue.length },
  }, doFetch);
  if (hb.ok) designated = hb.evidenceCameraId === camera0.id;
  const sent = hb.ok ? await queue.flush(l, doFetch) : 0;
  if (hb.ok && hb.evidenceRequests.length) await answerEvidence(l, camera0.id, hb.evidenceRequests, async (obsId) => (await getCrossingPhoto(obsId))?.photo ?? null, doFetch);
  embedHooks.heartbeat?.({ ok: hb.ok, status: hb.status, limit: hb.limit, mode: hb.mode, cameras: hb.cameras, designated, queue: queue.length });
  $<HTMLElement>("linkState").textContent = hb.ok ? `linked (${hb.mode ?? "?"}), queue ${queue.length}${sent ? `, sent ${sent}` : ""}` : hb.limit ? "camera limit reached for this licence" : hb.status === 0 ? `offline, queue ${queue.length}` : hb.status === 404 ? "VISION is not available for this race or account" : `refused (${hb.status})`;
}
setInterval(() => void syncOnce().catch(() => {}), 10_000);

const refreshEvidenceUsage = () =>
  evidenceUsage().then((u) => ($<HTMLSpanElement>("evUsage").textContent = `${u.count} crossings, ${(u.bytes / 1e6).toFixed(1)} MB`), () => {});

/**
 * Rider/bicycle detection on the WHOLE picture, in its own worker and at its own pace: a busy detector skips the frame
 * (counted), it never queues and never holds up number reading. `tMs` is the capture time, the same clock OCR uses.
 */
async function detect(s: Session, source: HTMLVideoElement | HTMLImageElement, tMs: number, wait = false): Promise<void> {
  const o = s.objects;
  if (!o || s.stopped) return;
  if (!wait && tMs - s.det.lastMs < 60) return; // at most ~16 per second
  if (o.busy) {
    if (!wait) return void s.det.skipped++;
    while (o.busy && !s.stopped) await sleep(10);
  }
  s.det.lastMs = tMs;
  const wall = performance.now();
  try {
    const [vw, vh] = sizeOf(source);
    const k = Math.min(1, 640 / Math.max(vw!, vh!));
    const picture = await createImageBitmap(source, { resizeWidth: Math.max(1, Math.round(vw! * k)), resizeHeight: Math.max(1, Math.round(vh! * k)), resizeQuality: "low" });
    const r = await o.run(picture);
    if (s.stopped) return;
    const riders = r.riders.map((b) => ({ box: b, score: b.score })), bikes = r.bikes.map((b) => ({ box: b, score: b.score }));
    s.scene.detections(tMs, riders, bikes);
    s.lane2?.scene.detections(tMs, riders, bikes); // identical input: identical track ids, so results line up per rider
    const now = performance.now();
    s.det.done.push(now); s.det.infer.push(r.ms); s.det.latency.push(now - wall);
    if (s.det.done.length > 60) { s.det.done.shift(); s.det.infer.shift(); s.det.latency.shift(); }
  } catch (e) {
    if (!s.stopped && s.det.errors++ < 3) logError(`Rider detection failed: ${(e as Error).message}`);
  }
}

/** Calls `capture` for video frames and lets OCR run beside it. */
function follow(s: Session, video: HTMLVideoElement, timeOf: (m: VideoFrameCallbackMetadata, now: number) => number): void {
  // Strategy A looks at every frame and keeps one; the others sample at a fixed rate to bound memory.
  const interval = s.config.strategy === "latest" || s.config.strategy === "baseline" ? 0 : 1000 / CAPTURE_FPS;
  let dueMs = -Infinity;
  const tick = (now: number, meta: VideoFrameCallbackMetadata) => {
    if (s.stopped || s.finishing || video.ended) return;
    video.requestVideoFrameCallback(tick);
    const tMs = timeOf(meta, now);
    if (!s.ready) return; // still loading: the picture is shown, nothing is read yet
    if (tMs < dueMs - 4) return;
    dueMs = Math.max(dueMs + interval, tMs);
    void detect(s, video, tMs);
    ringAdd(s, video, tMs);
    void capture(s, video, tMs)
      .then(() => pump(s))
      .catch((e: Error) => !s.stopped && logError(e.message));
  };
  video.requestVideoFrameCallback(tick);
}

async function startCamera(): Promise<void> {
  // The preview comes first. Loading the models (download, then initialization in the workers) runs beside it and never blocks it;
  // frames are processed from the moment recognition is ready (see `follow`).
  const { s, loading } = newSession();
  loading.catch((e: Error) => {
    if (e.message === "cancelled" || s.stopped) return;
    status(`Error: ${e.message}`);
    logError(e.message);
    s.stop();
  });
  const opened = await openRearCamera();
  if (s.stopped || s.finishing) return opened.stop();
  camera = opened;
  s.release.push(() => {
    opened.stop();
    camera = null;
  });
  opened.stream.getVideoTracks()[0]!.addEventListener("ended", () => {
    logError("The camera stopped (another app or the system took it).");
    void finish(s);
  });
  const video = Object.assign(document.createElement("video"), { muted: true, playsInline: true, autoplay: true, srcObject: opened.stream });
  s.release.push(() => video.remove());
  await video.play();
  if (s.stopped || s.finishing) return void video.remove();
  const zoom = $("zoom");
  Object.assign(zoom, opened.zoom ? { min: String(opened.zoom.min), max: String(opened.zoom.max), step: String(opened.zoom.step), value: String(opened.zoom.min) } : { min: "1", max: "4", step: "0.1", value: "1" });
  $<HTMLSpanElement>("zoomKind").textContent = opened.zoom ? "camera zoom" : "digital (adds no resolution)";
  show(video, video.videoWidth, video.videoHeight);
  video.addEventListener("resize", () => show(video, video.videoWidth, video.videoHeight)); // rotation
  s.release.push(keepAwake((held) => appendStatus(held ? "Screen wake lock held" : "Screen wake lock NOT held")));
  appendStatus(`Camera ${video.videoWidth}x${video.videoHeight} @ ${opened.settings.frameRate ?? "?"} fps`);
  const origin = (s.startedAt = performance.now());
  s.live = true;
  s.source = { kind: "camera", name: null, width: video.videoWidth, height: video.videoHeight };
  s.atSec = (ms) => (ms - origin) / 1000;
  follow(s, video, (meta, now) => meta.captureTime ?? now);
  void loading.then(() => { if (!s.stopped) s.startedAt = performance.now(); }, () => {});
}

async function startFile(file: File): Promise<void> {
  const { s, loading } = newSession();
  await loading; // a recorded file is read only when recognition is ready
  const url = URL.createObjectURL(file);
  if (file.type.startsWith("image/")) {
    const img = new Image();
    img.src = url;
    await img.decode();
    if (s.stopped) return URL.revokeObjectURL(url);
    show(img, img.naturalWidth, img.naturalHeight);
    s.source = { kind: "image", name: file.name, width: img.naturalWidth, height: img.naturalHeight };
    await detect(s, img, 0, true);
    const result = await s.recognizer!.run((await grab(img))!);
    if (s.stopped) return;
    const [iw, ih] = sizeOf(img);
    const still = zoneRect(iw!, ih!, digitalZoom);
    s.scene.plate(0, { x: still.x / iw!, y: still.y / ih!, w: still.w / iw!, h: still.h / ih! }, result.reads);
    URL.revokeObjectURL(url);
    s.samples.push({ atSec: 0, kind: "full", reads: result.reads, detMs: result.detMs, recMs: result.recMs });
    s.endedAt = performance.now();
    s.completed = true;
    showStats(s);
    // One still picture has no temporal verification: report the raw candidates.
    appendStatus(`Image reads: ${result.reads.map((r) => `${r.text} (${r.confidence.toFixed(2)})${isBibText(r.text) ? "" : " - not a number"}`).join(", ") || "none"}`);
    document.body.dataset.done = "true";
    s.recognizer!.stop();
    return;
  }
  const video = Object.assign(document.createElement("video"), { muted: true, playsInline: true, preload: "auto", src: url });
  s.release.push(() => {
    video.onended = null;
    video.pause();
    URL.revokeObjectURL(url);
  });
  await new Promise((resolve, reject) => {
    video.onloadeddata = resolve;
    video.onerror = () => reject(new Error("This browser cannot play the video"));
  });
  // Some recordings (browser MediaRecorder, some phones) carry no duration until they are read to the end.
  if (!Number.isFinite(video.duration)) {
    await new Promise((resolve) => {
      video.ondurationchange = () => Number.isFinite(video.duration) && resolve(null);
      video.currentTime = 1e9;
    });
    await new Promise((resolve) => {
      video.onseeked = resolve;
      video.currentTime = 0;
    });
  }
  if (s.stopped || s.finishing) return;
  video.onerror = null;
  s.source = { kind: "video", name: file.name, width: video.videoWidth, height: video.videoHeight };
  show(video, video.videoWidth, video.videoHeight);
  s.startedAt = performance.now();
  if (s.config.stepped) {
    // Repeatable: every step of 1/fps is offered and OCR finishes before the next one (no speed limit).
    const step = 1 / s.config.ocrFps;
    for (let t = step / 2; t < video.duration && !s.stopped && !s.finishing; t += step) {
      await new Promise((resolve) => {
        video.onseeked = resolve;
        video.currentTime = t;
      });
      await detect(s, video, t * 1000, true);
      ringAdd(s, video, t * 1000);
      await capture(s, video, t * 1000);
      await pump(s);
    }
    await finish(s);
  } else {
    // Times come from the video clock, so the manifest matches in both modes.
    video.onended = () => void finish(s);
    await video.play();
    follow(s, video, (meta) => meta.mediaTime * 1000);
  }
}

const guard = (start: () => Promise<void>) => {
  const run = start();
  // Set synchronously by start(): a failure of a replaced run must not stop its successor.
  const mine = session;
  run.catch((e: Error) => {
    if (e.message === "cancelled" || session !== mine) return;
    status(`Error: ${e.message}`);
    logError(e.message);
    session?.stop();
  });
};
window.addEventListener("error", (e) => logError(e.message));
window.addEventListener("unhandledrejection", (e) => logError(String(e.reason?.message ?? e.reason)));
$("clearEvidence").onclick = () => void clearEvidence().then(showEvidenceCount);
void showEvidenceCount();
$("camera").onclick = () => { beep.unlock(); guard(startCamera); };
$("file").onchange = () => {
  const f = $("file").files?.[0];
  beep.unlock();
  if (f) guard(() => startFile(f));
  $("file").value = "";
};
$("stop").onclick = () => {
  const s = session;
  if (!s || s.stopped || s.endedAt !== null) return void s?.stop();
  if (s.finishing || !s.recognizer) {
    s.stop();
    status("Stopped.");
  } else void finish(s);
};
$("zoom").oninput = () => {
  const value = Number($("zoom").value);
  if (camera?.zoom) void camera.setZoom(value).catch((e: Error) => logError(`Zoom refused: ${e.message}`));
  else {
    digitalZoom = value;
    stage.querySelectorAll<HTMLElement>("video, img").forEach((e) => (e.style.transform = `scale(${value})`));
    $("world").style.transform = `scale(${value})`;
  }
};
$("manifest").onchange = async () => {
  try {
    manifest = readManifest(await $("manifest").files![0]!.text());
    if (last?.endedAt) showComparison(last);
  } catch (e) {
    manifest = null;
    status(`The expected-passages file cannot be used: ${(e as Error).message}`);
  }
};
$("export").onclick = () => {
  if (!last) return void status("Nothing to export yet.");
  const blob = new Blob([JSON.stringify({ at: new Date().toISOString(), ...exported(last) }, null, 2)], { type: "application/json" });
  const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(blob), download: `vision-report-${last.config.strategy}-${new Date().toISOString().replace(/[:.]/g, "-")}.json` });
  // Some mobile browsers only download from a link that is in the page, and need a while to start.
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
  status(last.completed ? "Report saved to Downloads." : "Report saved to Downloads (run not finished: marked incomplete).");
};

// ---- Overlay, crossing line, registration list, beep ----
function rate(times: number[]): number {
  const span = (times.at(-1) ?? 0) - (times[0] ?? 0);
  return times.length > 1 && span > 0 ? Number(((times.length - 1) / (span / 1000)).toFixed(1)) : 0;
}
function detectorStats(s: Session) {
  return { fps: rate(s.det.done), inferMsMedian: quantile(s.det.infer, 0.5), latencyMsMedian: quantile(s.det.latency, 0.5), latencyMsP95: quantile(s.det.latency, 0.95), skippedFrames: s.det.skipped };
}
function clockText(s: Session): (ms: number) => string {
  if (s.live) {
    return (ms) => {
      const d = new Date(Date.now() - (performance.now() - ms));
      return `${d.toLocaleTimeString([], { hour12: false })}.${String(d.getMilliseconds()).padStart(3, "0")}`;
    };
  }
  return (ms) => `${Math.floor(ms / 60000)}:${((ms % 60000) / 1000).toFixed(3).padStart(6, "0")}`;
}
function hudText(s: Session): string {
  const d = detectorStats(s);
  const det = s.objects ? `DET ${d.fps} fps | infer ${d.inferMsMedian} ms | latency ${d.latencyMsMedian} ms | skipped ${d.skippedFrames}` : "DET off";
  const ocr = `OCR ${rate(s.ocrDone)} fps | latency ${quantile(s.ocrLatency, 0.5)} ms | pending ${s.frames.size}`;
  return `${det}\n${ocr}\nriders ${s.scene.drawn().riders.length}`;
}
let nextDraw = 0, nextBeepText = 0;
function loop(now: number): void {
  requestAnimationFrame(loop);
  if (now < nextDraw) return;
  nextDraw = now + 66;
  const s = session ?? last;
  overlay.draw(s?.scene ?? null, s ? hudText(s) : "no session");
  if (s) {
    const rows = s.scene.rows();
    renderRows($("regList"), rows, clockText(s));
    const n = (state: string) => rows.filter((r) => r.state === state).length;
    $<HTMLSpanElement>("regCount").textContent = `${n("registered")} registered | ${n("crossed")} crossed without a number | ${n("recognised")} number read, not crossed`;
  }
  if (now > nextBeepText) { nextBeepText = now + 500; $<HTMLSpanElement>("beepState").textContent = `sound: ${beep.state()}`; }
}
requestAnimationFrame(loop);
$("debug").onchange = () => {
  overlay.setDebug($("debug").checked);
  $("zone").hidden = !$("debug").checked;
};
$("lineVertical").onclick = () => overlay.preset("vertical");
$("lineHorizontal").onclick = () => overlay.preset("horizontal");
$("lineFlip").onclick = () => overlay.flip();
$("camName").value = camera0.name;
$("camRole").value = camera0.role;
$("camPos").value = camera0.position;
$<HTMLElement>("camId").textContent = `id ${camera0.id.slice(0, 8)}`;
$("camName").onchange = () => localStorage.setItem("vision.cameraName", $("camName").value.trim());
$("camRole").onchange = () => localStorage.setItem("vision.cameraRole", $("camRole").value);
$("camPos").onchange = () => localStorage.setItem("vision.cameraPosition", $("camPos").value.trim());
{
  const l = evidenceLimits.get();
  $("evMax").value = String(l.maxItems);
  $("evMB").value = String(Math.round(l.maxBytes / 1e6));
  $("evDays").value = String(l.retentionDays);
  const save = () => evidenceLimits.set({ maxItems: Math.max(10, Number($("evMax").value) || 500), maxBytes: Math.max(10, Number($("evMB").value) || 200) * 1e6, retentionDays: Math.max(0, Number($("evDays").value) || 0) });
  for (const id of ["evMax", "evMB", "evDays"]) $(id).onchange = save;
}
$("evExport").onclick = async () => {
  const blob = await exportCrossings();
  const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(blob), download: `vision-evidence-${camera0.name.replace(/\W+/g, "_")}-${new Date().toISOString().replace(/[:.]/g, "-")}.zip` });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
};
$("linkUrl").value = localStorage.getItem("vision.linkUrl") ?? "";
$("linkRace").value = localStorage.getItem("vision.raceId") ?? "";
$("linkEvidence").checked = localStorage.getItem("vision.evidenceCamera") === "1";
$("linkUrl").onchange = () => localStorage.setItem("vision.linkUrl", $("linkUrl").value.trim());
$("linkRace").onchange = () => localStorage.setItem("vision.raceId", $("linkRace").value.trim());
$("linkEvidence").onchange = () => localStorage.setItem("vision.evidenceCamera", $("linkEvidence").checked ? "1" : "0");
$("linkToken").onchange = () => sessionStorage.setItem("vision.token", $("linkToken").value.trim()); // this tab only, never stored on disk
$("evClear").onclick = () => void clearCrossings().then(refreshEvidenceUsage);
void refreshEvidenceUsage();
$("beepOn").checked = beep.enabled;
$("beepVol").value = String(beep.volume);
$("beepOn").onchange = () => { beep.enabled = $("beepOn").checked; beep.save(); };
$("beepVol").oninput = () => { beep.volume = Number($("beepVol").value); beep.save(); };
$("beepTest").onclick = () => { beep.unlock(); setTimeout(() => beep.play("ok"), 60); };
overlay.setDebug(true);
(window as unknown as { visionReport: () => unknown }).visionReport = () => last && exported(last);

// ---- Embedded in COMMISSAIRE LIVE (the CAMERA modal): the same page and pipeline with the lab controls hidden. ----
if (EMBED) {
  void import("./embed").then((m) =>
    m.initEmbed({
      $, camera0, queue, beep, overlay, saveZone,
      setPosition: (role: "front" | "rear", position: string) => { const s = session; if (s) Object.assign(s.camera, { role, position }); },
      digitalZoom: () => (camera?.zoom ? 1 : digitalZoom),
      start: () => { beep.unlock(); guard(startCamera); },
      stop: () => { const s = session; if (s && !s.stopped) s.stop(); },
      sync: () => syncOnce().catch(() => {}),
      counts: () => {
        const s = session ?? last;
        const rows = s ? s.scene.rows() : [];
        return { detected: rows.filter((r) => r.crossedMs !== null).length, registered: rows.filter((r) => r.state === "registered").length, running: !!s && !s.stopped && s.live, ready: !!s && !s.stopped && s.ready };
      },
      setStartList: (bibs: string[]) => { $("startList").value = bibs.join(", "); if (liveStartList) { liveStartList.clear(); bibs.forEach((b) => liveStartList!.add(b)); } },
      lastBib: () => $<HTMLOutputElement>("lastBib").textContent ?? "-",
      health: () => { const s = session; return s ? { det: s.det.done.length, errors: s.errors.length, stopped: s.stopped } : null; },
    }),
  );
}
