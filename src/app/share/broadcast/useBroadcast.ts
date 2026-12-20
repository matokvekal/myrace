/**
 * TV broadcast hooks: rows that fit the screen, automatic page rotation, screen wake lock,
 * auto-hiding controls. All pause or clean up with the component; nothing polls the network.
 */
import { useContext, useEffect, useRef, useState } from "react";
import { rowsThatFit } from "./paging";
import { PageDriver } from "./core/PageDriver";

/** Seconds each leaderboard page stays on screen. */
export const PAGE_MS = 10_000;
/** Row height in em of the broadcast font (keep in step with --tv-row in broadcast.module.css). */
export const ROW_EM = 2.75;

/**
 * How many rows of ROW_EM fit in the element's height (re-measured on resize).
 * Returns a callback ref, so a different element (another layout) is measured too.
 */
export function useFitRows(rowEm = ROW_EM, fallback = 12): [(el: HTMLElement | null) => void, number] {
  const [rows, setRows] = useState(fallback);
  const [el, setEl] = useState<HTMLElement | null>(null);
  useEffect(() => {
    if (!el) return;
    const measure = () => {
      const font = parseFloat(getComputedStyle(el).fontSize) || 16;
      const h = el.clientHeight;
      if (h > 0) setRows(rowsThatFit(h, font * rowEm));
    };
    measure();
    if (typeof ResizeObserver === "undefined") {
      window.addEventListener("resize", measure);
      return () => window.removeEventListener("resize", measure);
    }
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [el, rowEm]);
  return [setEl, rows];
}

/**
 * Cycles 0..count-1 every `ms` while the tab is visible; restarts at 0 when `resetKey` changes.
 * In automatic mode (PageDriver) the engine owns the page instead, so all pages air before the scene changes.
 */
export function usePager(count: number, ms = PAGE_MS, resetKey = ""): number {
  const driver = useContext(PageDriver);
  const driven = !!driver;
  const report = driver?.report;
  useEffect(() => {
    if (count > 0) report?.(count, ms);
  }, [report, count, ms]);
  const [page, setPage] = useState(0);
  const countRef = useRef(count);
  countRef.current = count;
  useEffect(() => setPage(0), [resetKey]);
  useEffect(() => {
    if (count <= 1 || driven) return;
    const t = setInterval(() => {
      if (document.visibilityState === "hidden") return;
      setPage((p) => (p + 1) % Math.max(1, countRef.current));
    }, ms);
    return () => clearInterval(t);
  }, [count > 1, ms, resetKey, driven]); // eslint-disable-line react-hooks/exhaustive-deps
  return count > 0 ? Math.min(driver ? driver.page : page, count - 1) : 0;
}

/** Keep the screen awake while the broadcast is shown (where the browser supports it). */
export function useWakeLock(enabled = true) {
  useEffect(() => {
    if (!enabled) return;
    type Sentinel = { release: () => Promise<void> };
    const nav = navigator as Navigator & { wakeLock?: { request: (t: "screen") => Promise<Sentinel> } };
    if (!nav.wakeLock) return;
    let lock: Sentinel | null = null;
    let stopped = false;
    const acquire = async () => {
      if (stopped || document.visibilityState !== "visible") return;
      try {
        lock = await nav.wakeLock!.request("screen");
      } catch {
        lock = null; // not allowed here: the display may dim, nothing else breaks
      }
    };
    const onVis = () => void acquire(); // the browser drops the lock when the tab is hidden
    void acquire();
    document.addEventListener("visibilitychange", onVis);
    return () => {
      stopped = true;
      document.removeEventListener("visibilitychange", onVis);
      void lock?.release().catch(() => undefined);
    };
  }, [enabled]);
}

/** true while the pointer/keyboard was used in the last `ms` (controls + cursor show). */
export function useRecentActivity(ms = 3000): boolean {
  const [active, setActive] = useState(false);
  useEffect(() => {
    let t: ReturnType<typeof setTimeout> | null = null;
    const poke = () => {
      setActive(true);
      if (t) clearTimeout(t);
      t = setTimeout(() => setActive(false), ms);
    };
    window.addEventListener("pointermove", poke);
    window.addEventListener("pointerdown", poke);
    window.addEventListener("keydown", poke);
    return () => {
      if (t) clearTimeout(t);
      window.removeEventListener("pointermove", poke);
      window.removeEventListener("pointerdown", poke);
      window.removeEventListener("keydown", poke);
    };
  }, [ms]);
  return active;
}

/**
 * Tablet-sized TV screen: 1366 px wide or less (wider screens open the TV view by default,
 * SharePage TV_DEFAULT_MIN_WIDTH). Portrait is reported separately for the panel grid.
 */
export const TABLET_MAX_WIDTH = 1366;
const TABLET_QUERY = `(max-width: ${TABLET_MAX_WIDTH}px)`;
const PORTRAIT_QUERY = "(orientation: portrait)";
function useMedia(query: string): boolean {
  const get = () => typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia(query).matches;
  const [matches, setMatches] = useState(get);
  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const mq = window.matchMedia(query);
    const on = () => setMatches(mq.matches);
    on();
    mq.addEventListener?.("change", on);
    return () => mq.removeEventListener?.("change", on);
  }, [query]);
  return matches;
}
export const useTabletTv = () => useMedia(TABLET_QUERY);
export const usePortrait = () => useMedia(PORTRAIT_QUERY);

/** Slow scroll speed of a list that is taller than its box (px per second). */
export const AUTO_SCROLL_PX_S = 24;
/** Pause at the top and at the bottom before moving on (ms). */
export const AUTO_SCROLL_PAUSE_MS = 3_000;

/**
 * Slowly scrolls `el` from top to bottom, pauses, jumps back to the top, pauses, and again —
 * only when its content is taller than the box. Paused while the tab is hidden. Under reduced
 * motion it steps one box height every 8 s instead of gliding.
 */
export function useAutoScroll(el: HTMLElement | null, enabled: boolean) {
  useEffect(() => {
    if (!el || !enabled) return;
    const reduced = typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let raf = 0;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let stopped = false;
    let last = 0;
    let pos = 0;
    el.scrollTop = 0;
    const max = () => el.scrollHeight - el.clientHeight;
    const later = (fn: () => void, ms: number) => {
      timer = setTimeout(fn, ms);
    };
    const restart = () => {
      el.scrollTop = 0;
      pos = 0;
      later(start, AUTO_SCROLL_PAUSE_MS);
    };
    const frame = (t: number) => {
      if (stopped) return;
      if (document.visibilityState === "hidden") {
        last = t;
        raf = requestAnimationFrame(frame);
        return;
      }
      const dt = last ? Math.min(100, t - last) : 0;
      last = t;
      pos = Math.min(max(), pos + (AUTO_SCROLL_PX_S * dt) / 1000);
      el.scrollTop = pos;
      if (pos >= max()) later(restart, AUTO_SCROLL_PAUSE_MS);
      else raf = requestAnimationFrame(frame);
    };
    const step = () => {
      if (stopped) return;
      if (document.visibilityState !== "hidden") el.scrollTop = el.scrollTop >= max() - 1 ? 0 : el.scrollTop + el.clientHeight * 0.8;
      later(step, 8_000);
    };
    const start = () => {
      if (stopped) return;
      if (max() <= 1) return later(start, AUTO_SCROLL_PAUSE_MS); // fits: check again later (data may grow)
      if (reduced) return step();
      last = 0;
      pos = el.scrollTop;
      raf = requestAnimationFrame(frame);
    };
    later(start, AUTO_SCROLL_PAUSE_MS);
    return () => {
      stopped = true;
      cancelAnimationFrame(raf);
      if (timer) clearTimeout(timer);
    };
  }, [el, enabled]);
}
