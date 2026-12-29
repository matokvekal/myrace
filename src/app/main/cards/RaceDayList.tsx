import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { dashStatus, parseRaceDate } from "@/utils/raceDashboard";
import { raceBadge } from "../modern/raceCardData";
import RaceDayCard, { type Race } from "./RaceDayCard";
import styles from "./raceDay.module.css";

/** Rows in one column on a phone, two when there is room. */
export function RaceDayRows({ children, testId }: { children: ReactNode; testId?: string }) {
  return (
    <div className={styles.deck} data-testid={testId}>
      <div className={styles.rows}>{children}</div>
    </div>
  );
}

/** The race happening now: running, or else today's race that hasn't started. */
export function currentRaces(active: Race[], now = new Date()): Race[] {
  const running = active.filter((r) => dashStatus(r) === "live" && raceBadge(r).status !== "unfinished");
  if (running.length > 0) return running;
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  return active.filter((r) => raceBadge(r).status === "notStarted" && parseRaceDate(r.date) === today);
}

/** LIVE and upcoming: the current race large at the top, then what's coming, then past races never finished. */
export function RaceDayActive({ races, riderCounts, onToggleFavorite }: { races: Race[]; riderCounts: Record<string, number>; onToggleFavorite: (uuid: string) => void }) {
  const { t } = useTranslation();
  const current = currentRaces(races);
  const rest = races.filter((r) => !current.includes(r));
  const unfinished = rest.filter((r) => raceBadge(r).status === "unfinished");
  const coming = rest.filter((r) => !unfinished.includes(r));
  const card = (race: Race, hero?: boolean) => (
    <RaceDayCard key={race.uuid} race={race} riders={riderCounts[race.uuid] ?? 0} hero={hero} onToggleFavorite={onToggleFavorite} />
  );
  return (
    <div className={styles.deck}>
      {current.map((r) => card(r, true))}
      {coming.length > 0 && (
        <>
          {current.length > 0 && <h3 className={styles.group}>{t("main.comingUp", "Coming up")}</h3>}
          <div className={styles.rows}>{coming.map((r) => card(r))}</div>
        </>
      )}
      {unfinished.length > 0 && (
        <>
          <h3 className={styles.group}>{t("main.status.unfinished", "Not finished")}</h3>
          <div className={styles.rows}>{unfinished.map((r) => card(r))}</div>
        </>
      )}
    </div>
  );
}
