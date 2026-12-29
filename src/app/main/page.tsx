import { useEffect, Suspense, lazy } from "react";
import { useModernViews } from "./useModernViews";
import styles from "./main.module.css";
import tokens from "./modern/tokens.module.css";
import AddRace from "./addRace/AddRace";
import HeaderMain from "./components/headerMain/HeaderMain";
import CreateRaceGate from "./components/createRaceGate/CreateRaceGate";
import RaceFilterModal from "./components/raceFilter/RaceFilterModal";
import DownloadRace from "./components/downloadRace/DownloadRace";
import ClassicHome from "./classic/ClassicHome";
import { useCatalogView } from "@/stores/catalogViewStore";
import { useLiveAccount } from "../live/useLiveAccount";
import { useRaceList } from "./useRaceList";
import { useAppearance } from "@/stores/appearanceStore";

// The signed-in account's races from the server, every visit, with a visible state.
const AccountSync = lazy(() => import("../live/AccountSync"));
const serverConfigured = !!import.meta.env.VITE_SERVER_URL;

/**
 * My Races. One model (useRaceList) and one set of dialogs for both appearances; switching Classic / Modern only
 * swaps the presentation, so it never touches race data.
 */
const MainPage = () => {
  const model = useRaceList();
  const wanted = useAppearance((s) => s.appearance) === "modern";
  const { views, failed } = useModernViews(wanted);
  // Modern that can't be downloaded (first visit without a connection) leaves Classic on screen.
  const modern = wanted && !failed;
  // The saved layout belongs to the signed-in account.
  const userId = useLiveAccount().user?.id;
  const loadView = useCatalogView((s) => s.load);
  useEffect(() => loadView(userId), [userId, loadView]);
  const { addNewRace, setAddNewRace, gate, setGate, syncThenCreate, showFilter, setShowFilter, showDownload, setShowDownload } = model;

  if (addNewRace) {
    return <AddRace setAddNewwRace={setAddNewRace} />;
  }

  return (
    <div className={modern ? `${styles.main} ${tokens.theme}` : styles.main} data-appearance={modern ? "modern" : "classic"}>
      <HeaderMain raceCount={model.races.length} onCreateRace={() => void model.requestCreate()} />
      <CreateRaceGate state={gate} onRetry={() => void syncThenCreate()} onCancel={() => setGate(null)} />
      {serverConfigured && (
        <Suspense fallback={null}>
          <div style={{ padding: "8px 16px 0", display: "flex", flexDirection: "column", gap: 8 }}>
            <AccountSync />
          </div>
        </Suspense>
      )}

      {modern ? (
        views && <views.Home model={model} />
      ) : (
        <ClassicHome model={model} />
      )}

      {showFilter && <RaceFilterModal filter={model.dashFilter} years={model.dashYears} onChange={model.applyFilter} onClose={() => setShowFilter(false)} />}

      {showDownload && (
        <DownloadRace
          onClose={() => setShowDownload(false)}
          onSuccess={() => {
            model.getRaces();
            setShowDownload(false);
          }}
        />
      )}
    </div>
  );
};

export default MainPage;
