/**
 * The portable export: one streamed tar (no extra dependency, no size limit of a zip, readable by Python's `tarfile`), and the
 * dataset summary. Labels are derived NOW from the judged crossings, so corrections made after the race are included, while the
 * label the judge originally gave stays beside the current one.
 */
import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import path from "node:path";
import { once } from "node:events";
import type { Writable } from "node:stream";
import { AMBIGUITY_MS, annotationStatus, CAMERA_LIVE_MS, DATASET_SCHEMA, type AnnotationStatus, type CrossingEvent, type Gap, type RaceContext } from "../../../src/shared/collect/dataset.js";
import { cameraDir, framePath, listDirs, listJson, raceDir, readJson, type AnnotationFile, type CameraFile, type FrameFile } from "./storage.js";

interface CameraData { camera: CameraFile; frames: FrameFile[]; annotations: AnnotationFile[]; gaps: Gap[] }

export async function readDataset(race: string): Promise<{ name: string; date: string | null; cameras: CameraData[] }> {
  const head = await readJson<{ name: string; date: string | null }>(path.join(raceDir(race), "race.json"));
  const cameras: CameraData[] = [];
  for (const id of await listDirs(raceDir(race))) {
    const dir = cameraDir(race, id);
    const camera = await readJson<CameraFile>(path.join(dir, "camera.json"));
    if (!camera) continue;
    cameras.push({ camera, frames: await listJson<FrameFile>(path.join(dir, "frames")), annotations: await listJson<AnnotationFile>(path.join(dir, "annotations")), gaps: await listJson<Gap>(path.join(dir, "gaps")) });
  }
  return { name: head?.name ?? "", date: head?.date ?? null, cameras };
}

export interface Label {
  crossing: CrossingEvent; // current
  originalBib: number | null;
  originalLap: number;
  status: AnnotationStatus;
}

/** The current label of every captured crossing. `judged` = all judged crossings of the race as the database has them now. */
export function labels(annotations: AnnotationFile[], judged: CrossingEvent[]): Map<string, Label> {
  const current = new Map(judged.map((c) => [c.crossingId, c]));
  const times = judged.filter((c) => !c.cancelled).map((c) => c.at).sort((a, b) => a - b);
  const near = (at: number) => {
    let lo = 0, hi = times.length;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (times[mid]! < at - AMBIGUITY_MS) lo = mid + 1; else hi = mid; }
    let n = 0;
    for (let i = lo; i < times.length && times[i]! <= at + AMBIGUITY_MS; i++) n++;
    return n;
  };
  return new Map(annotations.map((a) => {
    const crossing = current.get(a.crossing.crossingId) ?? a.crossing;
    const status = annotationStatus({
      cancelled: crossing.cancelled, originalBib: a.crossing.bib, currentBib: crossing.bib, estimated: crossing.estimated, clockSuspect: crossing.clockSuspect,
      neighbours: near(crossing.at) - (crossing.cancelled ? 0 : 1),
    });
    return [crossing.crossingId, { crossing, originalBib: a.crossing.bib, originalLap: a.crossing.lap, status }];
  }));
}

export async function summary(race: string, judged: CrossingEvent[], now = Date.now()) {
  const data = await readDataset(race);
  const all = data.cameras.flatMap((c) => c.annotations);
  const status = [...labels(all, judged).values()].map((l) => l.status);
  const crossingsWith = (reason: AnnotationFile["reason"] | "none") =>
    new Set(all.filter((a) => (reason === "none" ? !a.frames.length : a.reason === reason)).map((a) => a.crossing.crossingId)).size;
  return {
    raceUuid: race, name: data.name, date: data.date,
    cameras: data.cameras.map((c) => ({
      cameraId: c.camera.cameraId, name: c.camera.name, position: c.camera.position, connected: now - Date.parse(c.camera.lastSeenAt) < CAMERA_LIVE_MS,
      pendingUploads: c.camera.stats.pendingUploads ?? 0, lastSeenAt: c.camera.lastSeenAt,
    })),
    crossings: new Set(all.map((a) => a.crossing.crossingId)).size,
    images: data.cameras.reduce((n, c) => n + c.frames.length, 0),
    bytes: data.cameras.reduce((n, c) => n + c.frames.reduce((m, f) => m + f.bytes, 0), 0),
    missedCrossings: crossingsWith("none"),
    partialCrossings: crossingsWith("partial"),
    gaps: data.cameras.reduce((n, c) => n + c.gaps.length, 0),
    ambiguous: status.filter((s) => s === "AMBIGUOUS").length,
    rejected: status.filter((s) => s === "REJECTED").length,
  };
}

// ---- tar -----------------------------------------------------------------------------------------------------------

/** A ustar header. Paths over 100 bytes are split at a "/" into prefix and name. */
export function tarHeader(name: string, size: number, mtimeSec: number): Buffer {
  const h = Buffer.alloc(512);
  let prefix = "", rest = name;
  if (Buffer.byteLength(rest) > 100) {
    let cut = rest.indexOf("/");
    while (cut >= 0 && Buffer.byteLength(rest.slice(cut + 1)) > 100) cut = rest.indexOf("/", cut + 1);
    if (cut < 0 || Buffer.byteLength(rest.slice(0, cut)) > 155) throw new Error("path too long for tar");
    prefix = rest.slice(0, cut);
    rest = rest.slice(cut + 1);
  }
  const octal = (v: number, at: number, len: number) => h.write(v.toString(8).padStart(len - 1, "0") + "\0", at, len, "ascii");
  h.write(rest, 0, 100, "utf8");
  octal(0o600, 100, 8);
  octal(0, 108, 8);
  octal(0, 116, 8);
  octal(size, 124, 12);
  octal(Math.floor(mtimeSec), 136, 12);
  h.write("        ", 148, 8, "ascii");
  h.write("0", 156, 1, "ascii");
  h.write("ustar\0" + "00", 257, 8, "ascii");
  h.write(prefix, 345, 155, "utf8");
  let sum = 0;
  for (const b of h) sum += b;
  h.write(sum.toString(8).padStart(6, "0") + "\0 ", 148, 8, "ascii");
  return h;
}

async function push(out: Writable, chunk: Buffer): Promise<void> {
  if (out.destroyed) throw new Error("download cancelled");
  if (out.write(chunk)) return;
  const waiting = new AbortController(); // or every wait would leave its listeners on the response
  try {
    await Promise.race([once(out, "drain", { signal: waiting.signal }), once(out, "close", { signal: waiting.signal })]);
  } finally {
    waiting.abort();
  }
}
const padding = (size: number) => Buffer.alloc((512 - (size % 512)) % 512);
async function entry(out: Writable, name: string, content: string): Promise<void> {
  const body = Buffer.from(content, "utf8");
  await push(out, tarHeader(name, body.length, Date.now() / 1000));
  await push(out, body);
  await push(out, padding(body.length));
}
const jsonl = (rows: unknown[]) => rows.map((r) => JSON.stringify(r)).join("\n") + (rows.length ? "\n" : "");

export async function writeExport(out: Writable, race: string, judged: CrossingEvent[], context: RaceContext): Promise<void> {
  const data = await readDataset(race);
  const base = `VISION_DATASET/${race}`;
  const label = labels(data.cameras.flatMap((c) => c.annotations), judged);
  const counts: Record<string, number> = {};
  for (const l of label.values()) counts[l.status] = (counts[l.status] ?? 0) + 1;

  await entry(out, `${base}/metadata.json`, JSON.stringify({
    schemaVersion: DATASET_SCHEMA, raceId: race, raceName: data.name, raceDate: data.date, exportedAt: new Date().toISOString(),
    labelSource: "judge-recorded crossings (candidates, not verified ground truth)", crossingStatus: counts,
    // Kept apart on purpose: nothing inferred by software or verified by a person is ever mixed into the first two.
    layers: { raw: "frames, frames.jsonl, gaps.jsonl", judgeLabels: "crossings.jsonl, observations.jsonl, race/", inferred: null, verified: null },
    cameras: data.cameras.map((c) => ({ cameraId: c.camera.cameraId, position: c.camera.position, name: c.camera.name, frames: c.frames.length, crossings: c.annotations.length, gaps: c.gaps.length, stats: c.camera.stats })),
  }, null, 2));

  // Race context for later context-aware identification: eligible riders and every judged passage, captured or not.
  await entry(out, `${base}/race/context.json`, JSON.stringify({ schemaVersion: DATASET_SCHEMA, ...context }, null, 2));
  await entry(out, `${base}/race/crossing-history.jsonl`, jsonl(judged.map((x) => ({
    crossingId: x.crossingId, riderKey: x.riderUuid, bib: x.bib, waveId: x.wave, lapNumber: x.lap, crossingAt: x.at,
    judgeId: x.judgeId, judgeDeviceId: x.judgeDeviceId, estimatedTime: x.estimated, judgeClockSuspect: x.clockSuspect, cancelled: x.cancelled,
  }))));

  for (const c of data.cameras) {
    const dir = `${base}/${c.camera.cameraId}`;
    const frames = new Map(c.frames.map((f) => [f.frameId, f]));
    const byFrame = new Map<string, { crossingId: string; bib: number | null; offsetMs: number; status: AnnotationStatus }[]>();
    for (const a of c.annotations) {
      const l = label.get(a.crossing.crossingId)!;
      for (const ref of a.frames) byFrame.set(ref.frameId, [...(byFrame.get(ref.frameId) ?? []), { crossingId: a.crossing.crossingId, bib: l.crossing.bib, offsetMs: ref.offsetMs, status: l.status }]);
    }
    const candidates = (frameId: string) => [...new Set((byFrame.get(frameId) ?? []).filter((x) => x.status !== "REJECTED" && x.bib !== null).map((x) => x.bib!))];

    const crossingRows = c.annotations.map((a) => {
      const l = label.get(a.crossing.crossingId)!;
      return {
        schemaVersion: DATASET_SCHEMA, raceId: race, cameraId: c.camera.cameraId, crossingId: a.crossing.crossingId,
        riderKey: l.crossing.riderUuid, waveId: l.crossing.wave, lapNumber: l.crossing.lap, bib: l.crossing.bib, originalBib: l.originalBib, originalLapNumber: l.originalLap,
        annotationStatus: l.status, crossingAt: l.crossing.at, judgeId: l.crossing.judgeId, judgeDeviceId: l.crossing.judgeDeviceId,
        estimatedTime: l.crossing.estimated, judgeClockSuspect: l.crossing.clockSuspect, cameraClockOffsetMs: a.clockOffsetMs, cameraClockRttMs: a.clockRttMs,
        framesMissingBefore: a.missingBefore, framesMissingAfter: a.missingAfter, missingReason: a.reason, frames: a.frames,
      };
    });
    const observations = crossingRows.flatMap((row) => row.frames.flatMap((ref) => {
      const f = frames.get(ref.frameId);
      if (!f) return [];
      const { frames: _all, ...crossing } = row;
      return [{
        ...crossing, cameraPosition: c.camera.position, frameId: f.frameId, frameSeq: f.seq, intervalMs: f.intervalMs, file: `frames/${f.frameId}.jpg`, capturedAt: f.capturedAt, offsetMs: ref.offsetMs,
        width: f.width, height: f.height, sha256: f.sha256, candidateBibs: candidates(f.frameId), uploadStatus: "stored",
      }];
    }));
    const frameRows = c.frames.map((f) => ({ schemaVersion: DATASET_SCHEMA, ...f, cameraId: c.camera.cameraId, cameraPosition: c.camera.position, file: `frames/${f.frameId}.jpg`, candidateBibs: candidates(f.frameId), crossings: byFrame.get(f.frameId) ?? [] }));

    const { userId: _user, ...camera } = c.camera;
    await entry(out, `${dir}/camera.json`, JSON.stringify(camera, null, 2));
    await entry(out, `${dir}/annotations/observations.jsonl`, jsonl(observations));
    await entry(out, `${dir}/annotations/crossings.jsonl`, jsonl(crossingRows));
    await entry(out, `${dir}/annotations/frames.jsonl`, jsonl(frameRows));
    await entry(out, `${dir}/annotations/gaps.jsonl`, jsonl(c.gaps));
    for (const f of c.frames) {
      const file = framePath(race, c.camera.cameraId, f.frameId);
      const info = await stat(file).catch(() => null);
      if (!info) continue;
      await push(out, tarHeader(`${dir}/frames/${f.frameId}.jpg`, info.size, f.capturedAt / 1000));
      for await (const chunk of createReadStream(file)) await push(out, chunk as Buffer);
      await push(out, padding(info.size));
    }
  }
  await push(out, Buffer.alloc(1024));
}
