import React, { useRef, useState, useEffect, useMemo, Suspense, lazy } from "react";
import { Lock } from "lucide-react";
import styles from "./race.module.css";
import useTabSwipe from "./useTabSwipe";
import tokens from "../../main/modern/tokens.module.css";
import modernStyles from "./modern/racePage.module.css";
import ModernRaceHeader from "./modern/ModernRaceHeader";
import { useAppearance } from "@/stores/appearanceStore";
import HeaderRace from "../components/headerRace/HeaderRace";
import ScheduleManage from "./raceMode/ScheduleManage";
import Loader from "@/components/Loader";
import { resolveRaceImage } from "@/utils/resolveRaceImage";
import RaceInfo from "../components/raceInfo/RaceInfo";
import useCategoryStore from "@/stores/categoryStore";
import useRaceStore from "@/stores/racesStore";
import useRiderStore from "@/stores/ridersStore";
import useUIStore from "@/stores/uiStore";
import Riders from "./riders/Riders";
// The Map tab pulls in Leaflet (~150 kB); load it only when opened (BUGS.md #1).
const Map = lazy(() => import("./map/Map"));
import Schedule from "./schedule/Schedule";
import Categories from "./categories/Categories";
import Info from "./info/Info";
import RaceMode from "./raceMode/RaceMode";
import WaveTimeline from "./raceMode/WaveTimeline";
import { useTranslation } from "react-i18next";
import EditRiders from "./editRiders/EditRiders";
import { useParams, useNavigate } from "react-router-dom";
import { useDataStore } from "@/stores/appStore";
import { DEMO_RACE_UUID, DEMO_LIVE_ONBOARD_KEY } from "@/utils/demoSeed";
// import RaceCloudPanel from "@/components/cloud/RaceCloudPanel"; // cloud tab hidden for now
import useCloudRaceSync from "@/hooks/useCloudRaceSync";
import { canForRace } from "@/services/cloud/permissions";
import { isRaceFinalized } from "@/utils/raceLock";
import { canViewScreen, isJudgeOnly, isLiveRace, LIVE_ACCESS_EVENT } from "@/services/live/liveBridge";
import { useLiveRaceRoom } from "@/services/live/liveRaceRoom";
// Multi-user (only with a configured server): sharing, members, sync state.
const SyncBadge = lazy(() => import("../../live/SyncBadge"));
const ShareRace = lazy(() => import("../../live/ShareRace"));
const LocalOnlyBadge = lazy(() => import("../../live/LocalOnlyBadge"));
const serverConfigured = !!import.meta.env.VITE_SERVER_URL;

const TABS = [
  "schedule",
  "categories",
  "riders",
  "map",
  // "cloud", // hidden for now
  "info"
] as const;
type Tab = (typeof TABS)[number];

/**
 * Tabs a FINALIZED race still shows. Schedule and Categories are setup tools
 * for a race that hasn't happened yet — on a closed race they'd offer edits
 * that silently do nothing, so they're dropped. Results lives in the race sidebar.
 */
const FINALIZED_TABS: Tab[] = ["riders", "map", "info"];

const NO_WAVES = new globalThis.Map<number, Map<string, never[]>>();
const NO_STATES = new globalThis.Map<number, "upcoming">();
const NO_RIDERS: never[] = [];

const Race: React.FC = () => {
  const params = useParams();
  const raceUuid = params?.id as string;
  const navigate = useNavigate();
  const [loading, setLoading] = useState(true);
  // Classic | Modern: presentation only. Both show the same race, tabs, actions and permissions.
  const modern = useAppearance((s) => s.appearance) === "modern";
  const [ridersEdit, setRidersEdit] = useState(false);

  const getRaces = useRaceStore((s) => s.getRaces);
  const races = useRaceStore((s) => s.races);
  const deleteRace = useRaceStore((s) => s.deleteRace);
  const deleteRidersByRace = useRiderStore((s) => s.deleteRidersByRace);
  const getCategories = useCategoryStore((s) => s.getCategories);
  const createCategoriesFromRiders = useCategoryStore(
    (s) => s.createCategoriesFromRiders
  );
  const categories = useCategoryStore((s) => s.categories);
  const { t } = useTranslation();
  const filteredCategories = categories.filter((c) => c.raceUuid === raceUuid);

  const isRaceMode = useUIStore((s) => s.raceModeRace === raceUuid);
  const setRaceModeRace = useUIStore((s) => s.setRaceModeRace);
  const [categoriesLoaded, setCategoriesLoaded] = useState(false);
  const { activeTab, setActiveTab } = useDataStore();
  // Shared race: re-render when this member's access changes (screens appear/disappear at once).
  const [, setAccessTick] = useState(0);
  useEffect(() => {
    const onAccess = () => setAccessTick((n) => n + 1);
    window.addEventListener(LIVE_ACCESS_EVENT, onAccess);
    return () => window.removeEventListener(LIVE_ACCESS_EVENT, onAccess);
  }, []);
  const live = isLiveRace(raceUuid);
  // 0.3.3: every view of a shared race (RACE / Check-In included, not only LIVE) is in the race's
  // live room, so other judges' changes (check-ins, statuses, bibs) arrive at once over the socket.
  // SyncBadge did this only outside Race mode — a judge who lands on RACE never joined.
  useLiveRaceRoom(raceUuid);

  // no-op unless this race is cloud-linked and the user is logged in
  useCloudRaceSync(raceUuid);

  // Demo onboarding: the demo seeds mid-race (Wave 1 live on course), so the
  // FIRST open of the demo race in a session jumps straight to the Live page.
  // One-shot via sessionStorage — the user can still navigate back afterwards.
  useEffect(() => {
    if (raceUuid !== DEMO_RACE_UUID) return;
    try {
      if (sessionStorage.getItem(DEMO_LIVE_ONBOARD_KEY)) return;
      sessionStorage.setItem(DEMO_LIVE_ONBOARD_KEY, "1");
    } catch {
      return;
    }
    navigate(`/race/${raceUuid}/heat/1`, { replace: true });
  }, [raceUuid, navigate]);

  const race = useMemo(
    () => races.find((r) => r.uuid === raceUuid) ?? null,
    [races, raceUuid]
  );

  useEffect(() => {
    const load = async () => {
      if (races.length === 0) await getRaces();
      setLoading(false);
    };
    load();
  }, [raceUuid, getRaces, races]);

  useEffect(() => {
    if (!loading && race) {
      getCategories(raceUuid).then((cats) => {
        if (!cats.length) createCategoriesFromRiders(raceUuid);
        setCategoriesLoaded(true);
      });
    }
  }, [loading, race, raceUuid, getCategories, createCategoriesFromRiders]);

  const resolvedImage = useMemo(() => resolveRaceImage(race?.image), [race]);
  const finalized = isRaceFinalized(race);

  // A finished race has no Start/Live phase left to enter. Race mode is UI
  // state that survives navigation, so a race finalized while it was on drops
  // back to Setup rather than rendering a start grid that can't start anything.
  useEffect(() => {
    if (finalized && isRaceMode) setRaceModeRace(null);
  }, [finalized, isRaceMode, setRaceModeRace]);

  // 0.3.2: a judge never sees Create (setup tabs, Info): the race opens on RACE,
  // a finished race on its Results. Re-checked when access arrives (accessTick).
  const judgeOnly = isJudgeOnly(raceUuid);
  useEffect(() => {
    if (!judgeOnly) return;
    if (finalized) navigate(`/race/${raceUuid}/results`, { replace: true });
    else if (!isRaceMode) setRaceModeRace(raceUuid);
  }, [judgeOnly, finalized, isRaceMode, raceUuid, setRaceModeRace, navigate]);

  // Editing riders is impossible once finalized — leave the editor if it's open.
  useEffect(() => {
    if (finalized && ridersEdit) setRidersEdit(false);
  }, [finalized, ridersEdit]);

  // Shared race: only the screens this member may view.
  const visibleTabs: readonly Tab[] = (finalized ? FINALIZED_TABS : TABS).filter(
    (tab) => canViewScreen(raceUuid, tab)
  );
  const activeTabSafe = (
    visibleTabs.includes(activeTab as Tab) ? activeTab : visibleTabs[0]
  ) as Tab;

  const swipe = useTabSwipe(visibleTabs, activeTabSafe, setActiveTab);
  // On a narrow screen the chosen tab is kept in view in the tab row (sideways only; the page does not jump).
  const tabsRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const row = tabsRef.current;
    const chosen = row?.querySelector('[aria-pressed="true"]');
    if (!row || !chosen || row.scrollWidth <= row.clientWidth) return;
    const to = chosen.getBoundingClientRect();
    const from = row.getBoundingClientRect();
    row.scrollLeft += to.left + to.width / 2 - (from.left + from.width / 2);
  }, [activeTabSafe]);

  if (loading) return <div className={styles.loading}>Loading race...</div>;
  if (!race) return <div className={styles.loading}>Race not found.</div>;

  return (
    <div
      className={modern ? `${styles.race} ${tokens.theme} ${tokens.keepAppZoom} ${modernStyles.modern}` : styles.race}
      data-appearance={modern ? "modern" : "classic"}
    >
      <HeaderRace>
        {isRaceMode && !finalized && <ScheduleManage raceUuid={race.uuid} categories={filteredCategories} />}
      </HeaderRace>
      {/* Hero (image + race card) belongs to Create only; Race mode goes straight to work. */}
      {!isRaceMode && (modern ? <ModernRaceHeader race={race} /> : (
      <div className={styles.top}>
        <div className={styles.imageWrapper}>
          <img
            src={resolvedImage}
            alt="Race"
            style={{
              position: "absolute",
              inset: 0,
              width: "100%",
              height: "100%",
              objectFit: "cover"
            }}
          />
        </div>
        <div className={styles.raceInfo}>
          <RaceInfo {...race} />
        </div>
      </div>
      ))}

      <div className={styles.bottom}>
        {isRaceMode && !finalized ? (
          categoriesLoaded && filteredCategories.length === 0 ? (
            // Nothing to run yet, and Race mode has no tabs: point at where riders are added.
            <>
            {/* The schedule is never empty: the day's timeline with the race start, then how to add riders */}
            <WaveTimeline schedule={NO_WAVES} states={NO_STATES} riders={NO_RIDERS} selected={-1} onSelect={() => {}} date={race.date} raceTime={race.time} />
            <div className={styles.emptyRace} data-testid="race-mode-empty" data-part="race-empty">
              <p dir="auto">{t("schedule.raceHasNoRiders", "This race has no riders yet.")}</p>
              <button
                type="button"
                className={styles.emptyRaceBtn}
                data-testid="race-mode-add-riders"
                onClick={() => { setActiveTab("riders"); setRaceModeRace(null); }}
              >
                {t("schedule.addRiders", "Add riders")}
              </button>
            </div>
            </>
          ) : (
            <RaceMode raceUuid={raceUuid} categories={filteredCategories.filter((c) => !c.ignored)} />
          )
        ) : (
          <>
            <div ref={tabsRef} className={styles.tabs} role="group" aria-label="Create sections" data-part="tabs">
              {visibleTabs.map((tab) => (
                <button
                  key={tab}
                  type="button"
                  className={`${styles.button} ${activeTabSafe === tab ? styles.activeTab : ""}`}
                  aria-pressed={activeTabSafe === tab}
                  onClick={() => setActiveTab(tab)}
                >
                  {tab.charAt(0).toUpperCase() + tab.slice(1)}
                </button>
              ))}
            </div>
            {finalized && (
              <div className={styles.finalBanner} data-testid="race-final-banner">
                <Lock size={16} className={styles.finalBannerIcon} aria-hidden="true" />
                <span>
                  <strong>Final results.</strong> This race was closed on{" "}
                  {new Date(race.finalized!.at).toLocaleDateString()} — results can be
                  viewed and exported, but not changed.
                </span>
              </div>
            )}
            {live && (
              <Suspense fallback={null}>
                <SyncBadge raceUuid={raceUuid} />
                <ShareRace raceUuid={raceUuid} raceName={race.name} />
              </Suspense>
            )}
            {serverConfigured && !live && raceUuid !== DEMO_RACE_UUID && (
              <Suspense fallback={null}>
                <LocalOnlyBadge raceUuid={raceUuid} />
                {!race.viewOnly && !finalized && <ShareRace raceUuid={raceUuid} raceName={race.name} />}
              </Suspense>
            )}
            <div className={styles.tabContent} {...swipe.handlers} data-slide={swipe.slide} data-editing={ridersEdit || undefined} data-testid="race-tab-content">
              {activeTabSafe === "schedule" && (
                <Schedule raceUuid={raceUuid} categories={filteredCategories} />
              )}
              {activeTabSafe === "categories" && (
                <Categories raceUuid={raceUuid} />
              )}
              {activeTabSafe === "riders" &&
                (ridersEdit && !finalized ? (
                  <EditRiders
                    raceUuid={raceUuid}
                    categories={filteredCategories}
                    onBack={() => setRidersEdit(false)}
                  />
                ) : (
                  <Riders
                    raceUuid={raceUuid}
                    categories={filteredCategories}
                    // No edit entry point at all on a finished race — the store
                    // would reject the writes anyway.
                    onEditMode={finalized ? undefined : () => setRidersEdit(true)}
                    readOnly={finalized}
                  />
                ))}
              {activeTabSafe === "map" && (
                <Suspense fallback={<Loader />}>
                  <Map raceUuid={raceUuid} />
                </Suspense>
              )}
              {/* Cloud tab hidden for now */}
              {activeTabSafe === "info" && (
                <Info
                  race={race}
                  onDeleteRace={async () => {
                    // A shared race's delete is decided by the server (creator deletes, anyone
                    // else only removes it from their own list), so no local permission check.
                    if (!isLiveRace(raceUuid) && !canForRace(raceUuid, "DELETE_RACE")) {
                      alert("No permission to delete this race");
                      return;
                    }
                    // Race first: `deleteRace` already purges this race's
                    // riders and categories from IndexedDB, and removing the
                    // race lifts the finalized lock so the Zustand-cache
                    // cleanup below isn't rejected for a finished race.
                    if (isLiveRace(raceUuid)) {
                      // Shared race (server keeps every row): the owner deleting an ACTIVE race
                      // removes it for everyone; a finished race, or a member's delete, only
                      // hides it for this user. Offline, the delete is queued; the copy goes now.
                      const live = await import("@/services/live/liveClient");
                      try {
                        // Not the creator, or a finished race: the server only hides it for this
                        // user ("hidden"). The confirm already said so — no extra message.
                        await live.deleteSharedRace(raceUuid);
                      } catch (e) {
                        alert(`Could not delete the race: ${e instanceof Error ? e.message : String(e)}`);
                        return;
                      }
                      navigate("/main");
                      return;
                    }
                    await deleteRace(raceUuid);
                    await deleteRidersByRace(raceUuid);
                    // Back to the races list, NOT the marketing landing. /main
                    // shows the list when races remain, or its Create-Race /
                    // Use-Demo empty view when this was the last one (user req).
                    navigate("/main");
                  }}
                />
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
};

export default Race;
