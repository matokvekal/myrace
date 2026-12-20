/**
 * One implementation for the three Broadcast Animation modes; only the timings differ. A category's last ranking SHOWN is
 * remembered across page rotations, so a change that happened while it was off screen is presented when it returns
 * (within MEMORY_MS). Static data, stale data and first appearance never animate. Positions are always the feed's; in
 * the dynamic mode the previous order stays on screen for a moment first, with the movers marked.
 */
import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import type { LiveEntry } from "../../live/liveRanking";
import { prefersReducedMotion } from "../../live/useRankFlip";
import { findBattle, neighbourGaps, rankChanges, type Battle, type Mark } from "./story";

export type AnimationMode = "static" | "smooth" | "dynamic";

export const MOTION: Record<AnimationMode, { announce: number; slide: number; stagger: number; hold: number }> = {
  static: { announce: 0, slide: 0, stagger: 0, hold: 4_000 },
  smooth: { announce: 0, slide: 450, stagger: 0, hold: 1_200 },
  dynamic: { announce: 900, slide: 750, stagger: 220, hold: 2_000 },
};

export const MEMORY_MS = 90_000;

export interface Remembered {
  signature: string;
  ranking: LiveEntry[];
  final: Set<string>;
  gaps: Map<string, number>;
  battle: Battle | null;
  at: number;
}

export interface StoryContextValue {
  memory: Map<string, Remembered>;
  mode: AnimationMode;
}

export const StoryContext = createContext<StoryContextValue>({ memory: new Map(), mode: "smooth" });

export type StoryPhase = "idle" | "announce" | "move" | "settle";

export interface Story {
  rows: LiveEntry[];
  marks: Map<string, Mark>;
  phase: StoryPhase;
  battle: Battle | null;
  mode: AnimationMode;
}

const signatureOf = (ranking: LiveEntry[], final: Set<string>) =>
  ranking.map((e) => `${e.uuid}:${e.position ?? "-"}:${e.laps}:${e.elapsedMs ?? ""}:${final.has(e.uuid) ? 1 : 0}`).join("|");

export function useRankStory(key: string, ranking: LiveEntry[], final: Set<string>, shown: number, fresh: boolean): Story {
  const { memory, mode: chosen } = useContext(StoryContext);
  const mode: AnimationMode = prefersReducedMotion() ? "static" : chosen;
  const timing = MOTION[mode];
  const signature = signatureOf(ranking, final);
  const [state, setState] = useState<{ marks: Map<string, Mark>; phase: StoryPhase; old: LiveEntry[] | null; battle: Battle | null }>(() => ({
    marks: new Map(),
    phase: "idle",
    old: null,
    battle: memory.get(key)?.battle ?? findBattle(ranking),
  }));
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);

  useLayoutEffect(() => {
    const last = memory.get(key);
    if (last?.signature === signature) return;
    const battle = findBattle(ranking, last?.gaps);
    memory.set(key, { signature, ranking, final, gaps: neighbourGaps(ranking), battle, at: Date.now() });
    timers.current.forEach(clearTimeout);
    timers.current = [];
    const comparable = fresh && last && Date.now() - last.at <= MEMORY_MS;
    const marks = comparable && last ? rankChanges(last.ranking, ranking, shown, last.final, final) : new Map<string, Mark>();
    if (!marks.size) {
      setState({ marks, phase: "idle", old: null, battle });
      return;
    }
    const later = (fn: () => void, ms: number) => timers.current.push(setTimeout(fn, ms));
    const moveMs = timing.slide + timing.stagger * Math.max(0, marks.size - 1);
    const settle = () => {
      setState({ marks, phase: "settle", old: null, battle });
      later(() => setState({ marks: new Map(), phase: "idle", old: null, battle }), timing.hold);
    };
    const move = () => {
      setState({ marks, phase: "move", old: null, battle });
      later(settle, moveMs);
    };
    if (timing.announce && last) {
      setState({ marks, phase: "announce", old: last.ranking, battle });
      later(move, timing.announce);
    } else if (timing.slide) move();
    else settle();
    // `signature` stands for ranking + final; timing follows the mode.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, signature, fresh, shown]);

  // A mode change mid-story ends it; the board shows the current ranking at once.
  useEffect(() => {
    timers.current.forEach(clearTimeout);
    timers.current = [];
    setState((s) => (s.phase === "idle" ? s : { marks: new Map(), phase: "idle", old: null, battle: s.battle }));
  }, [chosen]);
  useEffect(() => () => timers.current.forEach(clearTimeout), []);

  const source = state.phase === "announce" && state.old ? state.old : ranking;
  return { rows: source.filter((e) => e.position != null).slice(0, shown), marks: state.marks, phase: state.phase, battle: state.battle, mode };
}

/** Slides rows (by data-uuid) from where they were to where they are, one after another in the dynamic mode. */
export function useSlide(box: RefObject<HTMLElement>, story: Story) {
  const places = useRef(new Map<string, number>());
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const timing = MOTION[story.mode];
    const rows = [...el.querySelectorAll<HTMLElement>("[data-uuid]")];
    for (const row of rows) {
      const uuid = row.dataset.uuid!;
      const was = places.current.get(uuid);
      const now = row.offsetTop;
      if (story.phase === "move" && was != null && was !== now && timing.slide && typeof row.animate === "function") {
        row.animate([{ transform: `translateY(${was - now}px)` }, { transform: "translateY(0)" }], {
          duration: timing.slide,
          delay: timing.stagger * (story.marks.get(uuid)?.order ?? 0),
          easing: "cubic-bezier(0.22, 0.8, 0.24, 1)",
          fill: "backwards",
        });
      }
    }
    places.current = new Map(rows.map((r) => [r.dataset.uuid!, r.offsetTop]));
  });
}
