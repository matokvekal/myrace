/**
 * CLASSIC race list (the original design). Presentation only: everything comes from useRaceList.
 * Removing Classic = delete this folder and its two references (main/page.tsx, HeaderMain.tsx).
 */
import { Suspense, lazy, useRef } from "react";
import { useTranslation } from "react-i18next";
import styles from "../main.module.css";
import EmptyRaces from "../components/emptyRaces/EmptyRaces";
import RaceCard from "../components/raceCard/RaceCard";
import RaceTile from "../components/raceTile/RaceTile";
import CloudRacesSection from "@/components/cloud/CloudRacesSection";
import Button from "@/components/ui/Button";
import { isFiltering } from "@/utils/raceDashboard";
import { ArrowLeft, ArrowUpDown, ChevronLeft, ChevronRight, Download, Heart, ListFilter, Plus, Search } from "lucide-react";
import type { RaceListModel } from "../useRaceList";
import RaceDayCard from "../cards/RaceDayCard";
import { RaceDayActive, RaceDayRows } from "../cards/RaceDayList";
import { useRaceCards } from "@/stores/raceCardsStore";
import { useCatalogView } from "@/stores/catalogViewStore";
import CatalogGroups from "../cards/CatalogGroups";
import { sortRaces } from "../cards/groupRaces";

// Public races opened through share links in this browser (localStorage only, 0.3.4).
const OtherBikeRaces = lazy(() => import("../../live/OtherBikeRaces"));

export default function ClassicHome({ model }: { model: RaceListModel }) {
  const {
    requestCreate, setShowDownload, showAll, setShowAll, search, setSearch, cycleSort, sortLabel,
    showFavoritesOnly, setShowFavoritesOnly, dashFilter, setShowFilter, finishedShown, showMoreFinished,
    races, riderCounts, isEmpty, dash, allFiltered,
    handleToggleFavorite, handleDeleteRace, handleLoadDemo, loadingDemo,
  } = model;
  const { t } = useTranslation();
  const newCards = useRaceCards((s) => s.design) === "new";
  const { mode, sort } = useCatalogView();
  const grouped = mode !== "all";
  const active = sort === "oldest" ? sortRaces(dash.active, sort) : dash.active;
  const finished = sort === "oldest" ? sortRaces(dash.finished, sort) : dash.finished;
  const activeRowRef = useRef<HTMLDivElement | null>(null);
  /** Previous / next race of the LIVE + UPCOMING row (one tile at a time, snapping). */
  const scrollActive = (dir: -1 | 1) => {
    const row = activeRowRef.current;
    if (!row) return;
    const tile = row.firstElementChild as HTMLElement | null;
    const step = (tile?.offsetWidth ?? 160) + 13;
    if (typeof row.scrollBy === "function") row.scrollBy({ left: dir * step, behavior: "smooth" });
    else row.scrollLeft += dir * step;
  };

  return (
    <>
      {/* New cards keep the current race at the top, so followed public races move below (not on an empty device). */}
      {(!newCards || isEmpty) && (
        <Suspense fallback={null}>
          <OtherBikeRaces />
        </Suspense>
      )}

      {isEmpty ? (
        <>
          {/* invited users land here with no local races yet */}
          <CloudRacesSection />
          <EmptyRaces
            onCreateRace={() => void requestCreate()}
            onLoadDemo={handleLoadDemo}
            loadingDemo={loadingDemo}
          />
        </>
      ) : showAll ? (
        /* ── Full list view ── */
        <div className={styles.content}>
          <div className={styles.toolbar}>
            <div className={styles.toolbarTop}>
              <button className={styles.backBtn} onClick={() => setShowAll(false)}>
                <ArrowLeft width={16} height={16} />
                {t("main.myRaces", "My Races")}
              </button>
              <Button
                variant="success"
                size="md"
                className={styles.addBtn}
                onClick={() => void requestCreate()}
              >
                <Plus width={15} height={15} />
                {t("main.add", "Add")}
              </Button>
            </div>

            <div className={styles.searchWrap}>
              <Search className={styles.searchIcon} aria-hidden="true" />
              <input
                className={styles.search}
                dir="auto"
                placeholder={t("main.searchPlaceholder", "Search by name, date or location...")}
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>

            <div className={styles.toolbarActions}>
              <div className={styles.toolbarLeft}>
                <Button
                  variant="secondary"
                  size="md"
                  className={styles.iconBtn}
                  onClick={cycleSort}
                  title={t("main.sortTooltip", "Sort by date / name / status")}
                >
                  <ArrowUpDown className={styles.iconGlyph} aria-hidden="true" />
                  <span>{sortLabel}</span>
                </Button>
                <Button
                  variant="icon"
                  size="md"
                  iconOnly
                  className={`${styles.iconBtn} ${showFavoritesOnly ? styles.heartActive : ""}`}
                  onClick={() => setShowFavoritesOnly((v) => !v)}
                  aria-label={t("main.showFavorites", "Show favorites")}
                >
                  <Heart
                    className={styles.heartIcon}
                    aria-hidden="true"
                    fill={showFavoritesOnly ? "currentColor" : "none"}
                  />
                </Button>
              </div>
              <Button
                variant="primary"
                size="md"
                className={styles.downloadBtn}
                onClick={() => setShowDownload(true)}
              >
                <Download className={styles.iconGlyph} aria-hidden="true" />
                {t("main.download", "Download")}
              </Button>
            </div>
          </div>

          <div className={styles.list}>
            {allFiltered.length === 0 && (
              <div className={styles.noResults} dir="auto">
                {t("main.noResults", 'No races match "{{search}}"', { search })}
              </div>
            )}
            {newCards ? (
              <RaceDayRows>
                {allFiltered.map((race) => (
                  <RaceDayCard key={race.uuid} race={race} riders={riderCounts[race.uuid] ?? 0} onToggleFavorite={handleToggleFavorite} onDelete={handleDeleteRace} />
                ))}
              </RaceDayRows>
            ) : (
              allFiltered.map((race) => (
                <RaceCard
                  key={race.uuid}
                  id={race.id}
                  uuid={race.uuid}
                  name={race.name}
                  time={race.time}
                  date={race.date}
                  image={race.image}
                  location={race.location}
                  ridersCount={riderCounts[race.uuid] ?? 0}
                  status={race.status}
                  curentHeat={race.heat}
                  isFavorite={race.isFavorite}
                  onToggleFavorite={handleToggleFavorite}
                  viewOnly={race.viewOnly}
                  finalized={Boolean(race.finalized)}
                  onDelete={handleDeleteRace}
                />
              ))
            )}
          </div>
        </div>
      ) : (
        /* ── Home / App Store view ── */
        <div className={styles.home}>

          {/* My Races section */}
          <div className={styles.section}>
            <div className={styles.sectionHeader}>
              <div className={styles.sectionLeft}>
                <span className={styles.sectionTitle}>{t("main.myRaces", "My Races")}</span>
                <span className={styles.sectionCount}>{races.length}</span>
              </div>
              <div className={styles.sectionActions}>
                <button className={styles.seeAllBtn} onClick={() => setShowFilter(true)} aria-label={t("main.filter", "Filter races")} data-testid="dash-filter-open" data-active={isFiltering(dashFilter) ? "true" : undefined}>
                  <ListFilter width={16} height={16} aria-hidden="true" />
                </button>
                <button className={styles.seeAllBtn} onClick={() => setShowAll(true)}>
                  {t("main.seeAll", "See All")}
                </button>
                <button className={styles.addTileBtn} onClick={() => void requestCreate()}>
                  <Plus width={13} height={13} />
                  {t("main.add", "Add")}
                </button>
              </div>
            </div>

            {grouped ? (
              <div className={styles.newCards} data-testid="dash-active">
                <CatalogGroups races={[...dash.active, ...dash.finished]} mode={mode} sort={sort} riderCounts={riderCounts} onToggleFavorite={handleToggleFavorite} />
              </div>
            ) : newCards ? (
              <div className={styles.newCards} data-testid="dash-active">
                <RaceDayActive races={active} riderCounts={riderCounts} onToggleFavorite={handleToggleFavorite} />
              </div>
            ) : (
              <>
                {dash.active.length > 1 && (
                  <div className={styles.dashNav} data-testid="dash-nav">
                    <button type="button" className={styles.seeAllBtn} onClick={() => scrollActive(-1)} aria-label={t("main.prevRace", "Previous race")} data-testid="dash-prev"><ChevronLeft width={16} height={16} aria-hidden="true" /></button>
                    <button type="button" className={styles.seeAllBtn} onClick={() => scrollActive(1)} aria-label={t("main.nextRace", "Next race")} data-testid="dash-next"><ChevronRight width={16} height={16} aria-hidden="true" /></button>
                  </div>
                )}
                <div className={styles.tileRow} data-testid="dash-active" ref={activeRowRef}>
                  {active.map((race) => (
                    <RaceTile
                      key={race.uuid}
                      id={race.id}
                      uuid={race.uuid}
                      name={race.name}
                      time={race.time}
                      date={race.date}
                      image={race.image}
                      location={race.location}
                      ridersCount={riderCounts[race.uuid] ?? 0}
                      status={race.status}
                      curentHeat={race.heat}
                      isFavorite={race.isFavorite}
                      finalized={Boolean(race.finalized)}
                      onToggleFavorite={handleToggleFavorite}
                    />
                  ))}
                </div>
              </>
            )}
            {!grouped && dash.active.length === 0 && (
              <div className={styles.noResults} data-testid="dash-active-empty">
                {isFiltering(dashFilter) ? t("main.noMatch", "No races match the filter") : t("main.noActive", "No live or upcoming races")}
              </div>
            )}
          </div>

          {/* Finished: newest first, a page at a time */}
          {!grouped && dash.finished.length > 0 && (
            <div className={styles.section} data-testid="dash-finished-section">
              <div className={styles.sectionHeader}>
                <div className={styles.sectionLeft}>
                  <span className={styles.sectionTitle}>{t("main.finishedRaces", "Finished")}</span>
                  <span className={styles.sectionCount}>{dash.finished.length}</span>
                </div>
              </div>
              {newCards ? (
                <div className={styles.newCards}>
                  <RaceDayRows testId="dash-finished">
                    {finished.slice(0, finishedShown).map((race) => (
                      <RaceDayCard key={race.uuid} race={race} riders={riderCounts[race.uuid] ?? 0} onToggleFavorite={handleToggleFavorite} />
                    ))}
                  </RaceDayRows>
                </div>
              ) : (
                <div className={styles.tileRow} data-testid="dash-finished">
                  {finished.slice(0, finishedShown).map((race) => (
                    <RaceTile
                      key={race.uuid}
                      id={race.id}
                      uuid={race.uuid}
                      name={race.name}
                      time={race.time}
                      date={race.date}
                      image={race.image}
                      location={race.location}
                      ridersCount={riderCounts[race.uuid] ?? 0}
                      status={race.status}
                      curentHeat={race.heat}
                      isFavorite={race.isFavorite}
                      finalized={Boolean(race.finalized)}
                      onToggleFavorite={handleToggleFavorite}
                    />
                  ))}
                </div>
              )}
              {dash.finished.length > finishedShown && (
                <button className={styles.seeAllBtn} style={{ margin: "6px 16px 0" }} onClick={showMoreFinished} data-testid="dash-finished-more">
                  {t("main.showMore", "Show more")} ({dash.finished.length - finishedShown})
                </button>
              )}
            </div>
          )}

          {/* Shared cloud races (renders nothing when cloud is off) */}
          <CloudRacesSection />

          {/* Discover / Download section */}
          <div className={styles.section}>
            <div className={styles.sectionHeader}>
              <div className={styles.sectionLeft}>
                <span className={styles.sectionTitle}>{t("main.otherBikeRaces", "Other Bike Races")}</span>
              </div>
            </div>

            <div className={styles.discoverCard} onClick={() => setShowDownload(true)}>
              <Download width={22} height={22} className={styles.discoverIcon} />
              <div className={styles.discoverText}>
                <div className={styles.discoverTitle}>{t("main.downloadRace", "Download a Race")}</div>
                <div className={styles.discoverSub}>{t("main.downloadRaceSub", "Get race data from the server")}</div>
              </div>
            </div>
          </div>

        </div>
      )}

      {newCards && !isEmpty && (
        <Suspense fallback={null}>
          <OtherBikeRaces />
        </Suspense>
      )}
    </>
  );
}
