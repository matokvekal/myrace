/**
 * The clean start list handed to riders / organizers: bib, name, category, wave and
 * scheduled start time, nothing else. Waves and times come from the same schedule the
 * app shows (buildSchedule).
 */
import type { CategoryProps, RiderProps } from "@/types/types";
import { buildSchedule, DEFAULT_WAVE_GAP_MINUTES, normalizeTime } from "../race/[id]/schedule/Schedule";
import type { TableDoc } from "./shareTable";

export const categoryLabel = (name: string, sub?: string | null) => (sub ? `${name} ${sub}` : name);

/** Wave and scheduled start per category label. */
export function categorySlots(categories: CategoryProps[]): Map<string, { wave: number; time: string }> {
  const slots = new Map<string, { wave: number; time: string }>();
  buildSchedule(categories, DEFAULT_WAVE_GAP_MINUTES).forEach((starts, wave) =>
    starts.forEach((cats, time) =>
      cats.forEach((c) => slots.set(categoryLabel(c.name, c.subCategory), { wave, time: time === "TBD" ? "" : normalizeTime(time) ?? time }))));
  return slots;
}

export function riderListDoc(
  raceName: string,
  riders: RiderProps[],
  categories: CategoryProps[],
  t: (key: string, fallback: string) => string,
): TableDoc {
  const slots = categorySlots(categories);
  const ignored = new Set(categories.filter((c) => c.ignored).map((c) => categoryLabel(c.name, c.subCategory)));
  const rows = riders
    .map((r) => {
      const category = categoryLabel(r.category, r.subCategory);
      const slot = slots.get(category);
      return { bib: r.bibNumber, name: `${r.lastName ?? ""} ${r.firstName ?? ""}`.trim(), category, wave: slot?.wave, time: slot?.time ?? "" };
    })
    .filter((r) => !ignored.has(r.category))
    .sort((a, b) => (a.wave ?? 1e9) - (b.wave ?? 1e9) || a.time.localeCompare(b.time) || a.category.localeCompare(b.category) || (a.bib ?? 0) - (b.bib ?? 0));
  const title = raceName || t("riderList.title", "Rider list");
  return {
    fileName: `${title} - ${t("riderList.title", "Rider list")}`,
    title,
    sections: [{
      columns: [t("riderList.bib", "Bib"), t("riderList.name", "Name"), t("riderList.category", "Category"), t("riderList.wave", "Wave"), t("riderList.start", "Start time")],
      rows: rows.map((r) => [r.bib || "", r.name, r.category, r.wave ?? "", r.time]),
    }],
  };
}
