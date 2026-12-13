/** Camera view that reads the TV's QR code inside the app (the phone's own camera app works too). */
import React, { useEffect, useRef } from "react";
import { tvTokenFromQr } from "./tvConnect";
import styles from "./connectTv.module.css";

export default function TvQrScanner({ onToken, onError }: { onToken: (token: string) => void; onError: () => void }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const cb = useRef({ onToken, onError });
  cb.current = { onToken, onError };

  useEffect(() => {
    let stopped = false;
    let stream: MediaStream | null = null;
    let timer = 0;
    void (async () => {
      try {
        const [{ default: jsQR }, media] = [await import("jsqr"), await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" }, audio: false })];
        const video = videoRef.current;
        if (stopped || !video) return media.getTracks().forEach((t) => t.stop());
        stream = media;
        video.srcObject = media;
        await video.play();
        const canvas = document.createElement("canvas");
        const scan = () => {
          if (stopped) return;
          const context = canvas.getContext("2d", { willReadFrequently: true });
          if (context && video.videoWidth) {
            canvas.width = video.videoWidth;
            canvas.height = video.videoHeight;
            context.drawImage(video, 0, 0);
            const code = jsQR(context.getImageData(0, 0, canvas.width, canvas.height).data, canvas.width, canvas.height);
            const token = code ? tvTokenFromQr(code.data) : null;
            if (token) return cb.current.onToken(token);
          }
          timer = window.setTimeout(scan, 200);
        };
        scan();
      } catch {
        if (!stopped) cb.current.onError();
      }
    })();
    return () => {
      stopped = true;
      window.clearTimeout(timer);
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  return <video ref={videoRef} className={styles.video} muted playsInline data-testid="tv-scanner" />;
}
