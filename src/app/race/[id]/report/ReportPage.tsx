import React, { useEffect } from "react";
import { useParams } from "react-router-dom";
import useRaceStore from "@/stores/racesStore";
import useCategoryStore from "@/stores/categoryStore";
import useRiderStore from "@/stores/ridersStore";
import { useLiveRaceRoom } from "@/services/live/liveRaceRoom";
import RaceTopBar from "../../components/raceSidebar/RaceTopBar";
import ReportPanel from "./ReportPanel";
import styles from "../board/boardPage.module.css";

/** Report as its own race screen (race sidebar). */
const ReportPage: React.FC = () => {
  const raceUuid = useParams().id as string;
  const race = useRaceStore((s) => s.races.find((r) => r.uuid === raceUuid));
  const getRaces = useRaceStore((s) => s.getRaces);
  const getCategories = useCategoryStore((s) => s.getCategories);
  const getRiders = useRiderStore((s) => s.getRiders);
  useLiveRaceRoom(raceUuid);

  // Direct loads must hydrate the stores: the figures are counted from them.
  useEffect(() => {
    void (async () => {
      if (!race) await getRaces();
      await getCategories(raceUuid);
      await getRiders(raceUuid);
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [raceUuid]);

  return (
    <>
      <RaceTopBar />
      <div className={styles.page}>
        <ReportPanel raceUuid={raceUuid} />
      </div>
    </>
  );
};

export default ReportPage;
