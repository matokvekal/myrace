import { removalLabel } from "../../shared/race/classification/labels";
import type { RemovalRule } from "../../shared/race/classification/types";
import { STATUS_LABEL } from "./statusLabels";

export type CategoryChipStatus = "upcoming" | "running" | "finished" | null | undefined;

export interface StatusChipInfo {
  label: string;
  color: string;
}

/**
 * Inline style for a status chip: SOLID status colour, with dark or white ink chosen by the
 * colour's luminance (WCAG crossover 0.179, as the Live rider cards). Readable on any
 * background — dark wave headers and light cards alike. (The old 12% tint with coloured
 * text vanished on dark headers and was faint on light ones.)
 */
export function statusChipStyle(color: string): { background: string; color: string } {
  const hex = /^#?([0-9a-f]{6})$/i.exec(color.trim())?.[1];
  if (!hex) return { background: color, color: "#0f1b2b" };
  const lin = (i: number) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  const luminance = 0.2126 * lin(0) + 0.7152 * lin(2) + 0.0722 * lin(4);
  return { background: color, color: luminance > 0.179 ? "#0f1b2b" : "#ffffff" };
}

/** Wave/category progress chip: not started / running / finished */
export function getCategoryStatusInfo(status: CategoryChipStatus): StatusChipInfo {
  switch (status) {
    case "running":
      return { label: STATUS_LABEL.running, color: "#3edda4" };
    case "finished":
      return { label: STATUS_LABEL.finished, color: "#8a8fa3" };
    default:
      return { label: STATUS_LABEL.upcoming, color: "#63a6fc" };
  }
}

/** Aggregate several categories' statuses into one wave-level chip */
export function getWaveStatusInfo(categoryStatuses: CategoryChipStatus[]): StatusChipInfo {
  if (categoryStatuses.length === 0) return getCategoryStatusInfo("upcoming");
  if (categoryStatuses.every((s) => s === "finished")) return getCategoryStatusInfo("finished");
  if (categoryStatuses.some((s) => s === "running")) return getCategoryStatusInfo("running");
  // Some categories finished, none running, rest never started: the wave is
  // partly done — never call it "Not Started" once races have been run.
  if (categoryStatuses.some((s) => s === "finished"))
    return { label: "PARTLY FINISHED", color: "#ffc107" };
  return getCategoryStatusInfo("upcoming");
}

/** Rider progress chip: not started / running / finish / DNF / DNS / DSQ */
export function getRiderStatusInfo(rider: { status?: string | null; raceStatus?: string | null; removedRule?: RemovalRule | null; lapsCounter?: number | null; totalLaps?: number | null }): StatusChipInfo {
  if (rider.status === "DNF") return { label: "DNF", color: "#ff7830" };
  if (rider.status === "DNS") return { label: "DNS", color: "#e05585" };
  if (rider.status === "DSQ") return { label: "DSQ", color: "#8250c8" };
  // UCI removal (80% / LAPPED): classified, so not a DNF-style chip; shows the rule and the laps down.
  if (rider.removedRule) return { label: removalLabel(rider, rider.totalLaps) ?? "Removed", color: "#e0a030" };
  if (rider.raceStatus === "finished") return { label: "Finish", color: "#3edda4" };
  if (rider.raceStatus === "running") return { label: "Running", color: "#63a6fc" };
  return { label: "Not Started", color: "#9aa5b8" };
}
