/**
 * Entry of the simulator's app frame (simulator-app.html). ORDER MATTERS: isolate and install the
 * clock first, and only then load app code (dynamic import), so no module ever sees real storage.
 */
import { isolate } from "../sandbox/isolate";
import { createClock, installClock, todayAt } from "../sandbox/clock";
import { PREFERENCE_KEYS, SIM_BOOT_KEY } from "../sandbox/keys";
import { isStageId, STAGE_TIME, type StageId } from "../stages";

export interface Boot {
  stage: StageId;
  /** Start the stage over from its prepared data (new stage, Reset). */
  fresh: boolean;
  /** Start of a simulator session: copy the judge's display preferences. */
  newSession: boolean;
}

function readBoot(realSession: Storage): Boot {
  try {
    const v = JSON.parse(realSession.getItem(SIM_BOOT_KEY) ?? "{}") as Partial<Boot>;
    return { stage: isStageId(v.stage) ? v.stage : "full", fresh: v.fresh !== false, newSession: v.newSession === true };
  } catch {
    return { stage: "full", fresh: true, newSession: false };
  }
}

async function start() {
  // Opened on its own: go to the simulator, which has the controls and the TRAINING MODE bar.
  if (window.top === window.self) {
    window.location.replace(`${import.meta.env.BASE_URL}simulator.html`);
    return;
  }
  const boot = readBoot(window.sessionStorage);
  window.sessionStorage.setItem(SIM_BOOT_KEY, JSON.stringify({ stage: boot.stage, fresh: false }));
  const { realLocal } = isolate();

  if (boot.newSession) {
    localStorage.clear();
    for (const key of PREFERENCE_KEYS) {
      const value = realLocal.getItem(key);
      if (value != null) localStorage.setItem(key, value);
    }
  } else if (boot.fresh) {
    // Per-race leftovers (action log, Joker cards, keypad history) go; preferences stay.
    const keep = new Set<string>(PREFERENCE_KEYS);
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const key = localStorage.key(i)!;
      if (!keep.has(key)) localStorage.removeItem(key);
    }
  }
  if (boot.fresh) {
    try {
      const root = await navigator.storage.getDirectory();
      for await (const name of (root as unknown as { keys(): AsyncIterable<string> }).keys()) {
        await root.removeEntry(name, { recursive: true });
      }
    } catch {
      /* no private file storage in this browser: nothing was kept there */
    }
  }

  const savedAt = Number(sessionStorage.getItem("clock"));
  const clock = createClock(!boot.fresh && savedAt ? savedAt : todayAt(STAGE_TIME[boot.stage]));
  installClock(clock);
  window.addEventListener("pagehide", () => sessionStorage.setItem("clock", String(clock.now())));

  const { run } = await import("./boot");
  await run(boot, clock);
}

void start().catch((e) => {
  console.error(e);
  document.body.textContent = `Training mode could not start: ${e instanceof Error ? e.message : String(e)}`;
});
