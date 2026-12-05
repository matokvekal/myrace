/**
 * DEVELOPMENT ONLY — `/share/demo?view=tv&sim=3` on `npm run dev`: the real TV view fed with simulated data (no server,
 * no real race). Loaded only behind `import.meta.env.DEV`, so production builds don't contain it.
 *
 *   sim=1|3|6|9          number of categories
 *   phase=live|finish|before|between|finished
 *   top=5                places a category is fought for
 *   step=7               seconds between simulated line crossings (ranking changes)
 *   at=3                 freeze at one step
 *   layout=, theme=, animation=, tab=, spotlight=, ads=demo — the normal TV parameters
 */
import React, { useEffect, useMemo, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { AdScope } from "../../advertising/AdvertisingProvider";
import { shareTabFromParam } from "../../publicRefresh";
import { categoryKey, ridersByCategory, summarizeWaves } from "../../waves/activeWaves";
import { BroadcastView } from "../BroadcastView";
import { phaseOf } from "../core/snapshot";
import { finishSteps, SIM_STEPS, simRace, type SimPhase } from "./simData";

const PHASES: SimPhase[] = ["live", "finish", "before", "between", "finished"];

export default function Simulator() {
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const count = Number(params.get("sim")) || 3;
  const phase = PHASES.find((p) => p === params.get("phase")) ?? "live";
  const stepMs = Math.min(60, Math.max(2, Number(params.get("step")) || 7)) * 1000;
  const frozen = params.has("at") ? Number(params.get("at")) : null;
  const [origin] = useState(() => Date.now());
  const [tick, setTick] = useState(1);
  useEffect(() => {
    if (frozen != null) return;
    const t = setInterval(() => setTick((n) => n + 1), stepMs);
    return () => clearInterval(t);
  }, [stepMs, frozen]);
  const length = phase === "finish" ? finishSteps(count) : SIM_STEPS;
  const step = frozen ?? tick % length;
  const run = frozen != null ? 0 : Math.floor(tick / length);

  const data = useMemo(() => simRace(count, phase, step, origin, run), [count, phase, step, origin, run]);
  const waves = useMemo(() => summarizeWaves(data.categories, ridersByCategory(data.riders)), [data]);
  const ridersByCat = useMemo(() => ridersByCategory(data.riders), [data]);
  const categoriesByKey = useMemo(() => new Map(data.categories.map((c) => [categoryKey(c.name, c.subCategory), c])), [data]);
  const setParam = (key: string, value: string | null) =>
    setParams((p) => {
      const n = new URLSearchParams(p);
      if (value == null) n.delete(key);
      else n.set(key, value);
      return n;
    }, { replace: true });

  return (
    <AdScope scope={{ raceUuid: "sim", phase: phaseOf(data.race, waves) }}>
      <BroadcastView
        auto={!params.has("tab")}
        theme={params.get("theme")}
        layout={params.get("layout")}
        spotlight={params.get("spotlight")}
        animation={params.get("animation")}
        top={params.get("top")}
        onLinkParam={setParam}
        speed={Number(params.get("tvspeed")) || 1}
        race={data.race}
        tab={shareTabFromParam(params.get("tab"))}
        waves={waves}
        categories={data.categories}
        ridersByCat={ridersByCat}
        categoriesByKey={categoriesByKey}
        approvals={data.approvals}
        resultsApproval={null}
        clockOffsetMs={0}
        freshness="fresh"
        updatedAt={Date.now()}
        onSelectTab={(t) => setParam("tab", t)}
        onExit={() => navigate("/")}
      />
    </AdScope>
  );
}
