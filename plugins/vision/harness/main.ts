/**
 * Test harness: image, recorded video and live camera go through the SAME pipeline: zone crop -> frame
 * strategy -> OCR worker -> tracker. It records nothing in any race.
 */
import { createStrategy as createBaseline } from "../baseline/strategies";
import { keepAwake, openRearCamera, type CameraHandle } from "../camera/cameraSource";
import { zoneRect } from "../camera/zone";
import { clearEvidence, countEvidence, saveEvidence } from "../evidence/evidenceStore";
import { createStrategy, STRATEGIES, TUNING, type Strategy, type StrategyId } from "../pipeline/strategies";
import type { Job, Thumb } from "../pipeline/types";
import { isBibText, type FrameResult, type OcrRead } from "../recognition/engine";
import { MODEL_SETS, type ModelSetId } from "../recognition/models";
import { DEFAULT_TRACKER, type TrackerEvent, type TrackerOptions } from "../tracking/passageTracker";
import { startRecognizer, type Recognizer } from "../workers/recognizer";
import { compareToManifest, readManifest, type Comparison, type Manifest } from "./compare";

const $ = <T extends HTMLElement = HTMLInputElement>(id: string) => document.getElementById(id) as unknown as T;
const stage = $<HTMLDivElement>("stage");
for (const [id, set] of Object.entries(MODEL_SETS)) $<HTMLSelectElement>("models").add(new Option(set.label, id));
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

interface Session {
  /** Aborted: nothing may touch the page any more. */
  stopped: boolean;
  /** No more capture; queued frames are still being read. */
  finishing: boolean;
  config: ReturnType<typeof readConfig>;
  backend: string;
  recognizer: Recognizer | null;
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
  /** Wall-clock time of each capture, so that queueing is counted even after a video has stopped. */
  captured: Map<number, number>;
  startedAt: number;
  endedAt: number | null;
  atSec(ms: number): number;
  /** Stops the source (camera, video). */
  release: (() => void)[];
  stop(): void;
}

let session: Session | null = null;
/** Kept after Stop so it can still be exported. */
let last: Session | null = null;
let manifest: Manifest | null = null;
let digitalZoom = 1;
let camera: CameraHandle | null = null;

const status = (text: string) => ($<HTMLPreElement>("status").textContent = text);
const appendStatus = (text: string) => status(`${$<HTMLPreElement>("status").textContent}\n${text}`);
const startList = () => $("startList").value.split(/[^0-9]+/).filter(isBibText);

function readConfig() {
  return {
    strategy: $<HTMLSelectElement>("strategy").value as RunId,
    models: $<HTMLSelectElement>("models").value as ModelSetId,
    charset: $<HTMLSelectElement>("charset").value as "full" | "digits",
    localizer: $<HTMLSelectElement>("localizer").value as "off" | "tiles" | "tiles-tilt",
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

async function newSession(): Promise<Session> {
  session?.stop();
  delete document.body.dataset.done;
  $<HTMLOListElement>("log").querySelectorAll("img").forEach((i) => URL.revokeObjectURL(i.src));
  $<HTMLOListElement>("log").replaceChildren();
  $<HTMLOutputElement>("lastBib").textContent = "-";
  $<HTMLSpanElement>("lastInfo").textContent = "no BIB recognised yet";
  $<HTMLPreElement>("stats").textContent = "";
  $<HTMLPreElement>("compare").hidden = true;
  digitalZoom = 1;
  $("zoom").value = "1";

  const config = readConfig();
  TUNING.maxFps = config.ocrFps;
  const tracker: TrackerOptions = {
    ...DEFAULT_TRACKER,
    minReads: config.reads,
    minConfidence: config.minConfidence,
    startList: new Set(config.startList),
    quickConfidence: config.confirm === "quick" ? 0.97 : undefined,
  };
  let cancel = () => {};
  const s: Session = {
    stopped: false,
    finishing: false,
    config,
    backend: "not loaded",
    recognizer: null,
    strategy: config.strategy === "baseline" ? createBaseline("latest", tracker) : createStrategy(config.strategy, tracker),
    completed: false,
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
      cancel();
      s.recognizer?.stop();
      s.release.splice(0).forEach((c) => c());
      s.frames.forEach((b) => b.close());
      s.frames.clear();
      stage.querySelectorAll("video, img").forEach((e) => e.remove());
      $<HTMLDivElement>("boxes").replaceChildren();
    },
  };
  session = last = s;
  status("Loading models...");
  const recognizer = await startRecognizer(
    {
      assetsUrl: new URL(import.meta.env.BASE_URL, location.href).href,
      modelSet: config.models,
      backend: config.requestedBackend,
      detMaxSide: config.detMaxSide,
      maxBoxes: 12,
      charset: config.charset,
      localizer: config.localizer,
    },
    (stop) => (cancel = stop),
  ).catch((e: Error) => {
    throw s.stopped ? new Error("cancelled") : e;
  });
  if (s.stopped) {
    recognizer.stop();
    throw new Error("cancelled");
  }
  s.recognizer = recognizer;
  s.backend = recognizer.backend;
  s.startedAt = performance.now();
  status(`Ready: ${recognizer.backend}, models loaded in ${Math.round(recognizer.loadMs)} ms, isolated=${crossOriginIsolated}`);
  return s;
}

function show(el: HTMLVideoElement | HTMLImageElement, width: number, height: number): void {
  stage.hidden = false;
  // The box keeps the frame's own shape, so overlay percentages are frame percentages.
  stage.style.aspectRatio = `${width} / ${height}`;
  stage.style.width = `min(100%, calc(70vh * ${width / height}))`;
  if (!el.parentElement) stage.prepend(el);
  el.style.transform = `scale(${digitalZoom})`;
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
  const keep = s.strategy.retained();
  for (const [seq, bitmap] of s.frames) {
    if (keep.has(seq) || seq === s.working) continue;
    bitmap.close();
    s.frames.delete(seq);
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
    s.captured.set(tMs, performance.now());
    if (s.captured.size > 4000) s.captured.delete(s.captured.keys().next().value!);
    s.strategy.capture({ seq, tMs, thumb: thumbnail(zone) });
    freeFrames(s);
  } finally {
    s.capturing = false;
  }
}

function drawBoxes(reads: OcrRead[]): void {
  $<HTMLDivElement>("boxes").replaceChildren(
    ...reads.filter((r) => r.text).map((read) => {
      const d = document.createElement("div");
      d.style.cssText = `left:${10 + read.box.x * 80}%;top:${35 + read.box.y * 30}%;width:${read.box.w * 80}%;height:${read.box.h * 30}%`;
      d.textContent = `${read.text} ${read.confidence.toFixed(2)}`;
      return d;
    }),
  );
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
        if (job.kind !== "detect") drawBoxes(result.reads);
        if (frame && result.reads.some((x) => x.confidence >= s.config.minConfidence && isBibText(x.text))) await keepPicture(s, frame, job.frame.tMs);
        if (s.stopped) return;
      }
      record(s, events);
      s.working = null;
      freeFrames(s);
      showStats(s);
    }
  })().finally(() => (s.pumping = null));
  return s.pumping;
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
  s.endedAt = performance.now();
  showStats(s);
  showComparison(s);
  s.completed = true;
  appendStatus(`Done. ${s.events.filter((e) => registered(s, e.event)).length} passages.`);
  document.body.dataset.done = "true";
  s.recognizer?.stop();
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
    if (tMs < dueMs - 4) return;
    dueMs = Math.max(dueMs + interval, tMs);
    void capture(s, video, tMs)
      .then(() => pump(s))
      .catch((e: Error) => !s.stopped && logError(e.message));
  };
  video.requestVideoFrameCallback(tick);
}

async function startCamera(): Promise<void> {
  const s = await newSession();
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
}

async function startFile(file: File): Promise<void> {
  const s = await newSession();
  const url = URL.createObjectURL(file);
  if (file.type.startsWith("image/")) {
    const img = new Image();
    img.src = url;
    await img.decode();
    if (s.stopped) return URL.revokeObjectURL(url);
    show(img, img.naturalWidth, img.naturalHeight);
    s.source = { kind: "image", name: file.name, width: img.naturalWidth, height: img.naturalHeight };
    const result = await s.recognizer!.run((await grab(img))!);
    if (s.stopped) return;
    URL.revokeObjectURL(url);
    s.samples.push({ atSec: 0, kind: "full", reads: result.reads, detMs: result.detMs, recMs: result.recMs });
    s.endedAt = performance.now();
    s.completed = true;
    drawBoxes(result.reads);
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
$("camera").onclick = () => guard(startCamera);
$("file").onchange = () => {
  const f = $("file").files?.[0];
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
(window as unknown as { visionReport: () => unknown }).visionReport = () => last && exported(last);
