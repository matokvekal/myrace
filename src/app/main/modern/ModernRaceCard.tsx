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
  /** "card": LIVE and upcoming, with date plate and optional photo. "row": compact list line. */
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
  const photo = variant === "card" ? racePhoto(race.image) : null;
  const plate = variant === "card" ? datePlate(race.date) : null;
  const meta = [race.date, race.time, race.location].filter(Boolean) as string[];

  const remove = () => {
    if (!confirmDelete) {
      setConfirmDelete(true);
      setTimeout(() => setConfirmDelete(false), 3000);
      return;
    }
    onDelete?.(race.uuid);
  };

  return (
    <article className={variant === "row" ? styles.row : styles.card} data-tone={badge.tone} data-photo={photo ? "true" : undefined} data-race={race.uuid}>
      {/* The whole card opens the race; the buttons above it keep their own taps. */}
      <button type="button" className={styles.open} onClick={() => navigate(`/race/${race.uuid}`)} aria-label={race.name} />
      {photo && <img className={styles.photo} src={photo} alt="" loading="lazy" />}
      <div className={styles.top}>
        <span className={styles.badge} data-status={badge.status} data-testid={badge.testId}>
          {badge.tone === "live" && <span className={styles.dot} aria-hidden="true" />}
          {!!race.finalized && <Lock aria-hidden="true" />}
          {badge.label}
        </span>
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
      <div className={styles.main}>
        {plate && (
          <div className={styles.plate} aria-hidden="true">
            <b>{plate.day}</b>
            <span>{plate.month}</span>
          </div>
        )}
        <h3 className={styles.name} dir="auto">{race.name}</h3>
      </div>
      <div className={styles.foot}>
        <span className={styles.meta}>
          {meta.map((m) => (
            <bdi key={m}>{m}</bdi>
          ))}
          {riders > 0 && <b>{t("main.ridersCount", "{{count}} riders", { count: riders })}</b>}
        </span>
        {variant === "card" && <ChevronRight className={styles.go} aria-hidden="true" />}
      </div>
    </article>
  );
}
