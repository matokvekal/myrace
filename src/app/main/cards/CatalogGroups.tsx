import { useState } from "react";
import { useTranslation } from "react-i18next";
import { ArrowLeft, ChevronLeft, ChevronRight } from "lucide-react";
import type { CatalogMode, CatalogSort } from "@/stores/catalogViewStore";
import RaceDayCard, { type Race } from "./RaceDayCard";
import { currentRaces, RaceDayRows } from "./RaceDayList";
import { groupRaces } from "./groupRaces";
import styles from "./raceDay.module.css";

/** A row draws this many cards; "See all" opens the rest (large collections stay light). */
export const ROW_LIMIT = 12;

type Props = {
  races: Race[];
  mode: Exclude<CatalogMode, "all">;
  sort: CatalogSort;
  riderCounts: Record<string, number>;
  onToggleFavorite: (uuid: string) => void;
};

/** The current race on top, then one sideways-scrolling row per group. */
export default function CatalogGroups({ races, mode, sort, riderCounts, onToggleFavorite }: Props) {
  const { t, i18n } = useTranslation();
  const [open, setOpen] = useState<string | null>(null);
  const current = currentRaces(races);
  const groups = groupRaces(races.filter((r) => !current.includes(r)), mode, sort, i18n.language || "en", t("catalog.noDate", "No date"));
  const card = (race: Race, hero?: boolean) => (
    <RaceDayCard key={race.uuid} race={race} riders={riderCounts[race.uuid] ?? 0} hero={hero} onToggleFavorite={onToggleFavorite} />
  );
  const scroll = (button: HTMLElement, dir: 1 | -1) => {
    const row = button.closest("section")?.querySelector<HTMLElement>("[data-row]");
    row?.scrollBy?.({ left: dir * (document.documentElement.dir === "rtl" ? -1 : 1) * row.clientWidth * 0.85, behavior: "smooth" });
  };
  const seeAll = t("main.seeAll", "See All");
  const opened = groups.find((g) => g.key === open);

  if (opened) {
    return (
      <div className={styles.deck} data-testid="catalog-group">
        <div className={styles.groupBar}>
          <button type="button" className={styles.groupLink} onClick={() => setOpen(null)}>
            <ArrowLeft size={16} aria-hidden="true" /> {t("catalog.back", "Back")}
          </button>
          <h3 className={styles.group} dir="auto">{opened.title}</h3>
        </div>
        <RaceDayRows>{opened.races.map((r) => card(r))}</RaceDayRows>
      </div>
    );
  }

  return (
    <div className={styles.deck} data-testid="catalog-groups">
      {current.map((r) => card(r, true))}
      {groups.map((g) => (
        <section key={g.key} className={styles.carousel} data-testid="catalog-row">
          <div className={styles.groupBar}>
            <h3 className={styles.group} dir="auto">{g.title}</h3>
            <span className={styles.groupCount}>{g.races.length}</span>
            <button type="button" className={styles.arrow} onClick={(e) => scroll(e.currentTarget, -1)} aria-label={t("catalog.prev", "Scroll back")}><ChevronLeft size={18} aria-hidden="true" /></button>
            <button type="button" className={styles.arrow} onClick={(e) => scroll(e.currentTarget, 1)} aria-label={t("catalog.next", "Scroll forward")}><ChevronRight size={18} aria-hidden="true" /></button>
            <button type="button" className={styles.groupLink} onClick={() => setOpen(g.key)}>{seeAll}</button>
          </div>
          <div className={styles.carouselRow} data-row data-noswipe>
            {g.races.slice(0, ROW_LIMIT).map((r) => card(r))}
            {g.races.length > ROW_LIMIT && (
              <button type="button" className={styles.more} onClick={() => setOpen(g.key)}>{seeAll} ({g.races.length})</button>
            )}
          </div>
        </section>
      ))}
    </div>
  );
}
