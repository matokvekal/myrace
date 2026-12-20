/** What a Modern race card shows. Status wording and rules are the app's shared ones; nothing is decided here. */
import Images from "@/constants/Images";
import { resolveRaceImage } from "@/utils/resolveRaceImage";
import { effectiveRaceStatus, type RaceStatusKey } from "@/utils/raceStatus";
import { isNotFinished, parseRaceDate } from "@/utils/raceDashboard";
import { STATUS_LABEL } from "@/utils/statusLabels";

export type CardTone = "live" | "warn" | "plain";

interface Source {
  status?: RaceStatusKey;
  date?: string;
  time?: string;
  finalized?: unknown;
}

export type CardStatus = "running" | "notStarted" | "unfinished" | "finished" | "final";

export function raceBadge(race: Source): { tone: CardTone; status: CardStatus; label: string; testId?: string } {
  if (race.finalized) return { tone: "plain", status: "final", label: "Final", testId: "race-final-badge" };
  if (isNotFinished({ status: race.status, finalized: race.finalized, date: race.date, time: race.time }))
    return { tone: "warn", status: "unfinished", label: STATUS_LABEL.unfinished, testId: "race-not-finished-badge" };
  const status = effectiveRaceStatus(race.status, race.date);
  return {
    tone: status === "running" ? "live" : "plain",
    status: status === "upcoming" ? "notStarted" : status,
    label: STATUS_LABEL[status],
  };
}

/** The race's own picture, or null: the stock default is not shown, the card has its own look without a photo. */
export function racePhoto(image: string | null | undefined): string | null {
  const src = resolveRaceImage(image);
  return src === Images.defaultRaceBike ? null : src;
}

/** Day and month for the date plate ("12", "Dec"), or null when the stored date can't be read. */
export function datePlate(date: string | undefined): { day: string; month: string; year: number } | null {
  const t = parseRaceDate(date);
  if (!t) return null;
  const d = new Date(t);
  return { day: String(d.getDate()).padStart(2, "0"), month: d.toLocaleDateString("en-GB", { month: "short" }), year: d.getFullYear() };
}
