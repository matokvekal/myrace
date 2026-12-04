import ClassicHeader from "../../classic/ClassicHeader";
import { useAppearance } from "@/stores/appearanceStore";
import { useSideMenu } from "./useSideMenu";
import { useModernViews } from "../../useModernViews";

/** Header + side menu of My Races, in the chosen appearance. */
function HeaderMain({ raceCount = 0, onCreateRace }: { raceCount?: number; onCreateRace?: () => void }) {
  const menu = useSideMenu();
  const wanted = useAppearance((s) => s.appearance) === "modern";
  const { views, failed } = useModernViews(wanted);
  if (!wanted || failed) return <ClassicHeader menu={menu} />;
  return views ? <views.Header menu={menu} raceCount={raceCount} onCreateRace={onCreateRace} /> : null;
}

export default HeaderMain;
