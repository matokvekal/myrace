import React from "react";
import styles from "./raceTile.module.css";
import { resolveRaceImage } from "@/utils/resolveRaceImage";
import { useNavigate } from "react-router-dom";
import { Heart } from "lucide-react";
import type { RaceCardProps } from "@/types/types";
import { effectiveRaceStatus } from "@/utils/raceStatus";
import { isNotFinished } from "@/utils/raceDashboard";
import { STATUS_LABEL as LABELS } from "@/utils/statusLabels";

const STATUS_COLOR: Record<string, string> = {
  running: "#3edda4",
  upcoming: "#63a6fc",
  finished: "#aab8cc"
};

const STATUS_LABEL: Record<string, string> = {
  running: LABELS.running,
  upcoming: LABELS.upcoming,
  finished: LABELS.finished
};

const RaceTile: React.FC<RaceCardProps> = ({
  uuid,
  name,
  date,
  time,
  image,
  status,
  ridersCount,
  isFavorite,
  finalized,
  onToggleFavorite
}) => {
  const navigate = useNavigate();

  const resolvedImage = resolveRaceImage(image);

  const statusKey = effectiveRaceStatus(status, date);
  const notFinished = !finalized && isNotFinished({ status, finalized, date, time });

  const handleFavorite = (e: React.MouseEvent) => {
    e.stopPropagation();
    onToggleFavorite?.(uuid);
  };

  return (
    <div className={styles.tile} onClick={() => navigate(`/race/${uuid}`)}>
      <div className={styles.imgWrap}>
        <img src={resolvedImage} alt={name} className={styles.img} />

        {/* A finalized race is locked — that beats the date-derived status. */}
        <span
          className={styles.statusBadge}
          style={{ background: finalized ? "#e0a92c" : notFinished ? "#e0833c" : STATUS_COLOR[statusKey] }}
          title={finalized ? "Results are final and locked" : undefined}
          data-testid={finalized ? "race-final-badge" : notFinished ? "race-not-finished-badge" : undefined}
        >
          {!finalized && !notFinished && statusKey === "running" && <span className={styles.dot} />}
          {finalized ? "🔒 Final" : notFinished ? "Not finished" : STATUS_LABEL[statusKey]}
        </span>

        <button className={`${styles.favBtn} ${isFavorite ? styles.favActive : ""}`} onClick={handleFavorite}>
          <Heart
            width={13}
            height={13}
            fill={isFavorite ? "currentColor" : "none"}
            strokeWidth={2}
          />
        </button>
      </div>

      <div className={styles.info}>
        <div className={styles.name}>{name}</div>
        {date && <div className={styles.date}>{date}</div>}
        {ridersCount > 0 && (
          <div className={styles.riders}>{ridersCount} riders</div>
        )}
      </div>
    </div>
  );
};

export default RaceTile;
