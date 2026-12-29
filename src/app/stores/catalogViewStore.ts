import { create } from "zustand";

/**
 * How My Races is laid out, per account on this device. Presentation only: it holds no race data.
 * Anything missing or unreadable falls back to the default (the vertical list, newest first).
 */
export const CATALOG_MODES = ["all", "year", "month", "discipline", "name"] as const;
export type CatalogMode = (typeof CATALOG_MODES)[number];
export type CatalogSort = "newest" | "oldest";
export type CatalogView = { mode: CatalogMode; sort: CatalogSort };

export const DEFAULT_CATALOG_VIEW: CatalogView = { mode: "all", sort: "newest" };
export const catalogViewKey = (userId: string | null | undefined) => `commissaire.catalogView.v1.${userId || "guest"}`;

function read(key: string): CatalogView {
  try {
    const v = JSON.parse(localStorage.getItem(key) ?? "{}") as Partial<CatalogView>;
    return {
      mode: CATALOG_MODES.includes(v.mode as CatalogMode) ? (v.mode as CatalogMode) : "all",
      sort: v.sort === "oldest" ? "oldest" : "newest",
    };
  } catch {
    return DEFAULT_CATALOG_VIEW;
  }
}

export const useCatalogView = create<CatalogView & { key: string; load: (userId?: string | null) => void; change: (v: Partial<CatalogView>) => void }>()((set, get) => ({
  ...read(catalogViewKey(null)),
  key: catalogViewKey(null),
  load: (userId) => {
    const key = catalogViewKey(userId);
    set({ key, ...read(key) });
  },
  change: (v) => {
    const next = { mode: get().mode, sort: get().sort, ...v };
    set(next);
    try {
      localStorage.setItem(get().key, JSON.stringify({ mode: next.mode, sort: next.sort }));
    } catch {
      /* full or blocked storage: the choice lasts until the app closes */
    }
  },
}));
