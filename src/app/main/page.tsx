import { useState, useEffect, useMemo, useRef, Suspense, lazy } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { toast } from "react-toastify";
import CreateRaceGate, { type GateState } from "./components/createRaceGate/CreateRaceGate";
import { useTranslation } from "react-i18next";
import styles from "./main.module.css";
import AddRace from "./addRace/AddRace";
import HeaderMain from "./components/headerMain/HeaderMain";
import EmptyRaces from "./components/emptyRaces/EmptyRaces";
import RaceCard from "./components/raceCard/RaceCard";
import RaceTile from "./components/raceTile/RaceTile";
import RaceFilterModal from "./components/raceFilter/RaceFilterModal";
import { FINISHED_PAGE, isFiltering, NO_FILTER, organizeRaces, yearsOf, type DashFilter } from "@/utils/raceDashboard";
import DownloadRace from "./components/downloadRace/DownloadRace";
import CloudRacesSection from "@/components/cloud/CloudRacesSection";
import Button from "@/components/ui/Button";
import { ListFilter, ChevronLeft, ChevronRight } from "lucide-react";
import useRaceStore from "@/stores/racesStore";
import useRiderStore from "@/stores/ridersStore";
import { initIndexedDB } from "@/stores/indexDb/indexedDbHelper";
import { seedDemoRace, DEMO_RACE_UUID } from "@/utils/demoSeed";
import {
  ArrowLeft,
  ArrowUpDown,
  Download,
  Heart,
  Plus,
  Search
} from "lucide-react";
// Multi-user (only with a configured server): My shared races and invitations.
// The signed-in account's races from the server, every visit, with a visible state.
const AccountSync = lazy(() => import("../live/AccountSync"));
// Public races opened through share links in this browser (localStorage only, 0.3.4).
const OtherBikeRaces = lazy(() => import("../live/OtherBikeRaces"));
const serverConfigured = !!import.meta.env.VITE_SERVER_URL;

type SortKey = "date" | "name" | "status";
const SORT_CYCLE: SortKey[] = ["date", "name", "status"];
const STATUS_ORDER: Record<string, number> = {
  running: 0,
  upcoming: 1,
  finished: 2
};

// Race dates are stored as "DD/MM/YYYY" (demo/new races) but tolerate ISO too.
const parseRaceDate = (d: string | null | undefined): number => {
  if (!d) return 0;
  const dm = d.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (dm) return new Date(+dm[3], +dm[2] - 1, +dm[1]).getTime();
  const t = Date.parse(d);
  return Number.isNaN(t) ? 0 : t;
};

const MainPage = () => {
  // Back on the race list: leave the open shared race's live room (its queue keeps syncing).
  useEffect(() => {
    if (serverConfigured) void import("@/services/live/liveClient").then((m) => m.openLiveRace(null));
  }, []);
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [addNewRace, setAddNewRace] = useState(false);
  // Create Race needs an account (races live in the cloud): signed out → sign in
  // first; signed in → this account's races are synced, THEN the form opens.
  const [gate, setGate] = useState<GateState>(null);
  const [searchParams, setSearchParams] = useSearchParams();
  const syncThenCreate = async () => {
    const live = await import("@/services/live/liveClient");
    setGate({ kind: "syncing" });
    try {
      await live.syncMyRaces();
      setGate(null);
      setAddNewRace(true);
    } catch (e) {
      setGate({ kind: "error", message: e instanceof Error ? e.message : String(e) });
    }
  };
  const requestCreate = async () => {
    if (!serverConfigured) return setAddNewRace(true); // a build without a server: local app
    const live = await import("@/services/live/liveClient");
    if (!live.isSignedIn()) {
      navigate(`/account?reason=create&next=${encodeURIComponent("/main?create=1")}`);
      return;
    }
    // Quick Trial Access: a trial judge works in one race and can't create races (the server refuses too).
    if (live.isTrialUser()) {
      toast.info(t("trial.noCreate", "Trial judges can't create races. Register for a free account to create your own."), { toastId: "trial-no-create" });
      return;
    }
    await syncThenCreate();
  };
  // Back from sign-in with ?create=1: continue to Create Race (only when signed in — no loop).
  // A normal visit syncs through <AccountSync> (every visit, visible state).
  useEffect(() => {
    if (!serverConfigured) return;
    if (searchParams.get("create") !== "1") return;
    void import("@/services/live/liveClient").then((live) => {
      setSearchParams((p) => { p.delete("create"); return p; }, { replace: true });
      if (live.isSignedIn()) void syncThenCreate();
    });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const [showDownload, setShowDownload] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const [search, setSearch] = useState("");
  const [sortBy, setSortBy] = useState<SortKey>("date");
  const [showFavoritesOnly, setShowFavoritesOnly] = useState(false);
  const [dashFilter, setDashFilter] = useState<DashFilter>(NO_FILTER);
  const [showFilter, setShowFilter] = useState(false);
  const [finishedShown, setFinishedShown] = useState(FINISHED_PAGE);
  const [riderCounts, setRiderCounts] = useState<Record<string, number>>({});
  const [loaded, setLoaded] = useState(false);
  const [loadingDemo, setLoadingDemo] = useState(false);
  const { races: deviceRaces, getRaces, updateRace, deleteRace } = useRaceStore();
  // Race Access Rules: list only the signed-in account's races (a device can be
  // shared by accounts) plus races never uploaded. Local builds list everything.
  const [visibleToAccount, setVisibleToAccount] = useState<{ fn: (uuid: string) => boolean } | null>(null);
  useEffect(() => {
    if (!serverConfigured) return;
    let unsub = () => {};
    void import("@/services/live/liveClient").then((live) => {
      const refresh = () => setVisibleToAccount({ fn: live.raceVisibleToAccount });
      refresh();
      unsub = live.useLiveStore.subscribe((s, prev) => {
        if (s.accountRacesVersion !== prev.accountRacesVersion || s.user?.id !== prev.user?.id) refresh();
      });
    });
    return () => unsub();
  }, []);
  const races = !serverConfigured ? deviceRaces : visibleToAccount ? deviceRaces.filter((r) => visibleToAccount.fn(r.uuid)) : [];
  const deleteRidersByRace = useRiderStore((s) => s.deleteRidersByRace);

  useEffect(() => {
    getRaces().then(() => setLoaded(true));
  }, [getRaces]);

  useEffect(() => {
    if (!loaded || races.length === 0) return;
    initIndexedDB().then((db) =>
      db.getAll("riders").then((all) => {
        const counts: Record<string, number> = {};
        for (const rider of all) {
          counts[rider.raceUuid] = (counts[rider.raceUuid] ?? 0) + 1;
        }
        setRiderCounts(counts);
        db.close();
      })
    );
  }, [loaded, races.length]);

  const handleToggleFavorite = (uuid: string) => {
    const race = races.find((r) => r.uuid === uuid);
    if (race) updateRace({ ...race, isFavorite: !race.isFavorite });
  };

  // Light delete for downloaded view-only races, straight from the list
  // (BUGS.md #8). Same data cleanup as the Info Danger Zone, no heavy modal.
  const handleDeleteRace = async (uuid: string) => {
    // Race first, then its riders — the same order as the race page. Removing the
    // race lifts a finalized race's write lock, so the rider cleanup is allowed;
    // the reverse order left orphan riders behind for finalized downloads.
    await deleteRace(uuid);
    await deleteRidersByRace(uuid);
    await getRaces();
  };

  const handleLoadDemo = async () => {
    setLoadingDemo(true);
    try {
      await seedDemoRace(true);
      navigate(`/race/${DEMO_RACE_UUID}`);
    } finally {
      setLoadingDemo(false);
    }
  };

  const SORT_LABEL: Record<SortKey, string> = {
    date: t("main.sortDate", "Date"),
    name: t("main.sortName", "Name"),
    status: t("main.sortStatus", "Status")
  };

  const isEmpty = loaded && races.length === 0;

  // Home: LIVE / UPCOMING always on top (all of them); FINISHED below, newest first, a page at a time (utils/raceDashboard.ts)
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
  const dash = useMemo(() => organizeRaces(races, dashFilter), [races, dashFilter]);
  const dashYears = useMemo(() => yearsOf(races), [races]);

  // Filtered + sorted for "See All" list — search matches name, location or date
  const q = search.trim().toLowerCase();
  const allFiltered = races
    .filter((r) => {
      if (showFavoritesOnly && !r.isFavorite) return false;
      if (!q) return true;
      return (
        r.name.toLowerCase().includes(q) ||
        (r.location ?? "").toLowerCase().includes(q) ||
        (r.date ?? "").includes(q)
      );
    })
    .sort((a, b) => {
      if (sortBy === "name") return a.name.localeCompare(b.name);
      if (sortBy === "status")
        return (
          (STATUS_ORDER[a.status ?? "upcoming"] ?? 1) -
            (STATUS_ORDER[b.status ?? "upcoming"] ?? 1) ||
          parseRaceDate(b.date) - parseRaceDate(a.date)
        );
      return (parseRaceDate(b.date) - parseRaceDate(a.date)) || (b.id - a.id);
    });

  if (addNewRace) {
    return <AddRace setAddNewwRace={setAddNewRace} />;
  }

  return (
    <div className={styles.main}>
      <HeaderMain />
      <CreateRaceGate state={gate} onRetry={() => void syncThenCreate()} onCancel={() => setGate(null)} />
      {serverConfigured && (
        <Suspense fallback={null}>
          <div style={{ padding: "8px 16px 0", display: "flex", flexDirection: "column", gap: 8 }}>
            <AccountSync />
          </div>
        </Suspense>
      )}
      <Suspense fallback={null}>
        <OtherBikeRaces />
      </Suspense>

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
                  onClick={() =>
                    setSortBy(
                      SORT_CYCLE[(SORT_CYCLE.indexOf(sortBy) + 1) % SORT_CYCLE.length]
                    )
                  }
                  title={t("main.sortTooltip", "Sort by date / name / status")}
                >
                  <ArrowUpDown className={styles.iconGlyph} aria-hidden="true" />
                  <span>{SORT_LABEL[sortBy]}</span>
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
            {allFiltered.map((race) => (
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
            ))}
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

            {dash.active.length > 1 && (
              <div className={styles.dashNav} data-testid="dash-nav">
                <button type="button" className={styles.seeAllBtn} onClick={() => scrollActive(-1)} aria-label={t("main.prevRace", "Previous race")} data-testid="dash-prev"><ChevronLeft width={16} height={16} aria-hidden="true" /></button>
                <button type="button" className={styles.seeAllBtn} onClick={() => scrollActive(1)} aria-label={t("main.nextRace", "Next race")} data-testid="dash-next"><ChevronRight width={16} height={16} aria-hidden="true" /></button>
              </div>
            )}
            <div className={styles.tileRow} data-testid="dash-active" ref={activeRowRef}>
              {dash.active.map((race) => (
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
            {dash.active.length === 0 && (
              <div className={styles.noResults} data-testid="dash-active-empty">
                {isFiltering(dashFilter) ? t("main.noMatch", "No races match the filter") : t("main.noActive", "No live or upcoming races")}
              </div>
            )}
          </div>

          {/* Finished: newest first, a page at a time */}
          {dash.finished.length > 0 && (
            <div className={styles.section} data-testid="dash-finished-section">
              <div className={styles.sectionHeader}>
                <div className={styles.sectionLeft}>
                  <span className={styles.sectionTitle}>{t("main.finishedRaces", "Finished")}</span>
                  <span className={styles.sectionCount}>{dash.finished.length}</span>
                </div>
              </div>
              <div className={styles.tileRow} data-testid="dash-finished">
                {dash.finished.slice(0, finishedShown).map((race) => (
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
              {dash.finished.length > finishedShown && (
                <button className={styles.seeAllBtn} style={{ margin: "6px 16px 0" }} onClick={() => setFinishedShown((n) => n + FINISHED_PAGE)} data-testid="dash-finished-more">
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

      {showFilter && <RaceFilterModal filter={dashFilter} years={dashYears} onChange={(f) => { setDashFilter(f); setFinishedShown(FINISHED_PAGE); }} onClose={() => setShowFilter(false)} />}

      {showDownload && (
        <DownloadRace
          onClose={() => setShowDownload(false)}
          onSuccess={() => {
            getRaces();
            setShowDownload(false);
          }}
        />
      )}
    </div>
  );
};

export default MainPage;
