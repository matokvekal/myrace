import React, { useRef, useState, useEffect, useMemo, useReducer } from "react";
import BibBadge from "@/components/ui/BibBadge";
import styles from "./racingRider.module.css";
import { RiderProps } from "@/types/types";
import { formatTime, parseClockTimeMs } from "@/utils/timeUtils";
import { useSkin } from "@/hooks/useSkin";
import { useLiveCardsStyle } from "@/stores/liveCardsStyleStore";
import { useBoardHold } from "@/stores/boardHoldStore";
import { Bell } from "lucide-react";
import { toPhaseRider } from "@/utils/linkedGroups";
import { riderPhase, NO_GROUP_PHASE, type RiderPhase } from "../../../../../shared/race/finishPhases";
import { getColorLuminance } from "@/utils/colorUtils";
import { useOnScreen, useTick } from "@/utils/liveTicker";

interface Props {
  rider: RiderProps;
  color: string;
  /** Bell / flag phase from the category or Finish Group (shared/race/finishPhases). */
  phase?: RiderPhase;
  isFlashing?: boolean;
  /**
   * Lap recorded, but the board hold is keeping the card in place until the
   * arrivals stop. Without a marker the commissaire can't tell a tapped card
   * from an untapped one — the drop to the bottom used to be the confirmation.
   */
  isRecorded?: boolean;
  raceEnded?: boolean;
  /**
   * UCI 80% / LAPPED: this rider may have to be removed (derived from the crossings, never stored; the
   * commissaire decides). null/absent = nothing to show: the card is exactly as before.
   */
  uciAlert?: "pct80" | "lapped" | null;
  /**
   * A single tap, with the moment it happened (the card waits 300 ms to rule out a double-tap).
   * The card is memoized: pass STABLE callbacks (they receive the rider), not per-render closures.
   */
  onClick: (rider: RiderProps, tappedAt?: Date) => void;
  onDoubleClick: (rider: RiderProps) => void;
  /** The minimum lap interval in force (race setting, or RECAP's): the card locks for it after a lap. */
  minLapMs?: number;
}

type Pt = { x: number; y: number };

// Geometry of the perimeter of a rounded rect (w x h, corner radius r),
// starting at top-center ("the start line") and walking clockwise. Used to
// trace the pace ring directly on the card's actual edge. The card's height
// is only a *minimum* (racingRider.module.css `.rider` uses min-height, not
// height) and its border-radius differs by skin (16px classic, 12px gaming),
// so the geometry is computed from
// the card's real measured size, not assumed constants.
function roundedRectGeometry(w: number, h: number, r: number) {
  const straightX = w / 2 - r;
  const straightY = h - 2 * r;
  const straightBottom = w - 2 * r;
  const arc = (Math.PI / 2) * r;
  const segs = [straightX, arc, straightY, arc, straightBottom, arc, straightY, arc, straightX];
  const total = segs.reduce((a, b) => a + b, 0);

  const pointAt = (t: number): Pt => {
    let d = ((t % total) + total) % total;
    if (d <= segs[0]) return { x: w / 2 + d, y: 0 };
    d -= segs[0];
    if (d <= segs[1]) {
      const a = -Math.PI / 2 + (d / segs[1]) * (Math.PI / 2);
      return { x: w - r + r * Math.cos(a), y: r + r * Math.sin(a) };
    }
    d -= segs[1];
    if (d <= segs[2]) return { x: w, y: r + d };
    d -= segs[2];
    if (d <= segs[3]) {
      const a = (d / segs[3]) * (Math.PI / 2);
      return { x: w - r + r * Math.cos(a), y: h - r + r * Math.sin(a) };
    }
    d -= segs[3];
    if (d <= segs[4]) return { x: w - r - d, y: h };
    d -= segs[4];
    if (d <= segs[5]) {
      const a = Math.PI / 2 + (d / segs[5]) * (Math.PI / 2);
      return { x: r + r * Math.cos(a), y: h - r + r * Math.sin(a) };
    }
    d -= segs[5];
    if (d <= segs[6]) return { x: 0, y: h - r - d };
    d -= segs[6];
    if (d <= segs[7]) {
      const a = Math.PI + (d / segs[7]) * (Math.PI / 2);
      return { x: r + r * Math.cos(a), y: r + r * Math.sin(a) };
    }
    d -= segs[7];
    return { x: r + d, y: 0 };
  };

  return { total, pointAt };
}

// SVG path for the same rounded-rect perimeter, starting at top-center and
// going clockwise (sweep-flag 1) — must match roundedRectGeometry's pointAt(0)
// and direction of travel exactly, since the tip marker's rotation is derived
// from that geometry and is overlaid on this path.
function roundedRectPathD(w: number, h: number, r: number): string {
  return [
    `M ${w / 2} 0`,
    `L ${w - r} 0`,
    `A ${r} ${r} 0 0 1 ${w} ${r}`,
    `L ${w} ${h - r}`,
    `A ${r} ${r} 0 0 1 ${w - r} ${h}`,
    `L ${r} ${h}`,
    `A ${r} ${r} 0 0 1 0 ${h - r}`,
    `L 0 ${r}`,
    `A ${r} ${r} 0 0 1 ${r} 0`,
    `Z`,
  ].join(" ");
}

// No inset — the ring traces the card's actual outer edge (cardSize comes
// from offsetWidth/offsetHeight, which already includes the border), so it
// reads as the card's own border lighting up rather than a frame drawn
// inside it. Gaming-skin card radius is 12px; match it exactly.
const PACE_RING_CARD_RADIUS = { classic: 16, gaming: 12 };
/** The Sunlight / Night / Metallic cards have squarer corners (liveCards.css). */
const STYLED_CARD_RADIUS = { classic: 8, gaming: 12 };
const PACE_RING_INSET = 0;

/** The pace ring / tip move every 30 s (they used to every 10 s); laps and visibility update them at once. */
export const PACE_TICK_MS = 30_000;

/**
 * "Since arrive" clock: its own tiny component, so the once-a-second tick re-renders
 * one text cell instead of the whole card — and only while the card is on screen.
 */
const SinceArrive: React.FC<{ baseline: number; active: boolean }> = ({ baseline, active }) => {
  const tick = useTick(1000, active);
  const now = active ? tick : Date.now();
  // The shared tick can be up to 1 s older than a lap just recorded: never show a negative time.
  return <>{formatTime(Math.max(0, now - baseline) / 1000)}</>;
};

const RacingRider: React.FC<Props> = ({ rider, color, phase: groupPhase, isFlashing = false, isRecorded = false, raceEnded = false, uciAlert = null, onClick, onDoubleClick, minLapMs }) => {
  const clickCountRef = useRef<number>(0);
  const clickTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const { skin } = useSkin();
  const isPro = skin === "gaming";

  // Measure the card's real rendered box (not the min-height default) so the
  // pace ring traces its actual edge instead of drifting off it when content
  // pushes the card taller. Both skins.
  const cardRef = useRef<HTMLDivElement>(null);
  const [cardSize, setCardSize] = useState<{ w: number; h: number }>({ w: 76, h: 84 });
  useEffect(() => {
    if (!cardRef.current) return;
    const el = cardRef.current;
    const ro = new ResizeObserver(() => {
      setCardSize({ w: el.offsetWidth, h: el.offsetHeight });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const original = useLiveCardsStyle((s) => s.style === "original");
  const radii = original ? PACE_RING_CARD_RADIUS : STYLED_CARD_RADIUS;
  const cardRadius = isPro ? radii.gaming : radii.classic;

  const paceRingW = Math.max(cardSize.w - PACE_RING_INSET * 2, cardRadius * 2 + 1);
  const paceRingH = Math.max(cardSize.h - PACE_RING_INSET * 2, cardRadius * 2 + 1);
  const paceRingR = cardRadius - PACE_RING_INSET;
  const paceRingGeometry = useMemo(
    () => roundedRectGeometry(paceRingW, paceRingH, paceRingR),
    [paceRingW, paceRingH, paceRingR]
  );
  const paceRingPathD = useMemo(
    () => roundedRectPathD(paceRingW, paceRingH, paceRingR),
    [paceRingW, paceRingH, paceRingR]
  );

  // What the official shows this rider at their NEXT crossing: BELL (bell
  // next), FLAG (finish next) — or Finished (their own finish is recorded).
  // Laps to go follow the phase, not target − laps.
  const phase = groupPhase ?? riderPhase(toPhaseRider(rider), NO_GROUP_PHASE);
  const hasFinished = phase.icon === "finished";
  const showBell = phase.icon === "bell";
  const showStripes = phase.icon === "flag";

  // Live ticking clock: how long since this rider last crossed (or since race start if never).
  // Only ticks once the race has actually started — before that the card shows a frozen 00:00.
  // Off-screen cards don't tick at all (Task 4); everything is derived from timestamps, so
  // the card is exact again the moment it scrolls back in.
  const hasStarted = rider.raceStatus === "running" || rider.raceStatus === "finished";
  const onScreen = useOnScreen(cardRef);
  const [visibleAt, setVisibleAt] = useState(() => Date.now());
  const wasOnScreen = useRef(onScreen);
  useEffect(() => {
    if (onScreen && !wasOnScreen.current) setVisibleAt(Date.now()); // back on screen: recompute now
    wasOnScreen.current = onScreen;
  }, [onScreen]);
  const sinceArriveBaseline = parseClockTimeMs(rider.timeArrive) ?? parseClockTimeMs(rider.timeStartRace);
  const showsClock = hasStarted && sinceArriveBaseline != null;

  // Last completed lap's time — read straight from lapsDetails (the authoritative,
  // per-lap history) rather than the separately-tracked elapsedLastLap field, which
  // can end up stale/blank depending on which code path last touched the rider.
  const lastLap = rider.lapsDetails && rider.lapsDetails.length > 0
    ? rider.lapsDetails[rider.lapsDetails.length - 1]
    : null;
  const lastLapTime = lastLap?.lapTime ?? rider.elapsedLastLap ?? null;

  // Pace border (both skins): how far into an "expected" lap (paced off the rider's own
  // last lap) they are right now, traced clockwise around the card's edge starting
  // top-center. Sampled on a shared 30 s tick (all cards move together), and recomputed
  // from timestamps at once when the card comes on screen or the rider crosses the line.
  const paceTick = useTick(PACE_TICK_MS, hasStarted && onScreen);
  const paceNow = Math.max(paceTick, visibleAt, sinceArriveBaseline ?? 0);

  const lastLapMs = lastLap ? new Date(lastLap.endTime).getTime() - new Date(lastLap.startTime).getTime() : null;
  const paceSinceArriveMs = hasStarted && sinceArriveBaseline != null ? paceNow - sinceArriveBaseline : null;
  const paceProgress = hasStarted && lastLapMs && lastLapMs > 0 && paceSinceArriveMs != null
    ? paceSinceArriveMs / lastLapMs
    : null;
  const paceOverdue = paceProgress != null && paceProgress >= 1;

  // Length along the ring that's "elapsed" — clamped to a full lap. Overdue
  // clamps to exactly `total`, which (via pointAt's modulo) lands the tip
  // marker back at t=0 — the top-center start line — so the same marker that
  // tracks the rider mid-lap doubles as the "still waiting" cue once they're
  // late, with no separate position to compute.
  const { total: paceRingTotal, pointAt: paceRingPointAt } = paceRingGeometry;
  const paceElapsedLen = paceProgress != null ? Math.min(paceProgress, 1) * paceRingTotal : null;

  // Direction-of-travel marker: a small triangle-in-circle at the tip of the
  // elapsed line, rotated to point the way the ring is being traced (always
  // clockwise) so the commissaire can read direction at a glance, not just
  // position. Angle comes from sampling the path just behind the tip — the
  // ring is always walked in the +t direction, so (tip - justBehind) is the
  // local tangent.
  const paceTip = paceElapsedLen != null ? paceRingPointAt(paceElapsedLen) : null;
  const paceTipAngleDeg = useMemo(() => {
    if (paceElapsedLen == null) return 0;
    const eps = 0.75;
    const a = paceRingPointAt(paceElapsedLen - eps);
    const b = paceRingPointAt(paceElapsedLen + eps);
    return (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI;
  }, [paceElapsedLen, paceRingPointAt]);

  const bgStyle = color;
  // Ink that reads on this category colour: dark on light colours (yellow, orange,
  // light blue…), light on dark ones. 0.179 is where black and white give equal
  // contrast (WCAG), so orange gets dark text — the old 0.5 cut gave it white.
  const ink = getColorLuminance(color) / 255 > 0.179 ? "dark" : "light";

  // Single source of truth for tap disambiguation: the browser always eventually fires
  // a 'click' event, for touch and mouse alike (the viewport meta tag already kills the
  // old 300ms mobile click delay). A separate touchend-based detector used to run in
  // parallel with this one — two independent state machines reacting to the same taps —
  // which could desync and swallow a double-tap on active (still-racing) riders.
  // Minimum-lap cooldown, from the recorded arrival (persisted, so it survives a
  // refresh): the same timeArrive + minimum the lap engine checks. While it runs a
  // single tap does nothing (no "wait" message) and the card holds its pressed
  // look (the :active style); double-tap (details) still works,
  // and the engine keeps its own check for bib entry / voice.
  // Cooldown and cover are derived from the recorded arrival; the card re-renders once at
  // each of their ends (a timer to that moment) instead of every second.
  const [renderTick, rerender] = useReducer((x: number) => x + 1, 0);
  const now = Date.now();
  const arriveMs = rider.timeArrive ? new Date(rider.timeArrive).getTime() : null;
  const running = rider.raceStatus === "running";
  const cooldownUntil = minLapMs && arriveMs != null && running ? arriveMs + minLapMs : 0;
  const coolingDown = cooldownUntil > now;

  // Card cover: also from the recorded arrival, so it survives a refresh and an
  // undo clears it. Keeps showing after the board hold has dropped the card.
  const coverMs = useBoardHold((s) => s.coverMs);
  const coverUntil = arriveMs != null && running ? arriveMs + coverMs : 0;
  const covered = coverUntil > now;
  useEffect(() => {
    const t = Date.now();
    const next = [cooldownUntil, coverUntil].filter((x) => x > t);
    if (next.length === 0) return;
    const h = setTimeout(rerender, Math.min(...next) - t + 15);
    return () => clearTimeout(h);
  }, [cooldownUntil, coverUntil, renderTick]);

  const handleClick = (e: React.MouseEvent) => {
    clickCountRef.current++;

    if (clickCountRef.current === 1) {
      const tappedAt = new Date(); // the passage time is the tap, not the end of the wait
      // Wait to see if a second click comes within 300ms
      if (clickTimeoutRef.current) clearTimeout(clickTimeoutRef.current);
      clickTimeoutRef.current = setTimeout(() => {
        if (clickCountRef.current === 1 && !coolingDown) {
          onClick(rider, tappedAt); // Single click (the new arrival resets the clock and the ring at once)
        }
        clickCountRef.current = 0;
      }, 300);
    } else if (clickCountRef.current === 2) {
      // Double click detected
      if (clickTimeoutRef.current) clearTimeout(clickTimeoutRef.current);
      onDoubleClick(rider);
      clickCountRef.current = 0;
    }
  };

  const glowClass = isFlashing ? styles.flash : "";

  // Podium medal: tint the category-position badge gold / silver / bronze so the
  // commissaire can pick out the top 3 of EVERY category at a glance across a
  // wall of cards. Gentle by design — no new element, just the number you
  // already show, coloured. Gold pops (the real leader); silver/bronze stay calm.
  const catPos = rider.position_category;
  const medalClass =
    catPos === 1 ? styles.posGold :
    catPos === 2 ? styles.posSilver :
    catPos === 3 ? styles.posBronze : "";

  return (
    <div
      ref={cardRef}
      data-testid={`racing-rider-${rider.bibNumber}`}
      data-laps={`${rider.lapsCounter}/${rider.totalLaps}`}
      data-recorded={isRecorded ? "true" : undefined}
      data-cooldown={coolingDown ? "true" : undefined}
      data-covered={covered ? "true" : undefined}
      data-ink={ink}
      data-part="card"
      data-digits={rider.bibNumber ? String(rider.bibNumber).length : 1}
      data-ontrack={raceEnded ? "true" : undefined}
      className={`${styles.rider} ${glowClass} ${isRecorded || covered ? styles.recorded : ""} ${raceEnded ? styles.onTrack : ""} ${uciAlert ? styles.uciAlerted : ""}`}
      data-uci-alert={uciAlert ?? undefined}
      style={{ background: bgStyle, "--glow-color": color } as React.CSSProperties}
      onClick={handleClick}
      onDoubleClick={(e) => { e.preventDefault(); }}
    >
      {isRecorded && (
        <div className={styles.recordedTick} title="Lap recorded — card moves down when the arrivals stop">
          ✓
        </div>
      )}
      {paceElapsedLen != null && (
        <svg
          className={styles.paceRing}
          aria-hidden="true"
          width={cardSize.w}
          height={cardSize.h}
          overflow="visible"
        >
          <g transform={`translate(${PACE_RING_INSET},${PACE_RING_INSET})`}>
            {/*
              Rider is overdue at the line once a full expected lap has elapsed
              since their last crossing. Keep the WHOLE ring solid (rather than
              collapsing to nothing) so the pace trail doesn't vanish — only
              the tip marker (which lands back at the top-center start line
              when overdue, see paceElapsedLen) switches to amber and blinks,
              a calm "still waiting for this rider" cue (user req).
            */}
            <path
              d={paceRingPathD}
              className={styles.paceRingPath}
              strokeDasharray={paceOverdue ? undefined : `${paceElapsedLen} ${Math.max(paceRingTotal - paceElapsedLen, 0)}`}
            />
            {paceTip && (
              <g
                transform={`translate(${paceTip.x},${paceTip.y}) rotate(${paceTipAngleDeg})`}
                className={paceOverdue ? styles.paceMarkerWaiting : styles.paceMarkerCurrent}
              >
                {/* Triangle points along +x by default — matches the ring's
                    own direction of travel at t=0, so the rotation above is
                    the only thing that ever needs to point it correctly. */}
                <circle r="5.5" className={styles.paceMarkerCircle} />
                <polygon points="-2,-2.6 -2,2.6 2.8,0" className={styles.paceMarkerTriangle} />
              </g>
            )}
          </g>
        </svg>
      )}
      {raceEnded && (
        <div className={styles.onTrackRibbon} title="Race ended — this rider is still on the track">
          ⚑ ON TRACK
        </div>
      )}
      {uciAlert && (
        <div className={styles.uciBadge} data-testid="uci-alert" data-rule={uciAlert} title={uciAlert === "lapped" ? "UCI lapped rider: the leader has lapped this rider. Double-tap to remove (the commissaire decides)." : "UCI 80% rule: this rider is 80% of the leader's first lap behind. Double-tap to remove (the commissaire decides)."}>
          {uciAlert === "lapped" ? "LAPPED" : "80%"}
        </div>
      )}
      {showBell && (
        <div className={styles.bellBadge} data-part="bell" data-testid="bell" title={`Give the bell at the next crossing (${rider.lapsCounter}/${rider.totalLaps})`}>
          <Bell size={16} color="#ffd60a" fill="#ffd60a" />
        </div>
      )}
      {showStripes && (
        <div className={styles.flagBadge} data-part="flag" data-testid="finish-flag" title={phase.finishPhase ? "Category finished: this rider finishes at the next crossing" : `Final lap: finish at the next crossing (${rider.lapsCounter}/${rider.totalLaps})`}>
          <div className={styles.flagCloth} />
          <div className={styles.flagPole} />
        </div>
      )}
      <div className={styles.bib} data-part="bib"><BibBadge rider={rider} /></div>
      {/* Timing panel: one integrated dark strip — laps and position, status, then times. */}
      <div className={styles.panel} data-part="panel">
        <div className={styles.panelTop}>
          <div className={styles.laps} data-part="laps">
            <span className={styles.lapsLabel}>finish:</span>
            <span className={styles.lapsValue}>{rider.lapsCounter}/{rider.totalLaps}</span>
          </div>
          <div className={`${styles.pos} ${medalClass ? styles.posMedal : ""} ${medalClass}`} data-part="pos" data-medal={medalClass ? catPos : undefined}>{catPos ?? "—"}</div>
        </div>
        {rider.totalLaps > 0 && (
          <div className={styles.remaining} data-part="remaining" data-state={hasFinished ? "finished" : phase.remaining === 1 || showStripes ? "last" : undefined}>
            {/* Category-wide signals override the rider's own count: once the
                leader is on the last lap everyone is, and once the leader has
                finished everyone finishes on the next crossing. */}
            {hasFinished ? 'Finished' : `${phase.remaining} left`}
          </div>
        )}
        {!hasStarted ? (
          <div className={styles.lapTime} data-part="times">
            <span className={styles.lapTimeCell}>00:00</span>
            <span className={styles.lapTimeCell}>00:00</span>
          </div>
        ) : (lastLapTime || showsClock) && (
          <div className={styles.lapTime} data-part="times">
            <span className={styles.lapTimeCell}>{lastLapTime ?? "--:--"}</span>
            <span className={styles.lapTimeCell}>
              {showsClock ? <SinceArrive baseline={sinceArriveBaseline!} active={onScreen} /> : "--:--"}
            </span>
          </div>
        )}
      </div>
    </div>
  );
};

/** Same values, field by field: the ranking and the page hand over fresh copies of unchanged riders. */
function sameRiderFields(a: RiderProps, b: RiderProps): boolean {
  if (a === b) return true;
  const ka = Object.keys(a) as (keyof RiderProps)[];
  if (ka.length !== Object.keys(b).length) return false;
  for (const k of ka) if (a[k] !== b[k]) return false;
  return true;
}
const samePhase = (a?: RiderPhase, b?: RiderPhase) =>
  a === b || (!!a && !!b && a.icon === b.icon && a.remaining === b.remaining && a.finishPhase === b.finishPhase && a.nextCrossingFinishes === b.nextCrossingFinishes);

/**
 * Task 5 (2026-11-15): a card re-renders only when what it shows changed. Every lap re-ranks
 * the race (fresh rider copies for everyone) and the page used to re-render each card on
 * every update; time-driven changes come from the card's own clocks (see liveTicker).
 */
export function sameCardProps(p: Props, n: Props): boolean {
  return (
    sameRiderFields(p.rider, n.rider) &&
    samePhase(p.phase, n.phase) &&
    p.color === n.color &&
    p.isFlashing === n.isFlashing &&
    p.isRecorded === n.isRecorded &&
    p.raceEnded === n.raceEnded &&
    p.uciAlert === n.uciAlert &&
    p.minLapMs === n.minLapMs &&
    p.onClick === n.onClick &&
    p.onDoubleClick === n.onDoubleClick
  );
}

export default React.memo(RacingRider, sameCardProps);
