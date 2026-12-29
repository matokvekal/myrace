/**
 * "Race day" race card, used by Classic and Modern My Races. Presentation only: favourites, removal and navigation are
 * the same calls the previous cards make, and status wording and rules are the app's shared ones.
 */
import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { Clock3, Heart, Lock, MapPin, Radio, Trash2, TriangleAlert, Users } from "lucide-react";
import type useRaceStore from "@/stores/racesStore";
import { parseRaceDate } from "@/utils/raceDashboard";
import { racePhoto, raceBadge } from "../modern/raceCardData";
import RaceArt, { artKind } from "./RaceArt";
import styles from "./raceDay.module.css";

export type Race = ReturnType<typeof useRaceStore.getState>["races"][number];

interface Props {
  race: Race;
  riders: number;
  /** The race happening now: one large card with an Open button. */
  hero?: boolean;
  onToggleFavorite: (uuid: string) => void;
  /** Given only where a downloaded (view-only) race may be removed. */
  onDelete?: (uuid: string) => void;
}

/** Gallery pictures have a small copy (public/images/thumb); the original is the fallback. */
function pictureSources(image: string | undefined): string[] {
  const src = racePhoto(image);
  if (!src) return [];
  const gallery = image?.match(/^images\/([^/]+)\.\w+$/);
  return gallery ? [`${import.meta.env.BASE_URL}images/thumb/${gallery[1]}.webp`, src] : [src];
}

function Picture({ race, eager }: { race: Race; eager?: boolean }) {
  const sources = pictureSources(race.image);
  // A picture that can't load (offline, removed) gives way to the next one, then to the artwork.
  const [failed, setFailed] = useState(0);
  useEffect(() => setFailed(0), [race.image]);
  const src = sources[failed];
  return (
    <div className={styles.pic}>
      {src ? (
        <img src={src} alt="" loading={eager ? "eager" : "lazy"} decoding="async" onError={() => setFailed((n) => n + 1)} />
      ) : (
        <RaceArt kind={artKind(race)} className={styles.art} />
      )}
    </div>
  );
}

export default function RaceDayCard({ race, riders, hero, onToggleFavorite, onDelete }: Props) {
  const navigate = useNavigate();
  const { t, i18n } = useTranslation();
  // Same two-tap removal as before: tap, then tap again within 3 s.
  const [confirmDelete, setConfirmDelete] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const badge = raceBadge(race);
  const time = parseRaceDate(race.date);
  const day = time ? new Date(time) : null;

  const remove = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!confirmDelete) {
      setConfirmDelete(true);
      timer.current = setTimeout(() => setConfirmDelete(false), 3000);
      return;
    }
    onDelete?.(race.uuid);
  };

  const date = day && (
    <div className={styles.date} aria-hidden="true">
      <span>{day.toLocaleDateString(i18n.language || "en", { month: "short" })}</span>
      <b>{String(day.getDate()).padStart(2, "0")}</b>
      {day.getFullYear() !== new Date().getFullYear() && <small>{day.getFullYear()}</small>}
    </div>
  );
  const status = (
    <span className={styles.status} data-status={badge.status} data-testid={badge.testId}>
      {badge.status === "running" && <Radio aria-hidden="true" />}
      {badge.status === "final" && <Lock aria-hidden="true" />}
      {badge.status === "unfinished" && <TriangleAlert aria-hidden="true" />}
      {t(`main.status.${badge.status}`, badge.label)}
    </span>
  );
  const name = <h3 className={styles.name}><bdi>{race.name}</bdi></h3>;
  const action =
    race.viewOnly && onDelete ? (
      <button type="button" className={styles.action} data-confirm={confirmDelete || undefined} onClick={remove} aria-label={confirmDelete ? "tap again to remove" : "remove downloaded race"}>
        {confirmDelete ? <span>{t("main.removeConfirm", "Remove?")}</span> : <Trash2 aria-hidden="true" />}
      </button>
    ) : (
      <button type="button" className={styles.action} data-fav={race.isFavorite || undefined} onClick={(e) => { e.stopPropagation(); onToggleFavorite(race.uuid); }} aria-label="favorite" aria-pressed={!!race.isFavorite}>
        <Heart aria-hidden="true" fill={race.isFavorite ? "currentColor" : "none"} />
      </button>
    );
  const facts = (
    <div className={styles.facts}>
      {race.time && <span><Clock3 aria-hidden="true" /><bdi>{race.time}</bdi></span>}
      {riders > 0 && <span><Users aria-hidden="true" />{t("main.ridersCount", "{{count}} riders", { count: riders })}</span>}
      {race.raceType && <span className={styles.discipline}>{race.raceType}</span>}
      {race.location && <span className={styles.place}><MapPin aria-hidden="true" /><bdi>{race.location}</bdi></span>}
      {/* A date the badge can't show is written out; otherwise it is there for screen readers only. */}
      {race.date && <span className={day ? styles.srOnly : undefined}><bdi>{race.date}</bdi></span>}
    </div>
  );

  return (
    // The whole card opens the race: a tap on the name or anywhere else bubbles here.
    <article className={hero ? styles.hero : styles.row} data-race={race.uuid} data-status={badge.status} onClick={() => navigate(`/race/${race.uuid}`)}>
      {/* For keyboard and screen readers; its click bubbles to the card. */}
      <button type="button" className={styles.open} aria-label={race.name} />
      {hero ? (
        <>
          <Picture race={race} eager />
          <div className={styles.main}>
            <div className={styles.headline}>
              {date}
              <div className={styles.titles}>{status}{name}</div>
            </div>
            {facts}
            <div className={styles.foot}>
              <span className={styles.openLabel} aria-hidden="true">{t("main.openRace", "Open race")}</span>
              {action}
            </div>
          </div>
        </>
      ) : (
        <>
          <div className={styles.side}>{date}{action}</div>
          <div className={styles.text}>{name}{status}{facts}</div>
          <Picture race={race} />
        </>
      )}
    </article>
  );
}
