/**
 * MODERN race list (Race Portal B, Metallic Edition). Presentation only: data, filtering, favourites, delete and
 * create all come from useRaceList, exactly as in Classic.
 */
import { useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { ArrowLeft, ArrowUpDown, Bike, ChevronLeft, ChevronRight, Download, Eye, Heart, Plus, Search, SlidersHorizontal, X } from "lucide-react";
import CloudRacesSection from "@/components/cloud/CloudRacesSection";
import { dashStatus, isFiltering, type DashStatus } from "@/utils/raceDashboard";
import { forgetOtherRace, listOtherRaces } from "../../share/otherRaces";
import { useLiveAccount } from "../../live/useLiveAccount";
import type { RaceListModel } from "../useRaceList";
import ModernRaceCard from "./ModernRaceCard";
import styles from "./home.module.css";
import "./fonts";

const CHIPS: { key: DashStatus | null; label: string; i18n: string }[] = [
  { key: null, label: "All", i18n: "main.all" },
  { key: "live", label: "Live", i18n: "main.live" },
  { key: "upcoming", label: "Upcoming", i18n: "main.upcoming" },
  { key: "finished", label: "Finished", i18n: "main.finishedRaces" },
];

export default function ModernHome({ model }: { model: RaceListModel }) {
  const {
    requestCreate, setShowDownload, showAll, setShowAll, search, setSearch, cycleSort, sortLabel,
    showFavoritesOnly, setShowFavoritesOnly, dashFilter, applyFilter, setShowFilter, finishedShown, showMoreFinished,
    races, riderCounts, isEmpty, dash, allFiltered,
    handleToggleFavorite, handleDeleteRace, handleLoadDemo, loadingDemo,
  } = model;
  const { t } = useTranslation();
  // A trial judge can't create races (the server refuses too), so Modern doesn't offer it.
  const canCreate = !useLiveAccount().user?.trial;
  const [others, setOthers] = useState(listOtherRaces);
  const forget = (token: string) => {
    forgetOtherRace(token);
    setOthers(listOtherRaces());
  };
  const liveRow = useRef<HTMLDivElement | null>(null);
  const scrollLive = (dir: -1 | 1) => {
    const row = liveRow.current;
    const first = row?.firstElementChild as HTMLElement | null;
    const sign = document.documentElement.dir === "rtl" ? -dir : dir;
    row?.scrollBy?.({ left: sign * ((first?.offsetWidth ?? 300) + 12), behavior: "smooth" });
  };

  // Searching or "Saved" shows the one full list (the same filter and sort as Classic's See All).
  const listView = showAll || search.trim() !== "" || showFavoritesOnly;
  const closeList = () => {
    setShowAll(false);
    setSearch("");
    setShowFavoritesOnly(false);
  };

  // Choosing "Finished" is not a failed search for running races.
  const onlyFinished = dashFilter.statuses.length === 1 && dashFilter.statuses[0] === "finished" && dash.finished.length > 0;
  const live = dash.active.filter((r) => dashStatus(r) === "live");
  const upcoming = dash.active.filter((r) => dashStatus(r) !== "live");
  const card = (race: (typeof races)[number], variant: "card" | "row", removable = false) => (
    <ModernRaceCard
      key={race.uuid}
      race={race}
      riders={riderCounts[race.uuid] ?? 0}
      variant={variant}
      onToggleFavorite={handleToggleFavorite}
      onDelete={removable ? handleDeleteRace : undefined}
    />
  );

  if (isEmpty) {
    // A trial judge waits for their race; someone who only follows public races sees those first.
    const kind = !canCreate ? "trial" : others.length > 0 ? "follower" : "organizer";
    const title = {
      trial: t("main.trialEmpty", "Your trial race isn't here yet"),
      follower: t("main.noOwnRaces", "No races of your own yet"),
      organizer: t("main.noRacesYet", "No races yet"),
    }[kind];
    const hint = {
      trial: t("main.trialEmptyHint", "It appears here once it has downloaded."),
      follower: t("main.noOwnRacesHint", "The races you follow are above. Create your own, or try the demo."),
      organizer: t("main.noRacesHint", "Try the demo race to explore all features, or create your own."),
    }[kind];
    return (
      <div className={styles.page} data-empty={kind}>
        <CloudRacesSection />
        {kind === "follower" && <OtherRaces races={others} onForget={forget} />}
        <section className={styles.section}>
          <div className={styles.hero}>
            <span className={styles.heroIcon}><Bike aria-hidden="true" /></span>
            <h2>{title}</h2>
            <p>{hint}</p>
            <div className={styles.heroActions}>
              {kind === "organizer" && (
                <button type="button" className={styles.primary} onClick={() => void requestCreate()}>
                  <Plus aria-hidden="true" /> {t("main.createNew", "Create new race")}
                </button>
              )}
              <button type="button" className={styles.secondary} onClick={handleLoadDemo} disabled={loadingDemo}>
                {loadingDemo ? "Loading..." : "▶ Try Demo Race"}
              </button>
              {kind === "follower" && (
                <button type="button" className={styles.secondary} onClick={() => void requestCreate()}>
                  <Plus aria-hidden="true" /> {t("main.createNew", "Create new race")}
                </button>
              )}
            </div>
          </div>
        </section>
        {kind !== "follower" && <OtherRaces races={others} onForget={forget} />}
      </div>
    );
  }

  return (
    <div className={styles.page}>
      <div className={styles.searchBar}>
        <div className={styles.searchLayout}>
        <div className={styles.searchRow}>
          <label className={styles.search}>
            <Search aria-hidden="true" />
            <input
              dir="auto"
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t("main.searchShort", "Search races")}
              aria-label={t("main.searchPlaceholder", "Search by name, date or location...")}
              data-testid="modern-search"
            />
          </label>
          <button type="button" className={styles.tool} aria-pressed={showFavoritesOnly} onClick={() => setShowFavoritesOnly((v) => !v)} aria-label={t("main.showFavorites", "Show favorites")}>
            <Heart aria-hidden="true" fill={showFavoritesOnly ? "currentColor" : "none"} />
            <span>{t("main.saved", "Saved")}</span>
          </button>
          {!listView && (
            <button type="button" className={styles.tool} onClick={() => setShowFilter(true)} aria-label={t("main.filter", "Filter races")} data-testid="dash-filter-open" data-active={isFiltering(dashFilter) ? "true" : undefined}>
              <SlidersHorizontal aria-hidden="true" />
            </button>
          )}
        </div>
        {!listView && (
          <div className={styles.chips}>
            {CHIPS.map((c) => {
              const on = c.key === null ? dashFilter.statuses.length === 0 : dashFilter.statuses.length === 1 && dashFilter.statuses[0] === c.key;
              return (
                <button key={c.label} type="button" className={styles.chip} aria-pressed={on} onClick={() => applyFilter({ ...dashFilter, statuses: c.key ? [c.key] : [] })}>
                  {t(c.i18n, c.label)}
                </button>
              );
            })}
          </div>
        )}
        </div>
      </div>

      {listView ? (
        <section className={styles.section} data-testid="modern-list">
          <div className={styles.listBar}>
            <button type="button" className={styles.link} onClick={closeList}>
              <ArrowLeft aria-hidden="true" /> {t("main.myRaces", "My Races")}
            </button>
            <button type="button" className={styles.tool} onClick={cycleSort} title={t("main.sortTooltip", "Sort by date / name / status")}>
              <ArrowUpDown aria-hidden="true" /> <span>{sortLabel}</span>
            </button>
            <button type="button" className={styles.tool} onClick={() => setShowDownload(true)}>
              <Download aria-hidden="true" /> <span>{t("main.download", "Download")}</span>
            </button>
          </div>
          {allFiltered.length === 0 && (
            <p className={styles.none} dir="auto">{t("main.noResults", 'No races match "{{search}}"', { search })}</p>
          )}
          <div className={styles.rows}>{allFiltered.map((r) => card(r, "row", true))}</div>
        </section>
      ) : (
        <>
          <section className={styles.section}>
            <div className={styles.heading}>
              <h2>{t("main.myRaces", "My Races")} <span>{races.length}</span></h2>
              <div className={styles.headingActions}>
                {live.length > 1 && (
                  <div className={styles.nav} data-testid="dash-nav" data-count={live.length}>
                    <button type="button" className={styles.tool} onClick={() => scrollLive(-1)} aria-label={t("main.prevRace", "Previous race")} data-testid="dash-prev"><ChevronLeft aria-hidden="true" /></button>
                    <button type="button" className={styles.tool} onClick={() => scrollLive(1)} aria-label={t("main.nextRace", "Next race")} data-testid="dash-next"><ChevronRight aria-hidden="true" /></button>
                  </div>
                )}
                <button type="button" className={styles.link} onClick={() => setShowAll(true)}>{t("main.seeAll", "See All")}</button>
              </div>
            </div>
            <div className={styles.active} data-testid="dash-active">
              {live.length > 0 && (
                <div className={styles.liveRow} data-count={live.length} ref={liveRow}>{live.map((r) => card(r, "card"))}</div>
              )}
              {upcoming.length > 0 && <div className={styles.grid}>{upcoming.map((r) => card(r, "card"))}</div>}
            </div>
            {dash.active.length === 0 && isFiltering(dashFilter) && !onlyFinished && (
              <p className={styles.none} data-testid="dash-active-empty">{t("main.noMatch", "No races match the filter")}</p>
            )}
            {dash.active.length === 0 && !isFiltering(dashFilter) && (
              <div className={styles.quiet} data-testid="dash-active-empty">
                <div>
                  <b>{t("main.noActive", "No live or upcoming races")}</b>
                  {dash.finished.length > 0 && <span>{t("main.finishedBelow", "Your finished races are below.")}</span>}
                </div>
                {canCreate && (
                  <button type="button" className={styles.primary} onClick={() => void requestCreate()}>
                    <Plus aria-hidden="true" /> {t("main.createNew", "Create new race")}
                  </button>
                )}
              </div>
            )}
          </section>

          {dash.finished.length > 0 && (
            <section className={styles.section} data-testid="dash-finished-section">
              <div className={styles.heading}>
                <h2>{t("main.finishedRaces", "Finished")} <span>{dash.finished.length}</span></h2>
              </div>
              <div className={styles.rows} data-testid="dash-finished">{dash.finished.slice(0, finishedShown).map((r) => card(r, "row"))}</div>
              {dash.finished.length > finishedShown && (
                <button type="button" className={styles.secondary} onClick={showMoreFinished} data-testid="dash-finished-more">
                  {t("main.showMore", "Show more")} ({dash.finished.length - finishedShown})
                </button>
              )}
            </section>
          )}
        </>
      )}

      {/* Shared cloud races (renders nothing when cloud is off) */}
      <CloudRacesSection />
      <OtherRaces races={others} onForget={forget} />
      <section className={styles.section}>
        <button type="button" className={styles.download} onClick={() => setShowDownload(true)}>
          <Download aria-hidden="true" />
          <span>
            <b>{t("main.downloadRace", "Download a Race")}</b>
            <small>{t("main.downloadRaceSub", "Get race data from the server")}</small>
          </span>
        </button>
      </section>

    </div>
  );
}

/** Public races opened through share links in this browser: the same list and remove action as Classic. */
function OtherRaces({ races, onForget }: { races: ReturnType<typeof listOtherRaces>; onForget: (token: string) => void }) {
  const { t } = useTranslation();
  if (races.length === 0) return null;
  return (
    <section className={styles.section} data-testid="other-bike-races">
      <div className={styles.heading}>
        <h2>{t("main.otherBikeRaces", "Other Bike Races")}</h2>
      </div>
      <ul className={styles.others}>
        {races.map((r) => (
          <li key={r.token}>
            <Link to={`/share/${r.token}`}>
              <Eye aria-hidden="true" />
              <span>
                <b dir="auto">{r.name}</b>
                <small dir="auto">{[r.date, r.location].filter(Boolean).join(" · ")}</small>
              </span>
            </Link>
            <button type="button" aria-label={`Remove ${r.name}`} onClick={() => onForget(r.token)}>
              <X aria-hidden="true" />
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
