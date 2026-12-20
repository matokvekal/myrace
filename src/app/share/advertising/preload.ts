import type { Creative } from "./types";

/**
 * Asset preloading for commercial breaks: an ad airs only once its media is ready, so the screen never shows a
 * half-loaded image or a black video. Resolves true when ready, false on error or timeout (the break is skipped).
 */
export type Preloader = (c: Creative, timeoutMs: number) => Promise<boolean>;

export const preloadCreative: Preloader = (c, timeoutMs) =>
  new Promise<boolean>((resolve) => {
    if (!c.src || c.kind === "text" || typeof window === "undefined") return resolve(true);
    let done = false;
    const finish = (ok: boolean) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      resolve(ok);
    };
    const timer = setTimeout(() => finish(false), timeoutMs);
    if (c.kind === "video") {
      const v = document.createElement("video");
      v.muted = true;
      v.preload = "auto";
      v.oncanplaythrough = () => finish(true);
      v.onerror = () => finish(false);
      v.src = c.src;
      v.load();
    } else {
      const img = new Image();
      img.onload = () => finish(true);
      img.onerror = () => finish(false);
      img.src = c.src;
    }
  });
