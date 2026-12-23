/** The rear camera: preview at once, restart when the system takes it away, and one JPEG per call. No video is encoded. */
import { useCallback, useEffect, useRef, useState } from "react";
import type { Shot } from "../client/engine";

export function useCamera(maxWidth: number, quality: number) {
  const video = useRef<HTMLVideoElement>(null);
  const canvas = useRef<HTMLCanvasElement | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let stream: MediaStream | null = null, alive = true;
    setReady(false);
    (async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia) throw new Error("This browser cannot use the camera (https is required)");
        stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: "environment" }, width: { ideal: maxWidth }, height: { ideal: Math.round((maxWidth * 9) / 16) } } });
        if (!alive) return stream.getTracks().forEach((t) => t.stop());
        stream.getVideoTracks()[0]?.addEventListener("ended", () => { if (alive) { setReady(false); setAttempt((n) => n + 1); } });
        const el = video.current!;
        el.srcObject = stream;
        await el.play();
        if (alive) { setError(null); setReady(true); }
      } catch (e) {
        if (alive) setError((e as Error).message || "The camera could not be started");
      }
    })();
    return () => { alive = false; stream?.getTracks().forEach((t) => t.stop()); };
  }, [maxWidth, attempt]);

  // Coming back to the app: some phones return a frozen or ended stream.
  useEffect(() => {
    const check = () => {
      if (document.visibilityState !== "visible") return;
      const el = video.current;
      const track = (el?.srcObject as MediaStream | null)?.getVideoTracks()[0];
      if (!track || track.readyState !== "live") setAttempt((n) => n + 1);
      else void el!.play().catch(() => setAttempt((n) => n + 1));
    };
    document.addEventListener("visibilitychange", check);
    return () => document.removeEventListener("visibilitychange", check);
  }, []);

  const shoot = useCallback(async (): Promise<Shot | null> => {
    const el = video.current;
    const track = (el?.srcObject as MediaStream | null)?.getVideoTracks()[0];
    // A paused or muted stream still "draws": the last picture again, which is not a capture.
    if (!el || el.paused || !track || track.readyState !== "live" || track.muted || !el.videoWidth) return null;
    const k = Math.min(1, maxWidth / Math.max(el.videoWidth, el.videoHeight));
    const w = Math.round(el.videoWidth * k), h = Math.round(el.videoHeight * k);
    const c = (canvas.current ??= document.createElement("canvas"));
    if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
    c.getContext("2d")!.drawImage(el, 0, 0, w, h);
    const blob = await new Promise<Blob | null>((resolve) => c.toBlob(resolve, "image/jpeg", quality));
    return blob ? { blob, w, h } : null;
  }, [maxWidth, quality]);

  return { video, ready, error, shoot, retry: () => setAttempt((n) => n + 1) };
}
