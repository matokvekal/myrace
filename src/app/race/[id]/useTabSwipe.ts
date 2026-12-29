/**
 * Swipe between the race tabs (touch only). It never takes a gesture that means something else: form fields, the map,
 * sideways scrollers, dialogs, and any screen with unsaved edits (`data-editing`) keep their own behaviour.
 */
import { useRef, useState, type TouchEvent } from "react";

export const SWIPE_MIN_PX = 60;
const OWN_GESTURE = 'input, select, textarea, [contenteditable="true"], [role="dialog"], [role="slider"], [data-noswipe], .leaflet-container';

function scrollsSideways(el: Element, stop: Element): boolean {
  for (let node: Element | null = el; node && node !== stop; node = node.parentElement) {
    const style = getComputedStyle(node);
    if (style.position === "fixed") return true; // an overlay above the tab, not the tab
    if (node.scrollWidth > node.clientWidth + 1 && /auto|scroll/.test(style.overflowX)) return true;
  }
  return false;
}

export default function useTabSwipe<T extends string>(tabs: readonly T[], active: T, select: (tab: T) => void) {
  const start = useRef<{ x: number; y: number } | null>(null);
  /** Which way the last swipe moved, for the slide-in; cleared when the animation ends. */
  const [slide, setSlide] = useState<"next" | "prev" | undefined>();

  const onTouchStart = (e: TouchEvent<HTMLElement>) => {
    start.current = null;
    const target = e.target as Element;
    const box = e.currentTarget;
    // React also delivers touches from portals (modals); those are not inside the tab.
    if (e.touches.length !== 1 || !box.contains(target)) return;
    if (target.closest(OWN_GESTURE) || scrollsSideways(target, box) || box.matches("[data-editing]") || box.querySelector("[data-editing]")) return;
    start.current = { x: e.touches[0].clientX, y: e.touches[0].clientY };
  };

  const onTouchEnd = (e: TouchEvent<HTMLElement>) => {
    const from = start.current;
    start.current = null;
    const to = e.changedTouches[0];
    if (!from || !to) return;
    const dx = to.clientX - from.x;
    const dy = to.clientY - from.y;
    if (Math.abs(dx) < SWIPE_MIN_PX || Math.abs(dx) <= Math.abs(dy) * 1.5) return;
    const forward = document.documentElement.dir === "rtl" ? dx > 0 : dx < 0;
    const next = tabs[tabs.indexOf(active) + (forward ? 1 : -1)];
    if (!next) return;
    setSlide(forward ? "next" : "prev");
    select(next);
  };

  return {
    slide,
    handlers: { onTouchStart, onTouchEnd, onTouchCancel: () => { start.current = null; }, onAnimationEnd: (e: { target: EventTarget; currentTarget: EventTarget }) => { if (e.target === e.currentTarget) setSlide(undefined); } },
  };
}
