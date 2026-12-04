/**
 * The Modern screens are a separate download. They are fetched as soon as My Races opens (whatever the chosen
 * design), so the service worker has them and switching works offline. If they can't be fetched, Classic stays.
 */
import { useEffect, useState } from "react";

type Views = {
  Header: typeof import("./modern/ModernHeader").default;
  Home: typeof import("./modern/ModernHome").default;
};

let loaded: Views | null = null;
let pending: Promise<Views> | null = null;

function load(): Promise<Views> {
  pending ??= Promise.all([import("./modern/ModernHeader"), import("./modern/ModernHome")])
    .then(([header, home]) => {
      loaded = { Header: header.default, Home: home.default };
      // Fonts are fetched on first use otherwise, which may be offline.
      const faces = [['700 16px "Barlow Condensed"', "A"], ['600 16px "Inter Variable"', "A"], ['600 16px "Heebo Variable"', "א"]];
      for (const [font, sample] of faces) void document.fonts?.load(font, sample).catch(() => {});
      return loaded;
    })
    .catch((error) => {
      pending = null;
      throw error;
    });
  return pending;
}

/** `wanted` = Modern is selected. `views` is null while loading; `failed` means show Classic instead. */
export function useModernViews(wanted: boolean): { views: Views | null; failed: boolean } {
  const [views, setViews] = useState<Views | null>(loaded);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (views) return;
    let alive = true;
    setFailed(false);
    load().then(
      (v) => alive && setViews(() => v),
      () => alive && setFailed(true),
    );
    return () => {
      alive = false;
    };
    // Choosing Modern again retries.
  }, [wanted, views]);

  return { views, failed };
}
