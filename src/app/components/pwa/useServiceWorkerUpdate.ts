import { useCallback, useEffect, useRef, useState } from 'react';

/** How long "Updating…" may take before it counts as failed. */
export const UPDATE_TIMEOUT_MS = 20_000;

/**
 * idle      nothing to show
 * ready     a new version is downloaded and waiting for the user
 * updating  "Update now" was tapped
 * failed    the download or the switch failed: offer a retry
 * reload    another tab switched versions: this page reloads only when the user says so
 */
export type UpdateState = 'idle' | 'ready' | 'updating' | 'failed' | 'reload';

/**
 * Registers the service worker and runs the "prompt to update" flow. Never reloads by itself: this app
 * runs live during races. public/sw.js waits until it gets SKIP_WAITING; the page reloads once, when the
 * new worker takes control after the user asked for it.
 */
export function useServiceWorkerUpdate() {
  const [state, setState] = useState<UpdateState>('idle');
  const registration = useRef<ServiceWorkerRegistration | null>(null);
  const asked = useRef(false);
  const reloaded = useRef(false);
  const timer = useRef<number>();

  const reload = useCallback(() => {
    if (reloaded.current) return;
    reloaded.current = true;
    window.location.reload();
  }, []);

  const fail = useCallback(() => {
    window.clearTimeout(timer.current);
    asked.current = false;
    setState('failed');
  }, []);

  useEffect(() => {
    if (!('serviceWorker' in navigator)) return;

    // In development, never let a service worker cache modules — it serves the
    // old bundle cache-first even through a hard refresh, masking every edit.
    // Tear down any SW a previous prod build (or an earlier dev run) left behind.
    if (import.meta.env.DEV) {
      navigator.serviceWorker.getRegistrations().then((regs) => {
        regs.forEach((r) => r.unregister());
      });
      caches?.keys?.().then((keys) => keys.forEach((k) => caches.delete(k)));
      return;
    }

    const container = navigator.serviceWorker;
    // False on the very first visit: clients.claim() then is not an update.
    let controlled = !!container.controller;

    const track = (worker: ServiceWorker | null) => {
      if (!worker) return;
      worker.addEventListener('statechange', () => {
        // Only an update when a controller already exists — otherwise it is the first install.
        if (worker.state === 'installed' && container.controller) setState((s) => (s === 'updating' ? s : 'ready'));
        // "redundant" before activation = a failed download or install; the running version stays.
        if (worker.state === 'redundant' && container.controller && !registration.current?.waiting) fail();
      });
    };

    container
      .register(`${import.meta.env.BASE_URL}sw.js`)
      .then((reg) => {
        registration.current = reg;
        if (reg.waiting && container.controller) setState('ready');
        track(reg.installing);
        reg.addEventListener('updatefound', () => track(reg.installing));
      })
      .catch((err) => console.warn('Service worker registration failed:', err));

    const onControllerChange = () => {
      if (asked.current) reload();
      else if (controlled) setState('reload');
      controlled = true;
    };
    container.addEventListener('controllerchange', onControllerChange);
    return () => {
      window.clearTimeout(timer.current);
      container.removeEventListener('controllerchange', onControllerChange);
    };
  }, [fail, reload]);

  const applyUpdate = useCallback(async () => {
    if (state === 'reload') return reload();
    asked.current = true;
    setState('updating');
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(fail, UPDATE_TIMEOUT_MS);
    try {
      const reg = registration.current;
      if (!reg) return fail();
      if (!reg.waiting && !reg.installing) await reg.update();
      const incoming = reg.installing;
      if (incoming) {
        await new Promise<void>((done) => {
          const check = () => incoming.state !== 'installing' && done();
          incoming.addEventListener('statechange', check);
          check();
        });
        if (incoming.state === 'redundant') return fail();
      }
      if (reg.waiting) reg.waiting.postMessage({ type: 'SKIP_WAITING' });
      // Nothing waiting: the new version already took over, so a reload is all that is left.
      else reload();
    } catch {
      fail();
    }
  }, [state, fail, reload]);

  const dismiss = useCallback(() => setState('idle'), []);

  return { state, applyUpdate, dismiss };
}
