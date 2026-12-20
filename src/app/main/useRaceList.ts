/**
 * The race list screen's ONE model: data, filtering, favourites, delete, demo and the create-race gate.
 * Presentation (classic/ and modern/) only reads it; neither keeps race data or rules of its own.
 */
import { useState, useEffect, useMemo } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { toast } from "react-toastify";
import { useTranslation } from "react-i18next";
import type { GateState } from "./components/createRaceGate/CreateRaceGate";
import { FINISHED_PAGE, NO_FILTER, organizeRaces, yearsOf, type DashFilter } from "@/utils/raceDashboard";
import useRaceStore from "@/stores/racesStore";
import useRiderStore from "@/stores/ridersStore";
import { initIndexedDB } from "@/stores/indexDb/indexedDbHelper";
import { seedDemoRace, DEMO_RACE_UUID } from "@/utils/demoSeed";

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

export function useRaceList() {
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

  /** A new dashboard filter starts the finished list from its first page again. */
  const applyFilter = (f: DashFilter) => { setDashFilter(f); setFinishedShown(FINISHED_PAGE); };
  const cycleSort = () => setSortBy((s) => SORT_CYCLE[(SORT_CYCLE.indexOf(s) + 1) % SORT_CYCLE.length]);

  return {
    addNewRace, setAddNewRace, gate, setGate, syncThenCreate, requestCreate,
    showDownload, setShowDownload, showAll, setShowAll,
    search, setSearch, sortBy, cycleSort, sortLabel: SORT_LABEL[sortBy],
    showFavoritesOnly, setShowFavoritesOnly,
    dashFilter, applyFilter, showFilter, setShowFilter,
    finishedShown, showMoreFinished: () => setFinishedShown((n) => n + FINISHED_PAGE),
    races, riderCounts, isEmpty, dash, dashYears, allFiltered, getRaces,
    handleToggleFavorite, handleDeleteRace, handleLoadDemo, loadingDemo,
  };
}

export type RaceListModel = ReturnType<typeof useRaceList>;
