/**
 * The simulator's app frame: the REAL race screens over the prepared training race. Loaded only
 * after `main.ts` has isolated storage and network. No live client, cloud, analytics or ads.
 */
import React, { Suspense } from "react";
import ReactDOM from "react-dom/client";
import { HashRouter, Navigate, Route, Routes } from "react-router-dom";
import "../../i18n/i18n";
import "../../globals.css";
import Loader from "../../components/Loader";
import AppToasts from "../../components/toast/AppToasts";
import DesignLayer from "../../components/design/DesignLayer";
import RacePage from "../../race/[id]/page";
import HeatPage from "../../race/[id]/heat/[heatId]/page";
import StandingPage from "../../race/[id]/standing/[heatId]/page";
import ResultsPage from "../../race/[id]/results/ResultsPage";
import BoardPage from "../../race/[id]/board/BoardPage";
import useUIStore from "../../stores/uiStore";
import useRiderStore from "../../stores/ridersStore";
import { loadScenario, TRAINING_RACE_UUID } from "../data/scenarios";
import type { SimClock } from "../sandbox/clock";
import { createArrivalPlanner } from "../engine/arrivals";
import { liveWave, recordOnLiveScreen } from "../engine/liveScreen";
import type { ArrivalMode, SimController, StageId } from "../stages";
import type { Boot } from "./main";

const RACE = `/race/${TRAINING_RACE_UUID}`;

const STAGE_PATH: Record<StageId, string> = {
  full: RACE,
  schedule: RACE,
  checkin: RACE,
  start: RACE,
  live: `${RACE}/heat/1`,
  keypad: `${RACE}/heat/1`,
  board: `${RACE}/board`,
  finish: `${RACE}/heat/1`,
  results: `${RACE}/results`,
};

/** Check-In and Start live in a sheet over the Race screen: open it the way a judge does. */
function openSheet(testId: string, tries = 40) {
  const button = document.querySelector<HTMLElement>(`[data-testid="${testId}"]`);
  if (button) button.click();
  else if (tries > 0) setTimeout(() => openSheet(testId, tries - 1), 150);
}

function startArrivals(clock: SimClock): SimController {
  const planner = createArrivalPlanner();
  let paused = false;
  let speed = 1;
  let arrivals: ArrivalMode = "manual";
  let crossing: number[] = [];

  // Real time (setInterval is not affected by the simulated clock); at most one rider per tick.
  window.setInterval(() => {
    const wave = liveWave(window.location.hash);
    if (paused || wave == null) {
      crossing = [];
      return;
    }
    const riders = useRiderStore.getState().riders.filter((r) => r.raceUuid === TRAINING_RACE_UUID);
    const now = Date.now();
    const due = planner.due(riders, wave, now);
    if (arrivals === "manual") {
      crossing = due.map((a) => a.bib);
      return;
    }
    crossing = [];
    const next = due[0];
    if (!next) return;
    recordOnLiveScreen(next.bib);
    planner.postpone(next.riderId, now + 15_000); // replanned as soon as the lap is counted
  }, 250);

  const apply = () => clock.setRate(paused ? 0 : speed);
  return {
    status: () => ({ paused, speed, arrivals, clock: new Date().toTimeString().slice(0, 8), crossing }),
    setPaused: (v) => {
      paused = v;
      apply();
    },
    setSpeed: (v) => {
      speed = v;
      apply();
    },
    setArrivals: (v) => {
      arrivals = v;
    },
  };
}

export async function run(boot: Boot, clock: SimClock) {
  const root = document.documentElement;
  root.setAttribute("data-skin", localStorage.getItem("app-skin") ?? "classic");
  root.setAttribute("data-theme", localStorage.getItem("app-theme") ?? "light");
  localStorage.setItem("commissaire.jokerEnabled", "true"); // so the Joker can be practised

  if (boot.fresh) {
    await loadScenario(boot.stage);
    localStorage.setItem(`commissaire.liveEntryMode.${TRAINING_RACE_UUID}`, boot.stage === "keypad" ? "keypad" : "cards");
    window.location.hash = STAGE_PATH[boot.stage];
  }
  const raceModes: StageId[] = ["full", "schedule", "checkin", "start", "live", "keypad", "finish"];
  useUIStore.setState({ raceModeRace: raceModes.includes(boot.stage) ? TRAINING_RACE_UUID : null, selectedWave: 1 });

  ReactDOM.createRoot(document.getElementById("root")!).render(
    <HashRouter>
      <DesignLayer />
      <Suspense fallback={<Loader />}>
        <Routes>
          <Route path="/race/:id" element={<RacePage />} />
          <Route path="/race/:id/heat/:heatId" element={<HeatPage />} />
          <Route path="/race/:id/standing/:heatId" element={<StandingPage />} />
          <Route path="/race/:id/results" element={<ResultsPage />} />
          <Route path="/race/:id/board" element={<BoardPage />} />
          {/* There is only the training race: anything else leads back to it. */}
          <Route path="*" element={<Navigate to={RACE} replace />} />
        </Routes>
      </Suspense>
      <AppToasts />
    </HashRouter>
  );

  window.__simulator = startArrivals(clock);
  if (boot.fresh && boot.stage === "checkin") openSheet("wave-act-checkin-1");
  if (boot.fresh && boot.stage === "start") openSheet("wave-act-start-1");
}
