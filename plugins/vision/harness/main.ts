/**
 * Test harness: image, recorded video and live camera go through the SAME pipeline
 * (zone crop -> worker -> tracker). It records nothing in any race.
 */
import { buildBibIndex } from "../../../src/app/race/[id]/heat/[heatId]/rapidEntry/bibIndex";
import { keepAwake, openRearCamera, type CameraHandle } from "../camera/cameraSource";
import { zoneRect } from "../camera/zone";
import { clearEvidence, countEvidence, saveEvidence } from "../evidence/evidenceStore";
import { isBibText, type FrameResult } from "../recognition/engine";
import { MODEL_SETS, type ModelSetId } from "../recognition/models";
import { DEFAULT_TRACKER, PassageTracker, type TrackerEvent } from "../tracking/passageTracker";
import { startRecognizer, type Recognizer } from "../workers/recognizer";
import { compareToManifest, type Manifest } from "./compare";

const $ = <T extends HTMLElement = HTMLInputElement>(id: string) => document.getElementById(id) as unknown as T;
const stage = $<HTMLDivElement>("stage");
for (const [id, set] of Object.entries(MODEL_SETS)) $<HTMLSelectElement>("models").add(new Option(set.label, id));

interface Session {
  stopped: boolean;
  recognizer: Recognizer | null;
  tracker: PassageTracker;
  /** A live camera has no clock in common with whatever it films. */
  live: boolean;
  /** Recent frames that held a number, by tracker time: the source of evidence pictures. */
  frames: Map<number, Blob>;
  atSec(ms: number): number;
  cleanup: (() => void)[];
  stop(): void;
}
let session: Session | null = null;
let manifest: Manifest | null = null;
let events: (TrackerEvent & { atSec: number; match?: string })[] = [];
let samples: (FrameResult & { atSec: number })[] = [];
let dropped = 0;
let startedAt = 0;
let digitalZoom = 1;
let liveRun = false;
let camera: CameraHandle | null = null;

const status = (text: string) => ($<HTMLPreElement>("status").textContent = text);
const appendStatus = (text: string) => status(`${$<HTMLPreElement>("status").textContent}\n${text}`);
const startList = () => new Set($("startList").value.split(/[^0-9]+/).filter(isBibText));

function logError(message: string): void {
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

function stop(): void {
  session?.stop();
  session = null;
}

async function newSession(): Promise<Session> {
  stop();
  events = [];
  samples = [];
  dropped = 0;
  delete document.body.dataset.done;
  $<HTMLOListElement>("log").querySelectorAll("img").forEach((i) => URL.revokeObjectURL(i.src));
  $<HTMLOListElement>("log").replaceChildren();
  $<HTMLOutputElement>("lastBib").textContent = "-";
  $<HTMLSpanElement>("lastInfo").textContent = "no BIB recognised yet";
  digitalZoom = 1;
  $("zoom").value = "1";
  liveRun = false;
  $<HTMLPreElement>("compare").hidden = true;
  const cleanup: (() => void)[] = [];
  const s: Session = {
    stopped: false,
    recognizer: null,
    live: false,
    frames: new Map(),
    atSec: (ms) => ms / 1000,
    cleanup,
    tracker: new PassageTracker({ ...DEFAULT_TRACKER, minReads: Number($("reads").value), minConfidence: Number($("conf").value), startList: startList() }),
    stop() {
      s.stopped = true;
      s.recognizer?.stop();
      cleanup.forEach((c) => c());
      stage.querySelectorAll("video, img").forEach((e) => e.remove());
      $<HTMLDivElement>("boxes").replaceChildren();
    },
  };
  session = s;
  status("Loading models...");
  const recognizer = await startRecognizer({
    assetsUrl: new URL(import.meta.env.BASE_URL, location.href).href,
    modelSet: $<HTMLSelectElement>("models").value as ModelSetId,
    backend: $<HTMLSelectElement>("backend").value as "auto" | "wasm" | "webgpu",
    detMaxSide: Number($<HTMLSelectElement>("side").value),
    maxBoxes: 12,
  });
  if (s.stopped) {
    recognizer.stop();
    throw new Error("cancelled");
  }
  s.recognizer = recognizer;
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

function record(s: Session, list: TrackerEvent[]): void {
  const atSec = s.atSec;
  const bibs = startList();
  const index = buildBibIndex(bibs); // the core's own bib matcher, not a copy
  for (const e of list) {
    const at = atSec(e.kind === "passage" ? e.lineMs : e.firstSeenMs);
    const match = e.kind === "passage" && bibs.size ? index.classify(e.bib) : undefined;
    events.push({ ...e, atSec: at, match });
    const li = document.createElement("li");
    li.className = e.kind;
    li.textContent =
      e.kind === "passage"
        ? `${at.toFixed(2)}s  BIB ${e.bib}  conf ${e.confidence.toFixed(2)}  reads ${e.reads}${match ? `  [${match === "none" || match === "prefix" ? "not in start list" : match}]` : ""}${e.repeat ? "  (repeat)" : ""}`
        : `${at.toFixed(2)}s  not confirmed: ${e.reason} (${e.candidates.map((c) => `${c.text}x${c.reads}`).join(", ")})`;
    $<HTMLOListElement>("log").prepend(li);
    if (e.kind === "passage") {
      $<HTMLOutputElement>("lastBib").textContent = e.bib;
      $<HTMLSpanElement>("lastInfo").textContent = `confidence ${(e.confidence * 100).toFixed(0)}%, ${e.reads} reads${e.repeat ? ", repeat" : ""}`;
    }
    const frame = s.frames.get(e.kind === "passage" ? e.lineMs : e.firstSeenMs);
    if (!frame) continue;
    const img = document.createElement("img");
    img.src = URL.createObjectURL(frame);
    img.alt = "evidence";
    img.onclick = () => img.classList.toggle("big");
    li.append(img);
    saveEvidence({ eventId: e.eventId, bib: e.kind === "passage" ? e.bib : null, atSec: at, savedAt: Date.now(), frame }).then(
      showEvidenceCount,
      (error: Error) => logError(`Evidence not saved: ${error.message}`),
    );
  }
}

/** One frame: crop the zone only, recognize, track. */
async function processFrame(s: Session, source: HTMLVideoElement | HTMLImageElement, nowMs: number): Promise<FrameResult | null> {
  const atSec = s.atSec;
  const vw = source instanceof HTMLVideoElement ? source.videoWidth : source.naturalWidth;
  const vh = source instanceof HTMLVideoElement ? source.videoHeight : source.naturalHeight;
  // Hardware zoom already changes the frame; only digital zoom changes the crop.
  const r = zoneRect(vw, vh, camera?.zoom ? 1 : digitalZoom);
  if (!r.w || !r.h) return null;
  const zone = await createImageBitmap(source, r.x, r.y, r.w, r.h);
  // Copied before the bitmap is handed to the worker; encoded only if the frame turns out to matter.
  const scale = Math.min(1, 960 / r.w);
  const copy = new OffscreenCanvas(Math.round(r.w * scale), Math.round(r.h * scale));
  copy.getContext("2d")!.drawImage(zone, 0, 0, copy.width, copy.height);
  const result = await s.recognizer!.recognize(zone);
  if (s.stopped) return null;
  const minConfidence = Number($("conf").value);
  if (result.reads.some((x) => x.confidence >= minConfidence && isBibText(x.text))) {
    s.frames.set(nowMs, await copy.convertToBlob({ type: "image/jpeg", quality: 0.8 }));
    for (const at of s.frames.keys()) if (nowMs - at > 30_000) s.frames.delete(at);
  }
  samples.push({ ...result, atSec: atSec(nowMs) });
  if (samples.length > 5000) samples.shift();
  $<HTMLDivElement>("boxes").replaceChildren(
    ...result.reads.map((read) => {
      const d = document.createElement("div");
      d.style.cssText = `left:${10 + read.box.x * 80}%;top:${35 + read.box.y * 30}%;width:${read.box.w * 80}%;height:${read.box.h * 30}%`;
      d.textContent = `${read.text} ${read.confidence.toFixed(2)}`;
      return d;
    }),
  );
  record(s, s.tracker.update(result.reads, nowMs));
  return result;
}

const confirmDelays = () => events.flatMap((e) => (e.kind === "passage" ? [e.confirmedMs - e.firstSeenMs] : []));

function report() {
  const q = (list: number[], p: number) => (list.length ? Math.round([...list].sort((a, b) => a - b)[Math.min(list.length - 1, Math.floor(list.length * p))]!) : 0);
  const total = samples.map((x) => x.detMs + x.recMs);
  const seconds = (performance.now() - startedAt) / 1000;
  return {
    device: navigator.userAgent,
    backend: session?.recognizer?.backend,
    models: $<HTMLSelectElement>("models").value,
    detMaxSide: Number($<HTMLSelectElement>("side").value),
    frames: samples.length,
    dropped,
    ocrFps: seconds > 0 ? Number((samples.length / seconds).toFixed(1)) : 0,
    frameMsMedian: q(total, 0.5),
    frameMsP95: q(total, 0.95),
    detMsMedian: q(samples.map((x) => x.detMs), 0.5),
    recMsMedian: q(samples.map((x) => x.recMs), 0.5),
    // Video time from the first read of a plate to its confirmation.
    confirmMsMedian: q(confirmDelays(), 0.5),
    confirmMsP95: q(confirmDelays(), 0.95),
    passages: events.filter((e) => e.kind === "passage").length,
    repeats: events.filter((e) => e.kind === "passage" && e.repeat).length,
    unconfirmed: events.filter((e) => e.kind === "unconfirmed").length,
    // Main thread only; the models live in the worker and are not included.
    heapMB: Math.round(((performance as { memory?: { usedJSHeapSize: number } }).memory?.usedJSHeapSize ?? 0) / 1e6),
  };
}

function showStats(): void {
  const r = report();
  $<HTMLPreElement>("stats").textContent = `frames ${r.frames} | dropped ${r.dropped} | OCR ${r.ocrFps} fps | frame median ${r.frameMsMedian} ms, p95 ${r.frameMsP95} ms (det ${r.detMsMedian} / rec ${r.recMsMedian})\npassages ${r.passages} | repeats ${r.repeats} | unconfirmed ${r.unconfirmed} | confirm delay median ${r.confirmMsMedian} ms, p95 ${r.confirmMsP95} ms`;
}

function showComparison(): void {
  if (!manifest) return;
  const seen = events.flatMap((e) => (e.kind === "passage" && !e.repeat ? [{ bib: e.bib, atSec: e.atSec }] : []));
  const c = compareToManifest(manifest, seen, liveRun ? Infinity : 1);
  const pct = (v: number | null) => (v === null ? "-" : `${Math.round(v * 100)}%`);
  const el = $<HTMLPreElement>("compare");
  el.hidden = false;
  el.textContent = `${liveRun ? "Camera run: matched by number only, not by time\n" : ""}precision ${pct(c.precision)} | recall ${pct(c.recall)}\nExpected ${manifest.passages.length}: matched ${c.matched.length}, missed ${c.missed.map((m) => m.bib).join(",") || "none"}, unexpected ${c.unexpected.map((u) => `${u.bib}@${u.atSec.toFixed(1)}s`).join(",") || "none"}`;
}

/** Live camera and real-time replay: frames that arrive while OCR is busy are dropped, never queued. */
function runLive(s: Session, video: HTMLVideoElement, clockMs: () => number): void {
  let last = -Infinity;
  let inFlight = false;
  let failures = 0;
  const tick = () => {
    if (s.stopped || video.ended) return;
    video.requestVideoFrameCallback(tick);
    const now = clockMs();
    if (now - last < 1000 / Number($("fps").value)) return;
    if (inFlight || s.recognizer!.busy) return void dropped++;
    last = now;
    inFlight = true;
    processFrame(s, video, now).finally(() => (inFlight = false)).then(
      () => {
        failures = 0;
        showStats();
      },
      (e: Error) => {
        if (s.stopped) return;
        status(`Recognition failed: ${e.message}`);
        logError(`Recognition failed: ${e.message}`);
        if (++failures >= 5) {
          status(`Recognition stopped after ${failures} failures: ${e.message}`);
          s.stop();
        }
      },
    );
  };
  video.requestVideoFrameCallback(tick);
}

async function startCamera(): Promise<void> {
  const s = await newSession();
  const opened = await openRearCamera();
  if (s.stopped) return opened.stop();
  camera = opened;
  s.cleanup.push(() => {
    opened.stop();
    camera = null;
  });
  const video = Object.assign(document.createElement("video"), { muted: true, playsInline: true, autoplay: true, srcObject: opened.stream });
  await video.play();
  digitalZoom = 1;
  const zoom = $("zoom");
  Object.assign(zoom, opened.zoom ? { min: String(opened.zoom.min), max: String(opened.zoom.max), step: String(opened.zoom.step), value: String(opened.zoom.min) } : { min: "1", max: "4", step: "0.1", value: "1" });
  $<HTMLSpanElement>("zoomKind").textContent = opened.zoom ? "camera zoom" : "digital (adds no resolution)";
  show(video, video.videoWidth, video.videoHeight);
  video.addEventListener("resize", () => show(video, video.videoWidth, video.videoHeight)); // rotation
  s.cleanup.push(keepAwake((held) => appendStatus(held ? "Screen wake lock held" : "Screen wake lock NOT held")));
  appendStatus(`Camera ${video.videoWidth}x${video.videoHeight} @ ${opened.settings.frameRate ?? "?"} fps`);
  startedAt = performance.now();
  const origin = startedAt;
  s.live = liveRun = true;
  s.atSec = (ms) => (ms - origin) / 1000;
  runLive(s, video, () => performance.now());
}

async function startFile(file: File): Promise<void> {
  const s = await newSession();
  const url = URL.createObjectURL(file);
  s.cleanup.push(() => URL.revokeObjectURL(url));
  if (file.type.startsWith("image/")) {
    const img = new Image();
    img.src = url;
    await img.decode();
    show(img, img.naturalWidth, img.naturalHeight);
    startedAt = performance.now();
    const result = await processFrame(s, img, 0);
    showStats();
    // One still picture has no temporal verification: report the raw candidates.
    appendStatus(`Image reads: ${result?.reads.map((r) => `${r.text} (${r.confidence.toFixed(2)})${isBibText(r.text) ? "" : " - not a number"}`).join(", ") || "none"}`);
    document.body.dataset.done = "true";
    return;
  }
  const video = Object.assign(document.createElement("video"), { muted: true, playsInline: true, preload: "auto", src: url });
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
  show(video, video.videoWidth, video.videoHeight);
  startedAt = performance.now();
  const done = () => {
    record(s, s.tracker.flush(video.duration * 1000));
    showComparison();
    appendStatus(`Video done. ${events.filter((e) => e.kind === "passage").length} passages.`);
    document.body.dataset.done = "true";
  };
  if ($("stepped").checked) {
    // Repeatable: every step of 1/fps is processed, nothing is dropped.
    const step = 1 / Number($("fps").value);
    for (let t = step / 2; t < video.duration && !s.stopped; t += step) {
      await new Promise((resolve) => {
        video.onseeked = resolve;
        video.currentTime = t;
      });
      await processFrame(s, video, t * 1000);
      showStats();
    }
    if (!s.stopped) done();
  } else {
    // Times come from the video clock, so the manifest matches in both modes.
    video.onended = done;
    await video.play();
    runLive(s, video, () => video.currentTime * 1000);
  }
}

const guard = (p: Promise<unknown>) =>
  p.catch((e: Error) => {
    if (e.message === "cancelled") return;
    status(`Error: ${e.message}`);
    logError(e.message);
  });
window.addEventListener("error", (e) => logError(e.message));
window.addEventListener("unhandledrejection", (e) => logError(String(e.reason?.message ?? e.reason)));
$("clearEvidence").onclick = () => void clearEvidence().then(showEvidenceCount);
void showEvidenceCount();
$("camera").onclick = () => void guard(startCamera());
$("file").onchange = () => {
  const f = $("file").files?.[0];
  if (f) void guard(startFile(f));
  $("file").value = "";
};
$("stop").onclick = () => {
  if (session) record(session, session.tracker.flush(session.live ? performance.now() : Number.MAX_SAFE_INTEGER));
  showComparison();
  stop();
  status("Stopped.");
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
    manifest = JSON.parse(await $("manifest").files![0]!.text()) as Manifest;
    showComparison();
  } catch {
    status("The expected-passages file is not valid JSON.");
  }
};
$("export").onclick = () => {
  const blob = new Blob([JSON.stringify({ at: new Date().toISOString(), ...report(), events }, null, 2)], { type: "application/json" });
  const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(blob), download: `vision-report-${Date.now()}.json` });
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
};
(window as unknown as { visionReport: () => unknown }).visionReport = () => ({ ...report(), events, reads: samples.map((x) => ({ atSec: x.atSec, reads: x.reads })) });
