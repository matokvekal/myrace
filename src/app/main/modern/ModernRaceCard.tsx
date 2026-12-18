import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { ChevronRight, Heart, Lock, Trash2 } from "lucide-react";
import type useRaceStore from "@/stores/racesStore";
import { datePlate, racePhoto, raceBadge } from "./raceCardData";
import styles from "./card.module.css";

type Race = ReturnType<typeof useRaceStore.getState>["races"][number];

interface Props {
  race: Race;
  riders: number;
  /** "card": LIVE and upcoming. "row": the compact form for past races and lists. Same design. */
  variant: "card" | "row";
  onToggleFavorite: (uuid: string) => void;
  /** Given only where a downloaded (view-only) race may be removed. */
  onDelete?: (uuid: string) => void;
}

export default function ModernRaceCard({ race, riders, variant, onToggleFavorite, onDelete }: Props) {
  const navigate = useNavigate();
  const { t } = useTranslation();
  // Same two-tap removal as Classic: tap, then tap again within 3 s.
  const [confirmDelete, setConfirmDelete] = useState(false);
  const badge = raceBadge(race);
  const photo = racePhoto(race.image);
  const plate = datePlate(race.date);
  // The tile shows day and month; a date it can't read is written out with the details instead.
  const meta = [race.location, race.time, plate ? null : race.date].filter(Boolean) as string[];

  const remove = () => {
    if (!confirmDelete) {
      setConfirmDelete(true);
      setTimeout(() => setConfirmDelete(false), 3000);
      return;
    }
    onDelete?.(race.uuid);
  };

  return (
    <article className={variant === "row" ? styles.row : styles.card} data-tone={badge.tone} data-status={badge.status} data-photo={photo ? "true" : undefined} data-race={race.uuid}>
      {/* The whole card opens the race; the buttons above it keep their own taps. */}
      <button type="button" className={styles.open} onClick={() => navigate(`/race/${race.uuid}`)} aria-label={race.name} />
      {photo && <img className={styles.photo} src={photo} alt="" loading="lazy" />}
      {photo && <span className={styles.shade} aria-hidden="true" />}
      <div className={styles.head}>
        {plate && (
          <div className={styles.plate} aria-hidden="true">
            <span>{plate.month}</span>
            <b>{plate.day}</b>
            {plate.year !== new Date().getFullYear() && <small>{plate.year}</small>}
          </div>
        )}
        <div className={styles.titleCol}>
          <span className={styles.badge} data-status={badge.status} data-testid={badge.testId}>
            {badge.tone === "live" && <span className={styles.dot} aria-hidden="true" />}
            {!!race.finalized && <Lock aria-hidden="true" />}
            {badge.label}
          </span>
          <h3 className={styles.name} dir="auto">{race.name}</h3>
        </div>
        {race.viewOnly && onDelete ? (
          <button type="button" className={styles.iconBtn} data-confirm={confirmDelete || undefined} onClick={remove} aria-label={confirmDelete ? "tap again to remove" : "remove downloaded race"}>
            {confirmDelete ? <span className={styles.confirm}>{t("main.removeConfirm", "Remove?")}</span> : <Trash2 aria-hidden="true" />}
          </button>
        ) : (
          <button type="button" className={styles.iconBtn} data-fav={race.isFavorite || undefined} onClick={() => onToggleFavorite(race.uuid)} aria-label="favorite" aria-pressed={!!race.isFavorite}>
            <Heart aria-hidden="true" fill={race.isFavorite ? "currentColor" : "none"} />
          </button>
        )}
      </div>
      <div className={styles.foot}>
        <span className={styles.meta}>
          {riders > 0 && (
            <span>
              <b>{t("main.ridersCount", "{{count}} riders", { count: riders })}</b>
            </span>
          )}
          {/* The separator sits on the wrapper, outside the text's own direction. */}
          {meta.map((m) => (
            <span key={m}>
              <bdi>{m}</bdi>
            </span>
          ))}
          {plate && race.date && <span className={styles.srOnly}>{race.date}</span>}
        </span>
        <span className={styles.go} aria-hidden="true">
          {variant === "card" && t("main.open", "Open")}
          <ChevronRight />
        </span>
      </div>
    </article>
  );
}
