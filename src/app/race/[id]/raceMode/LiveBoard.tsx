import React, { useEffect, useState, useMemo, useRef } from "react";
import styles from "./liveBoard.module.css";
import { CategoryProps, RiderProps } from "@/types/types";
import useRiderStore from "@/stores/ridersStore";
import useRaceStore from "@/stores/racesStore";
import calculatePositions from "@/utils/calculatePosition";
import { parseClockTime, riderElapsedMs } from "@/utils/timeUtils";
import { riderInCategory, withCategoryLaps, buildSchedule, DEFAULT_WAVE_GAP_MINUTES } from "../schedule/Schedule";
import { buildCategoryResults } from "@/utils/boardResults";
import { Trophy, Flag, Zap, SlidersHorizontal, RefreshCw, List } from "lucide-react";
import { refreshRaceData } from "@/services/live/liveRaceRoom";
import { useBoardStyle } from "@/stores/boardStyleStore";
import DesignIconPicker from "@/components/design/DesignIconPicker";
import "./boardDesigns.css";

interface Props {
  raceUuid: string;
  waveNum: number;
  categories: CategoryProps[];
  /** Opened for one wave (e.g. from its card): scroll to it once the board is there. */
  scrollOnOpen?: boolean;
}

const MEDAL = ["🥇", "🥈", "🥉"];

// Extra columns the board can show (off by default — see loadVisibleFields).
// Mirrors the Results "Columns" picker (results/Results.tsx) so both screens
// read as one system.
type BoardField = "gap" | "speed";
const BOARD_FIELDS: { key: BoardField; label: string }[] = [
  { key: "gap", label: "Gap to leader" },
  { key: "speed", label: "Speed" },
];
const FIELDS_STORAGE_KEY = "boardVisibleFields";

function loadVisibleFields(): Set<BoardField> {
  try {
    const raw = localStorage.getItem(FIELDS_STORAGE_KEY);
    if (raw) {
      const arr = JSON.parse(raw) as BoardField[];
      return new Set(arr.filter((f) => BOARD_FIELDS.some((bf) => bf.key === f)));
    }
  } catch {
    /* ignore — fall through to default */
  }
  return new Set<BoardField>(); // off by default — keep the live board lean
}

function elapsedMs(rider: RiderProps): number {
  // Recorded crossing: absolute instants, same on every device (see riderElapsedMs).
  if (rider.timeArrive) return riderElapsedMs(rider) ?? Infinity;
  const start = parseClockTime(rider.timeStartRace);
  if (!start) return Infinity;
  const end = rider.timeArrive ? new Date(rider.timeArrive) : new Date();
  const ms = end.getTime() - start.getTime();
  return ms >= 0 ? ms : Infinity;
}

function elapsed(rider: RiderProps): string {
  const s = elapsedMs(rider);
  if (!isFinite(s)) return "—";
  const sec = Math.floor(s / 1000);
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const ss = sec % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, "0")}:${String(ss).padStart(2, "0")}`;
  return `${String(m).padStart(2, "0")}:${String(ss).padStart(2, "0")}`;
}

// "+M:SS" behind the category leader on elapsed time — always a time diff,
// never a lap count, even when the rider is a lap down (user req). Same
// definition as Results' fmtGap.
function fmtGap(leader: RiderProps | null, rider: RiderProps): string {
  if (!leader || rider.id === leader.id) return "—";
  const diffMs = elapsedMs(rider) - elapsedMs(leader);
  if (!isFinite(diffMs) || diffMs <= 0) return "—";
  const s = Math.floor(diffMs / 1000);
  return `+${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

function riderSpeedKph(rider: RiderProps): string {
  const laps = rider.lapsDetails;
  const kph = laps && laps.length > 0 ? laps[laps.length - 1].speed_kph : undefined;
  return kph != null ? `${kph.toFixed(1)} km/h` : "—";
}

const LiveBoard: React.FC<Props> = ({ raceUuid, waveNum, categories, scrollOnOpen = false }) => {
  const { riders, getRiders } = useRiderStore();
  const race = useRaceStore((s) => s.races.find((r) => r.uuid === raceUuid));
  const [filterCat, setFilterCat] = useState("all");
  const [podiumMode, setPodiumMode] = useState(false);
  const [podiumSizes, setPodiumSizes] = useState<Record<string, 3 | 5>>({});
  const [visibleFields, setVisibleFields] = useState<Set<BoardField>>(loadVisibleFields);
  const [showFieldMenu, setShowFieldMenu] = useState(false);
  // Global "Show all", and the categories whose own button says otherwise. Both are view state of this
  // component, so a results refresh keeps them (and a category that appears later follows the global one).
  const [showAll, setShowAll] = useState(false);
  const [flippedCats, setFlippedCats] = useState<Set<number>>(new Set());
  const [refreshing, setRefreshing] = useState(false);
  const boardStyle = useBoardStyle((st) => st.style);
  const setBoardStyle = useBoardStyle((st) => st.setStyle);
  const refresh = async () => {
    if (refreshing) return;
    setRefreshing(true);
    try {
      await refreshRaceData(raceUuid);
    } finally {
      setRefreshing(false);
    }
  };
  const isExpanded = (id: number) => showAll !== flippedCats.has(id);
  const toggleExpanded = (id: number) =>
    setFlippedCats((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  // A wave never filters the board - it just brings that wave's section into
  // view. Not on first mount (opening the Board must not jump the page), unless
  // the board was opened for that wave.
  const firstWaveRender = useRef(true);
  const hasSections = categories.length > 0;
  useEffect(() => {
    if (!hasSections) return;
    if (firstWaveRender.current) {
      firstWaveRender.current = false;
      if (!scrollOnOpen) return;
    }
    document.getElementById(`board-wave-${waveNum}`)?.scrollIntoView?.({ behavior: "smooth", block: "start" });
  }, [waveNum, hasSections, scrollOnOpen]);

  useEffect(() => { getRiders(raceUuid); }, [raceUuid, getRiders]);

  useEffect(() => {
    try {
      localStorage.setItem(FIELDS_STORAGE_KEY, JSON.stringify([...visibleFields]));
    } catch {
      /* storage unavailable — selection just won't persist */
    }
  }, [visibleFields]);

  const toggleField = (key: BoardField) =>
    setVisibleFields((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  // Only categories that have actually started (running/finished) belong on the
  // live board — riders from not-yet-started starts must not appear here.
  // The board always lists EVERY wave and category; not-started ones just read
  // "Race not started" (their riders are never ranked).
  const startedCategories = categories;
  // Laps resolved from the category so the board reads 0/5, not 0/? (BUGS.md #7)
  const waveRiders = withCategoryLaps(
    riders.filter(
      (r) => r.raceUuid === raceUuid && startedCategories.some((c) => riderInCategory(r, c))
    ),
    startedCategories
  );
  const positioned = calculatePositions([...waveRiders]);

  // Wave sections in schedule order; categories inside keep the finished-first order.
  const waveSections = useMemo(() => {
    const schedule = buildSchedule(categories, DEFAULT_WAVE_GAP_MINUTES);
    return [...schedule.keys()]
      .sort((x, y) => x - y)
      .map((wave) => {
        const startMap = schedule.get(wave)!;
        const time = [...startMap.keys()][0];
        const cats = [...startMap.values()].flat().sort((x, y) => {
          const xFin = x.status === "finished", yFin = y.status === "finished";
          if (xFin && yFin) return (y.finishedAt ?? 0) - (x.finishedAt ?? 0);
          if (xFin) return -1;
          if (yFin) return 1;
          return 0;
        });
        return {
          wave,
          time: time && time !== "TBD" ? time : null,
          cats: filterCat === "all" ? cats : cats.filter((c) => c.name === filterCat),
        };
      })
      .filter((w) => w.cats.length > 0);
  }, [categories, filterCat]);

  const getPodiumSize = (catName: string): 3 | 5 => podiumSizes[catName] ?? 3;
  const togglePodiumSize = (catName: string) =>
    setPodiumSizes((prev) => ({ ...prev, [catName]: prev[catName] === 5 ? 3 : 5 }));

  // A global choice clears every category's own choice. Pressing the active one again (nothing
  // overridden) goes back to the default short list.
  const noOverrides = flippedCats.size === 0 && Object.values(podiumSizes).every((n) => n === 3);
  const clearOverrides = () => {
    setFlippedCats(new Set());
    setPodiumSizes({});
  };
  const chooseTop3 = () => {
    setPodiumMode(!(podiumMode && !showAll && noOverrides));
    setShowAll(false);
    clearOverrides();
  };
  const chooseShowAll = () => {
    setShowAll(!(showAll && noOverrides));
    setPodiumMode(false);
    clearOverrides();
  };

  if (!categories.length) {
    return <div className={styles.empty}>No categories in this wave.</div>;
  }

  return (
    <div className={styles.container} data-board-style={boardStyle}>
      {/* Toolbar */}
      <div className={styles.toolbar} data-part="board-toolbar">
        <select
          className={styles.filterSelect}
          value={filterCat}
          onChange={(e) => setFilterCat(e.target.value)}
        >
          <option value="all">All categories</option>
          {startedCategories.map((c) => (
            <option key={c.id} value={c.name}>{c.name}</option>
          ))}
        </select>
        <div className={styles.fieldMenuWrap}>
          <button
            className={styles.fieldMenuBtn}
            onClick={() => setShowFieldMenu((v) => !v)}
            aria-haspopup="menu"
            aria-expanded={showFieldMenu}
            title="Choose columns"
            aria-label="Columns"
          >
            <SlidersHorizontal size={15} aria-hidden="true" /> <span className={styles.btnLabel}>Columns</span>
          </button>
          {showFieldMenu && (
            <>
              <div className={styles.fieldMenuOverlay} onClick={() => setShowFieldMenu(false)} />
              <div className={styles.fieldMenu} role="menu">
                <div className={styles.fieldMenuTitle}>Show columns</div>
                {BOARD_FIELDS.map((f) => (
                  <label key={f.key} className={styles.fieldMenuItem}>
                    <input
                      type="checkbox"
                      checked={visibleFields.has(f.key)}
                      onChange={() => toggleField(f.key)}
                    />
                    <span>{f.label}</span>
                  </label>
                ))}
              </div>
            </>
          )}
        </div>
        <button
          className={`${styles.podiumToggle} ${podiumMode ? styles.podiumToggleOn : ""}`}
          onClick={chooseTop3}
          aria-pressed={podiumMode}
          title="Top 3 in every category"
          data-testid="board-top3"
        >
          <Trophy size={15} aria-hidden="true" /> Top 3
        </button>
        <button
          type="button"
          className={`${styles.podiumToggle} ${showAll ? styles.podiumToggleOn : ""}`}
          onClick={chooseShowAll}
          aria-pressed={showAll}
          title="All results in every category"
          data-testid="board-show-all"
        >
          <List size={15} aria-hidden="true" /> Show all
        </button>
        <button
          type="button"
          className={styles.refreshBtn}
          onClick={refresh}
          disabled={refreshing}
          aria-label="Refresh"
          title="Refresh"
          data-testid="board-refresh"
        >
          <RefreshCw size={16} aria-hidden="true" className={refreshing ? styles.spin : undefined} />
        </button>
        <div data-part="design-picker"><DesignIconPicker value={boardStyle} onChange={setBoardStyle} testIdPrefix="board-design" groupLabel="BOARD design" /></div>
      </div>

      {waveSections.map((section) => (
        <section
          key={section.wave}
          id={`board-wave-${section.wave}`}
          className={styles.waveSection}
          data-testid={`board-wave-${section.wave}`}
        >
          <div
            className={styles.waveHeading}
            style={race?.waveColors?.[String(section.wave)] ? { borderLeft: `6px solid ${race.waveColors[String(section.wave)]}` } : undefined}
          >
            Wave {section.wave}{section.time ? ` · ${section.time}` : ""}
          </div>
          {section.cats.map((cat) => {
        const catRiders = positioned.filter((r) => riderInCategory(r, cat));
        const activeRiders = catRiders.filter((r) => !["DNF", "DSQ", "DNS"].includes(r.status));
        const finished = activeRiders.filter((r) => r.raceStatus === "finished").length;
        const onTrack  = activeRiders.filter((r) => r.raceStatus === "running").length;
        const allDone  = cat.status === "finished" || (activeRiders.length > 0 && onTrack === 0 && finished > 0);

        const podSize = getPodiumSize(cat.name);
        const candidates = [...activeRiders]
          .filter((r) => r.raceStatus === "running" || r.raceStatus === "finished")
          .sort((a, b) => (b.lapsCounter ?? 0) - (a.lapsCounter ?? 0) || (a.position_category ?? 999) - (b.position_category ?? 999));

        const display = podiumMode ? candidates.slice(0, podSize) : candidates.slice(0, 5);
        const leader = candidates[0] ?? null; // already place-ordered above
        // DNF/DSQ are shown (dropped from the race); DNS never started, so it's hidden.
        // (calculatePositions drops out-status riders, so read them from the raw list.)
        const catOut = waveRiders.filter(
          (r) => riderInCategory(r, cat) && ["DNF", "DSQ", "DNS"].includes(r.status)
        );
        const outRiders = catOut.filter((r) => ["DNF", "DSQ"].includes(r.status));

        return (
          <div key={cat.id} className={`${styles.catBlock} ${allDone ? styles.catBlockDone : ""}`} data-part="cat" style={{ "--cat": cat.color ?? "#8a94a6" } as React.CSSProperties}>
            <div className={`${styles.catHeader} ${allDone ? styles.catHeaderDone : ""}`} data-part="cat-head">
              <span className={styles.catDot} style={{ background: cat.color ?? "#ccc" }} />
              <span className={styles.catName}>
                {allDone && <span className={styles.flagIcon}><Flag size={13} /></span>}
                {cat.name}
              </span>
              {podiumMode && (
                <button
                  className={`${styles.podiumSizeBtn} ${podSize === 5 ? styles.podiumSize5 : ""}`}
                  onClick={() => togglePodiumSize(cat.name)}
                  title={`Top ${podSize} — click to toggle 3/5`}
                >
                  {podSize === 5 ? "Top 5" : "Top 3"}
                </button>
              )}
              <div className={styles.catStats}>
                {finished > 0 && <span className={styles.stat}>{allDone ? `${finished} fin` : <><Flag size={12} /> {finished}</>}</span>}
                {onTrack  > 0 && <span className={styles.stat}><Zap size={12} /> {onTrack}</span>}
              </div>
            </div>

            {(cat.laps ?? 0) > 0 && (() => {
              const maxLaps = catRiders.length > 0
                ? Math.max(0, ...catRiders.map((r) => r.lapsCounter || 0))
                : 0;
              return (
                <div className={styles.lapBar}>
                  {Array.from({ length: cat.laps! }, (_, i) => (
                    <div key={i} className={`${styles.lapSegment} ${i < maxLaps ? styles.lapSegmentDone : ""}`} />
                  ))}
                </div>
              );
            })()}

            {isExpanded(cat.id) ? (
              <div data-testid={`board-results-${cat.id}`}>
                {buildCategoryResults([...catRiders, ...catOut]).map(({ rider, position, label }) => (
                  <div
                    key={rider.id}
                    data-part="row" className={`${styles.row} ${position == null ? styles.outRow : rider.raceStatus === "finished" ? styles.finRow : styles.running}`}
                    data-testid="board-result-row"
                  >
                    <span className={styles.pos} data-part="pos">{position != null ? `P${position}` : "—"}</span>
                    <span className={styles.bib} data-part="bib">{rider.bibNumber}</span>
                    <span className={styles.name} dir="auto">{rider.lastName} {rider.firstName}</span>
                    {label ? (
                      <span className={styles.outTag} data-status={label}>{label}</span>
                    ) : (
                      <>
                        <span className={styles.laps}>{rider.lapsCounter ?? 0}/{rider.totalLaps ?? "?"}</span>
                        <span className={styles.time}>{elapsed(rider)}</span>
                      </>
                    )}
                  </div>
                ))}
              </div>
            ) : display.length === 0 ? (
              <div className={styles.noData}>{allDone ? "Race complete" : "Race not started"}</div>
            ) : (
              display.map((rider, i) => {
                const showMedal = podiumMode && i < 3;
                return (
                  <div
                    key={rider.id}
                    data-part="row" className={`${styles.row} ${rider.raceStatus === "finished" ? styles.finRow : styles.running} ${podiumMode && i < 3 ? styles[`rowP${i + 1}`] : ""}`}
                  >
                    <span className={styles.pos} data-part="pos">
                      {showMedal ? MEDAL[i] : `P${i + 1}`}
                    </span>
                    <span className={styles.bib} data-part="bib">{rider.bibNumber}</span>
                    <span className={styles.name}>{rider.lastName} {rider.firstName}</span>
                    <span className={styles.laps}>{rider.lapsCounter ?? 0}/{rider.totalLaps ?? "?"}</span>
                    {visibleFields.has("gap") && (
                      <span className={styles.gap}>{fmtGap(leader, rider)}</span>
                    )}
                    {visibleFields.has("speed") && (
                      <span className={styles.speed}>{riderSpeedKph(rider)}</span>
                    )}
                    <span className={styles.time}>{elapsed(rider)}</span>
                  </div>
                );
              })
            )}

            {catRiders.length + catOut.length > 0 && (
              <button
                type="button"
                className={styles.expandBtn}
                data-testid={`board-expand-${cat.id}`}
                aria-expanded={isExpanded(cat.id)}
                onClick={() => toggleExpanded(cat.id)}
              >
                {isExpanded(cat.id) ? `Top ${podiumMode ? podSize : 5}` : `All results (${catRiders.length + catOut.length})`}
              </button>
            )}

            {podiumMode && outRiders.length > 0 && (
              <div className={styles.outSummary}>
                {outRiders.map((r) => (
                  <span key={r.id} className={styles.outChip}>{r.status} {r.bibNumber}</span>
                ))}
              </div>
            )}
          </div>
        );
          })}
        </section>
      ))}
    </div>
  );
};

export default LiveBoard;
