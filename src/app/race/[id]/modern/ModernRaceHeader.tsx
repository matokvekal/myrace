/** MODERN race header on CREATE: the same race facts as the Classic card, compact. Presentation only. */
import { useTranslation } from "react-i18next";
import { Bike, ExternalLink, MapPin, Route, Timer, User } from "lucide-react";
import type { RaceProps } from "@/types/types";
import { datePlate, raceBadge, racePhoto } from "../../../main/modern/raceCardData";
import { useRaceFacts } from "../../components/raceInfo/useRaceFacts";
import { locationLabel } from "@/utils/locationLabel";
import styles from "./racePage.module.css";
import "../../../main/modern/fonts";

export default function ModernRaceHeader({ race }: { race: RaceProps }) {
  const { t } = useTranslation();
  const facts = useRaceFacts(race);
  const badge = raceBadge(race);
  const plate = datePlate(race.date);
  const photo = racePhoto(race.image);
  return (
    <section className={styles.header} data-testid="modern-race-header">
      <div className={styles.headTop}>
        {plate && (
          <span className={styles.plate} aria-hidden="true">
            <b>{plate.day}</b>
            <small>{plate.month}</small>
          </span>
        )}
        <div className={styles.headMain}>
          <h1 dir="auto">{race.name}</h1>
          <span className={styles.badge} data-status={badge.status}>{badge.label}</span>
        </div>
        {photo && <img className={styles.thumb} src={photo} alt="" />}
      </div>
      <ul className={styles.facts}>
        <li><Timer aria-hidden="true" /> {[race.date, race.time].filter(Boolean).join(" · ")}</li>
        {facts.location && <li dir="auto"><MapPin aria-hidden="true" /> {locationLabel(facts.location, t)}</li>}
        {facts.riders > 0 && <li><Bike aria-hidden="true" /> {t("main.ridersCount", "{{count}} riders", { count: facts.riders })}</li>}
        {(facts.kind || facts.distance) && (
          <li dir="auto"><Route aria-hidden="true" /> {[facts.kind, facts.distance ? `${facts.distance} km` : ""].filter(Boolean).join(" · ")}</li>
        )}
        {facts.manager && <li dir="auto" title={t("race.manager", "Race manager")}><User aria-hidden="true" /> {facts.manager}</li>}
        {facts.rulesUrl && (
          <li>
            <a href={facts.rulesUrl} target="_blank" rel="noopener noreferrer">
              <ExternalLink aria-hidden="true" /> {t("race.rules", "Rules")}
            </a>
          </li>
        )}
      </ul>
    </section>
  );
}
