/** Rear camera at Full HD / 30 FPS where the device supports it. Needs a secure context (HTTPS or localhost). */
export interface CameraHandle {
  stream: MediaStream;
  /** What the device actually delivered, not what was asked. */
  settings: MediaTrackSettings;
  /** Hardware zoom range, or null when the browser or camera has none. */
  zoom: { min: number; max: number; step: number } | null;
  setZoom(value: number): Promise<void>;
  stop(): void;
}

export async function openRearCamera(): Promise<CameraHandle> {
  if (!navigator.mediaDevices?.getUserMedia) throw new Error("Camera API unavailable (needs HTTPS or localhost)");
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: false,
    video: { facingMode: { ideal: "environment" }, width: { ideal: 1920 }, height: { ideal: 1080 }, frameRate: { ideal: 30 } },
  });
  const track = stream.getVideoTracks()[0]!;
  const caps = (track.getCapabilities?.() ?? {}) as { zoom?: { min: number; max: number; step?: number } };
  return {
    stream,
    settings: track.getSettings(),
    zoom: caps.zoom ? { min: caps.zoom.min, max: caps.zoom.max, step: caps.zoom.step ?? 0.1 } : null,
    setZoom: (value) => track.applyConstraints({ advanced: [{ zoom: value } as MediaTrackConstraintSet] }),
    stop: () => stream.getTracks().forEach((t) => t.stop()),
  };
}

/** Keeps the screen on while scanning; the browser drops the lock whenever the page is hidden, so take it again. */
export function keepAwake(onState: (held: boolean) => void): () => void {
  let lock: WakeLockSentinel | null = null;
  let stopped = false;
  const take = async () => {
    if (stopped || document.visibilityState !== "visible") return;
    try {
      lock = await navigator.wakeLock.request("screen");
      if (stopped) return void lock.release();
      onState(true);
      lock.addEventListener("release", () => onState(false));
    } catch {
      onState(false);
    }
  };
  document.addEventListener("visibilitychange", take);
  void take();
  return () => {
    stopped = true;
    document.removeEventListener("visibilitychange", take);
    void lock?.release();
  };
}
