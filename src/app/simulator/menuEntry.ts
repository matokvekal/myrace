/**
 * The ONLY thing the normal app knows about the Training Simulator: how to open it, and how to keep
 * its files available offline. The simulator itself is separate pages (simulator.html).
 */
const base = import.meta.env.BASE_URL;

/** A full page load: the simulator starts in a fresh page, with none of the app's memory. */
export const openSimulator = () => window.location.assign(`${base}simulator.html`);

/**
 * Requests a script or style exactly as the simulator page will (same headers), without running or
 * applying it: a cached answer only matches a later request of the same kind (`Vary: Origin`).
 */
function preload(url: string) {
  const link = document.createElement("link");
  link.rel = url.endsWith(".css") ? "preload" : "modulepreload";
  if (url.endsWith(".css")) link.as = "style";
  link.crossOrigin = "";
  link.href = url;
  document.head.appendChild(link);
}

/**
 * Asks for the simulator's files once, so the service worker has them for a day with no signal.
 * Production builds only; quiet when offline. `version` makes each release re-read the list.
 */
export async function keepSimulatorOffline(version: string): Promise<void> {
  if (!import.meta.env.PROD || !navigator.serviceWorker?.controller || !navigator.onLine) return;
  try {
    const list = await fetch(`${base}simulator-files.json?v=${encodeURIComponent(version)}`);
    if (!list.ok) return;
    for (const file of (await list.json()) as string[]) {
      if (file.endsWith(".html")) await fetch(base + file);
      else preload(base + file);
    }
  } catch {
    /* offline or an old server: the simulator then caches itself when first opened */
  }
}
