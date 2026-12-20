import React, { useState, useEffect, useRef, useMemo } from "react";
import { useNavigate } from "react-router-dom";
import WaveBlockedNotice from "./WaveBlockedNotice";
import { runningWaveOtherThan } from "@/utils/activeWave";
import styles from "./startManager.module.css";
import { CategoryProps, RiderProps } from "@/types/types";
import useCategoryStore from "@/stores/categoryStore";
import useRiderStore from "@/stores/ridersStore";
import useRaceStore from "@/stores/racesStore";
import Icons from "@/constants/Icons";
import Button from "@/components/ui/Button";
import { Plus, Edit2, GripVertical, X, Trash2, AlertTriangle, Play, Pause, Flag, ChevronUp, ChevronDown } from "lucide-react";
import { riderInCategory } from "../schedule/Schedule";
import { commitWaveStart } from "./commitWaveStart";
import { planWaveFinish } from "@/utils/waveFinish";
import { getCategoryBibIssues, describeBibIssues } from "@/utils/bibIssues";
import { canOnScreen, isLiveRace, liveAllows, liveDispatch } from "@/services/live/liveBridge";
import { statusLabel } from "@/utils/statusLabels";
import { useTranslation } from "react-i18next";
import { useAppearance } from "@/stores/appearanceStore";
import { useStartLayout } from "@/stores/startLayoutStore";
import StartViews, { type StartActions, type StartGroupView } from "./startModern/StartViews";
import { problemText, translateProblem, type StartProblem } from "./startProblems";
import modernStyles from "./startModern/startModern.module.css";

interface Props {
  raceUuid: string;
  waveNum: number;
  categories: CategoryProps[];
  /** Race-day bottom sheet: only who / when / Start Now · +1 Minute (same handlers). */
  simple?: boolean;
  /** Simple mode: "Fix" on a check-in warning opens Check-In. */
  onFixCheckIn?: () => void;
  /** "Back to Race" on the wave-in-progress notice (e.g. close the race-day sheet). */
  onBackToRace?: () => void;
  /** The commissaire already confirmed starting this wave alongside the one still on course (Race card notice). */
  overlapConfirmed?: boolean;
}

interface StartGroup {
  id: string;
  time: string;
  categoryIds: number[];
}

/** Normalize any time string to "HH:MM" for consistent grouping */
function normStartTime(t: string | null | undefined): string | null {
  if (!t) return null;
  const m = t.match(/^(\d{1,2}):(\d{2})/);
  return m ? `${m[1].padStart(2, "0")}:${m[2]}` : null;
}

/** Format seconds elapsed between now and a "HH:MM:SS" start string */
function formatElapsed(now: Date, startTimeStr: string | null | undefined): string {
  if (!startTimeStr) return "--:--";
  const [h, m, s = 0] = startTimeStr.split(":").map(Number);
  const startMs = new Date(now);
  startMs.setHours(h, m, s, 0);
  const diffSec = Math.max(0, Math.floor((now.getTime() - startMs.getTime()) / 1000));
  const hrs = Math.floor(diffSec / 3600);
  const mins = Math.floor((diffSec % 3600) / 60);
  const secs = diffSec % 60;
  if (hrs > 0) return `${hrs}:${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

/** Group categories by startTime within a wave */
function groupByStart(cats: CategoryProps[]) {
  const map = new Map<string, CategoryProps[]>();
  for (const cat of [...cats].sort((a, b) => {
    const ta = normStartTime(a.startTime) ?? "";
    const tb = normStartTime(b.startTime) ?? "";
    return ta.localeCompare(tb);
  })) {
    const key = normStartTime(cat.startTime) ?? "TBD";
    if (!map.has(key)) map.set(key, []);
    map.get(key)!.push(cat);
  }
  return map;
}

interface CountdownProps {
  seconds: number;
  groupLabel: string;
  onDone: () => void;
  onStart: () => void;
  onCancel: () => void;
  /** Modern passes translated words; Classic keeps these. */
  labels?: { sec: string; startNow: string; resume: string; pause: string; cancel: string };
}
const COUNTDOWN_LABELS = { sec: "sec", startNow: "Start Now", resume: "Resume", pause: "Pause", cancel: "Cancel" };

const Countdown: React.FC<CountdownProps> = ({ seconds: initial, groupLabel, onDone, onStart, onCancel, labels = COUNTDOWN_LABELS }) => {
  const [remaining, setRemaining] = useState(initial);
  const [paused, setPaused] = useState(false);
  const onDoneRef = useRef(onDone);
  onDoneRef.current = onDone;

  useEffect(() => {
    if (paused || remaining <= 0) return;
    const t = setTimeout(() => setRemaining((r) => r - 1), 1000);
    return () => clearTimeout(t);
  }, [remaining, paused]);

  useEffect(() => {
    if (remaining <= 0) onDoneRef.current();
  }, [remaining]);

  const pct = Math.round((remaining / initial) * 100);
  const color = remaining <= 10 ? "#ff6b6b" : remaining <= 30 ? "#ffc107" : "#3edda4";

  return (
    <div className={`${styles.countdownBar} ${remaining <= 10 ? styles.countdownFinal : ""}`} data-part="countdown">
      <div className={styles.countdownProgress} style={{ width: `${pct}%`, background: color }} />
      <div className={styles.countdownInner}>
        <div className={styles.countdownTimer}>
          {/* key={remaining} remounts the digit each second so the tick-pop replays */}
          <span key={remaining} className={styles.countdownNum} style={{ color }} data-part="countdown-num">{remaining}</span>
          <span className={styles.countdownSec}>{labels.sec}</span>
        </div>
        <span className={styles.countdownGroup} data-part="countdown-group">{groupLabel}</span>
        <div className={styles.countdownBtns}>
          <button className={styles.countdownStartNow} onClick={() => { onStart(); onCancel(); }} data-part="countdown-start">
            <Play size={14} fill="currentColor" /> {labels.startNow}
          </button>
          <button className={styles.countdownPauseBtn} onClick={() => setPaused((p) => !p)} data-part="countdown-pause">
            {paused ? <><Play size={14} fill="currentColor" /> {labels.resume}</> : <><Pause size={14} fill="currentColor" /> {labels.pause}</>}
          </button>
          <button className={styles.countdownCancelBtn} onClick={onCancel} data-part="countdown-cancel">
            <X size={14} /> {labels.cancel}
          </button>
        </div>
      </div>
    </div>
  );
};

interface ManageCategoriesModalProps {
  startGroup: StartGroup;
  allCategories: CategoryProps[];
  assignedCategoryIds: Set<number>;
  onClose: () => void;
  onSave: (categoryIds: number[]) => void;
}

const ManageCategoriesModal: React.FC<ManageCategoriesModalProps> = ({
  startGroup,
  allCategories,
  assignedCategoryIds,
  onClose,
  onSave
}) => {
  const [selectedIds, setSelectedIds] = useState<number[]>([
    ...startGroup.categoryIds
  ]);
  const [draggedCategory, setDraggedCategory] = useState<CategoryProps | null>(
    null
  );

  // Available categories: not assigned elsewhere OR already in this start group
  const availableCategories = allCategories.filter(
    (cat) =>
      !assignedCategoryIds.has(cat.id) ||
      startGroup.categoryIds.includes(cat.id)
  );

  const selectedCategories = selectedIds
    .map((id) => allCategories.find((c) => c.id === id))
    .filter(Boolean) as CategoryProps[];

  const unselectedCategories = availableCategories.filter(
    (cat) => !selectedIds.includes(cat.id)
  );

  const toggleCategory = (catId: number) => {
    setSelectedIds((prev) =>
      prev.includes(catId)
        ? prev.filter((id) => id !== catId)
        : [...prev, catId]
    );
  };

  const handleDragStart = (e: React.DragEvent, cat: CategoryProps) => {
    setDraggedCategory(cat);
    e.dataTransfer.effectAllowed = "move";
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";
  };

  const handleDropOnSelected = () => {
    if (!draggedCategory) return;
    if (!selectedIds.includes(draggedCategory.id)) {
      setSelectedIds([...selectedIds, draggedCategory.id]);
    }
    setDraggedCategory(null);
  };

  const handleDropOnAvailable = () => {
    if (!draggedCategory) return;
    setSelectedIds(selectedIds.filter((id) => id !== draggedCategory.id));
    setDraggedCategory(null);
  };

  const removeCategory = (catId: number) => {
    setSelectedIds(selectedIds.filter((id) => id !== catId));
  };

  return (
    <div className={styles.modalOverlay} onClick={onClose}>
      <div className={styles.modalContent} onClick={(e) => e.stopPropagation()}>
        <div className={styles.modalHeader}>
          <h3>Manage Categories</h3>
          <button className={styles.closeBtn} onClick={onClose}>
            <X size={20} />
          </button>
        </div>

        <div className={styles.modalBody}>
          <div className={styles.categoriesPanel}>
            <div className={styles.panelHeader}>
              <span>Available Categories</span>
              <span className={styles.count}>
                {unselectedCategories.length}
              </span>
            </div>
            <div
              className={styles.categoryList}
              onDragOver={handleDragOver}
              onDrop={handleDropOnAvailable}
            >
              {unselectedCategories.length === 0 ? (
                <div className={styles.emptyMessage}>
                  All categories assigned
                </div>
              ) : (
                unselectedCategories.map((cat) => (
                  <div
                    key={cat.id}
                    className={styles.categoryItem}
                    draggable
                    onDragStart={(e) => handleDragStart(e, cat)}
                    onClick={() => toggleCategory(cat.id)}
                  >
                    <GripVertical size={14} className={styles.dragHandle} />
                    <div
                      className={styles.colorDot}
                      style={{ background: cat.color ?? "#ccc" }}
                    />
                    <span className={styles.catName}>{cat.name}</span>
                    {cat.subCategory && (
                      <span className={styles.subCategory}>
                        {" "}
                        · {cat.subCategory}
                      </span>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>

          <div className={styles.categoriesPanel}>
            <div className={styles.panelHeader}>
              <span>Selected for This Start</span>
              <span className={styles.count}>{selectedIds.length}</span>
            </div>
            <div
              className={styles.categoryList}
              onDragOver={handleDragOver}
              onDrop={handleDropOnSelected}
            >
              {selectedCategories.length === 0 ? (
                <div className={styles.emptyMessage}>
                  Drag categories here or click to add
                </div>
              ) : (
                selectedCategories.map((cat) => (
                  <div
                    key={cat.id}
                    className={`${styles.categoryItem} ${styles.selected}`}
                    draggable
                    onDragStart={(e) => handleDragStart(e, cat)}
                  >
                    <GripVertical size={14} className={styles.dragHandle} />
                    <div
                      className={styles.colorDot}
                      style={{ background: cat.color ?? "#ccc" }}
                    />
                    <span className={styles.catName}>{cat.name}</span>
                    {cat.subCategory && (
                      <span className={styles.subCategory}>
                        {" "}
                        · {cat.subCategory}
                      </span>
                    )}
                    <button
                      className={styles.removeBtn}
                      onClick={() => removeCategory(cat.id)}
                    >
                      <Trash2 size={12} />
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>

        <div className={styles.modalFooter}>
          <Button variant="secondary" size="md" onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant="success"
            size="md"
            onClick={() => {
              onSave(selectedIds);
              onClose();
            }}
          >
            Save Changes
          </Button>
        </div>
      </div>
    </div>
  );
};

const StartManager: React.FC<Props> = ({ raceUuid, waveNum, categories, simple = false, onFixCheckIn, onBackToRace, overlapConfirmed = false }) => {
  const navigate = useNavigate();
  const { t } = useTranslation();
  // Modern (race-day sheet only) has three layouts of the SAME groups and actions; Classic is unchanged.
  const modern = useAppearance((s) => s.appearance) === "modern" && simple;
  const layout = useStartLayout((s) => s.layout);
  const { updateCategory, categories: allCategories } = useCategoryStore();
  const { riders, updateAllRiders } = useRiderStore();
  const { races, updateRace } = useRaceStore();

  // This wave has begun once at least one of its categories is running or finished.
  // Rule: once begun, the wave's start time can no longer be adjusted.
  const waveHasStarted = categories.some(
    (c) => c.status === "running" || c.status === "finished"
  );

  // The wave is closed once every category is finished: no new start groups,
  // and the wave pill up top shows its "finished" stripes.
  const waveFinished =
    categories.length > 0 && categories.every((c) => c.status === "finished");

  // Rule: only one wave may run at a time. If any category OUTSIDE this wave is
  // running, this wave cannot be started until that one finishes.
  const thisWaveIds = new Set(categories.map((c) => c.id));
  const otherWaveRunning = allCategories.some(
    (c) => c.raceUuid === raceUuid && !thisWaveIds.has(c.id) && c.status === "running"
  );
  // Which wave that is, so the screen can say so (and link to it) instead of a silent no-op.
  const activeWave = useMemo(
    () => (otherWaveRunning ? runningWaveOtherThan(allCategories.filter((c) => c.raceUuid === raceUuid), waveNum) : null),
    [otherWaveRunning, allCategories, raceUuid, waveNum]
  );
  const [blockedNotice, setBlockedNotice] = useState(false);
  // Starting alongside a wave still on course needs an explicit confirmation (default: one wave at a time).
  const [overlapOk, setOverlapOk] = useState(overlapConfirmed);
  const [pendingGroup, setPendingGroup] = useState<StartGroup | null>(null);
  // The confirmation holds only while the other wave is still racing; once it is over, a later start asks again.
  useEffect(() => { if (!otherWaveRunning) setOverlapOk(false); }, [otherWaveRunning]);
  const [countdown, setCountdown] = useState<{ groupId: string; seconds: number } | null>(null);
const [editingStartId, setEditingStartId] = useState<string | null>(null);
  // 0.3.6: start groups / start times are schedule configuration (owner, admin) — judges only start.
  const canSchedule = canOnScreen(raceUuid, "schedule", "update");
  const [startGroups, setStartGroups] = useState<StartGroup[]>([]);
  const [currentTime, setCurrentTime] = useState(new Date());
  const [waveBaseTime, setWaveBaseTime] = useState<string>("");
  const [confirmFinishId, setConfirmFinishId] = useState<string | null>(null);
  const [confirmFinishCatId, setConfirmFinishCatId] = useState<number | null>(null);
  const [confirmFinishWave, setConfirmFinishWave] = useState(false);
  const [expandedFinished, setExpandedFinished] = useState<Set<string>>(new Set());
  const [startError, setStartError] = useState<StartProblem[] | null>(null);

  // Update current time every second
  useEffect(() => {
    const timer = setInterval(() => setCurrentTime(new Date()), 1000);
    return () => clearInterval(timer);
  }, []);

  // Initialize start groups from categories and calculate wave base time
  useEffect(() => {
    const grouped = groupByStart(categories);
    const groups: StartGroup[] = [];
    let idx = 0;
    let firstTime: string | null = null;

    grouped.forEach((cats, time) => {
      const timeStr = time === "TBD" ? "" : time;
      if (!firstTime && timeStr) firstTime = timeStr;

      groups.push({
        id: `start-${idx}`,
        time: timeStr,
        categoryIds: cats.map((c) => c.id)
      });
      idx++;
    });

    setStartGroups(groups);
    if (firstTime) {
      setWaveBaseTime(firstTime);
    } else {
      // Default to current time if no times set
      const now = new Date().toLocaleTimeString("en-GB", {
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit"
      });
      setWaveBaseTime(now);
    }
  }, [categories]);

  // Parse time string to Date object
  const parseTime = (timeStr: string): Date => {
    const [hours, minutes, secs = 0] = timeStr.split(":").map(Number);
    const date = new Date();
    date.setHours(hours, minutes, secs, 0);
    return date;
  };

  // Calculate offset in seconds between two time strings
  const getTimeOffset = (baseTime: string, targetTime: string): number => {
    if (!baseTime || !targetTime) return 0;
    const base = parseTime(baseTime);
    const target = parseTime(targetTime);
    return Math.floor((target.getTime() - base.getTime()) / 1000);
  };

  // Apply offset to a time
  const applyOffset = (baseTime: string, offsetSeconds: number): string => {
    const date = parseTime(baseTime);
    date.setSeconds(date.getSeconds() + offsetSeconds);
    return date.toLocaleTimeString("en-GB", {
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit"
    });
  };

  // Adjust wave time and cascade to all starts
  const adjustWaveTime = (seconds: number) => {
    // Calculate offsets for all starts relative to current wave time
    const offsets = startGroups.map((g) => ({
      id: g.id,
      offset: g.time ? getTimeOffset(waveBaseTime, g.time) : 0
    }));

    // Adjust wave base time
    const newWaveTime = applyOffset(waveBaseTime, seconds);
    setWaveBaseTime(newWaveTime);

    // Apply offsets to new wave time for all starts
    setStartGroups((prev) =>
      prev.map((g) => {
        const offset = offsets.find((o) => o.id === g.id)?.offset || 0;
        return {
          ...g,
          time: applyOffset(newWaveTime, offset)
        };
      })
    );
  };

  // Set wave time to now and cascade
  const setWaveTimeToNow = () => {
    const offsets = startGroups.map((g) => ({
      id: g.id,
      offset: g.time ? getTimeOffset(waveBaseTime, g.time) : 0
    }));

    const now = new Date().toLocaleTimeString("en-GB", {
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit"
    });
    setWaveBaseTime(now);

    setStartGroups((prev) =>
      prev.map((g) => {
        const offset = offsets.find((o) => o.id === g.id)?.offset || 0;
        return {
          ...g,
          time: applyOffset(now, offset)
        };
      })
    );
  };

  // Update wave numbers in categories when wave time changes
  const updateWaveNumbersInCategories = async (newWaveTime: string) => {
    // Get all waves from all categories
    const allCats = await useCategoryStore.getState().getCategories(raceUuid);
    const waves = [...new Set(allCats.map((c) => c.heat ?? 0))].sort(
      (a, b) => a - b
    );

    // Get the first start time for each wave
    const waveTimesMap = new Map<number, string>();
    waves.forEach((waveNum) => {
      const waveCats = allCats.filter((c) => (c.heat ?? 0) === waveNum);
      const times = waveCats
        .map((c) => c.startTime)
        .filter(Boolean) as string[];
      if (times.length > 0) {
        // Get earliest time for this wave
        const sortedTimes = times.sort();
        waveTimesMap.set(waveNum, sortedTimes[0]);
      }
    });

    // If current wave time changed, check if reordering is needed
    waveTimesMap.set(waveNum, newWaveTime);

    // Sort waves by their start times
    const sortedWaves = Array.from(waveTimesMap.entries())
      .sort((a, b) => {
        if (!a[1]) return 1;
        if (!b[1]) return -1;
        return a[1].localeCompare(b[1]);
      })
      .map(([num]) => num);

    // Create mapping of old wave numbers to new wave numbers
    const waveMapping = new Map<number, number>();
    sortedWaves.forEach((oldNum, index) => {
      waveMapping.set(oldNum, index + 1);
    });

    // Check if current wave number needs to change
    const newWaveNum = waveMapping.get(waveNum);
    if (newWaveNum && newWaveNum !== waveNum) {
      // Update all categories in this wave with new wave number
      const waveCats = allCats.filter((c) => (c.heat ?? 0) === waveNum);
      for (const cat of waveCats) {
        await updateCategory({ ...cat, heat: newWaveNum });
      }
    }
  };

  // Riders imported without a bib (bib 0) or sharing a bib can't be told apart in
  // live recording, so their category can't start until the manager fixes them.
  const getBibIssues = (cat: CategoryProps): string[] =>
    describeBibIssues(getCategoryBibIssues(cat, riders, raceUuid));

  const groupProblems = (group: StartGroup): StartProblem[] => {
    const errors: StartProblem[] = [];
    const cats = group.categoryIds
      .map((id) => categories.find((c) => c.id === id))
      .filter(Boolean) as CategoryProps[];

    if (cats.length === 0) {
      errors.push({ code: "noCategories" });
      return errors;
    }

    for (const cat of cats) {
      if (!cat.laps || cat.laps <= 0) {
        errors.push({ code: "noLaps", category: cat.name });
      }
      const bibs = getCategoryBibIssues(cat, riders, raceUuid);
      if (bibs.noBib > 0) errors.push({ code: "noBib", category: cat.name, count: bibs.noBib });
      if (bibs.dupBib > 0) errors.push({ code: "dupBib", category: cat.name, count: bibs.dupBib });
      const catRiders = riders.filter(
        (r) => riderInCategory(r, cat) && r.raceUuid === raceUuid && r.status !== "DNS"
      );
      if (catRiders.length === 0) {
        errors.push({ code: "noRiders", category: cat.name });
      } else {
        const unchecked = catRiders.filter(
          (r) => !r.checked && !["DNS", "DNF", "DSQ"].includes(r.status)
        );
        if (unchecked.length > 0) {
          errors.push({ code: "notChecked", category: cat.name, count: unchecked.length });
        }
      }
    }
    return errors;
  };

  const validateGroup = (group: StartGroup): string[] => groupProblems(group).map(problemText);

  const getCatIssues = (cat: CategoryProps): string[] => {
    const issues: string[] = [];
    if (!cat.laps || cat.laps <= 0) issues.push("No laps configured");
    issues.push(...getBibIssues(cat));
    const catRiders = riders.filter(
      (r) => riderInCategory(r, cat) && r.raceUuid === raceUuid && r.status !== "DNS"
    );
    if (catRiders.length === 0) {
      issues.push("No riders assigned");
    } else {
      const unchecked = catRiders.filter(
        (r) => !r.checked && !["DNS", "DNF", "DSQ"].includes(r.status)
      );
      if (unchecked.length > 0)
        issues.push(`${unchecked.length} rider${unchecked.length > 1 ? "s" : ""} not checked in`);
    }
    return issues;
  };

  const startGroup = async (group: StartGroup, forceOverlap = false) => {
    // One wave at a time unless the commissaire explicitly confirmed starting alongside the running one.
    const overlapStart = otherWaveRunning && (overlapOk || forceOverlap);
    if (otherWaveRunning && !overlapStart) {
      setPendingGroup(group);
      setBlockedNotice(true);
      return;
    }
    const errors = groupProblems(group);
    if (errors.length > 0) {
      setStartError(errors);
      return;
    }
    const startClock = new Date().toLocaleTimeString("en-GB", {
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit"
    });
    // Wave, race, categories, riders and the sync queue are saved together (TASK-016): see commitWaveStart.
    try {
      await commitWaveStart({
        raceUuid,
        categoryIds: group.categoryIds,
        fallback: categories,
        fallbackWave: Number(waveNum),
        overlap: overlapStart,
        startClock,
        closeOut: closeOutRiderOnTrack,
      });
    } catch (err) {
      console.error("Wave start was not saved:", err);
      setStartError([{ code: "notSaved" }]);
    }
  };

  /** "+1 Minute": the same checks as Start, then a 60 s countdown that ends in Start. */
  const plusMinute = (group: StartGroup) => {
    if (otherWaveRunning && !overlapOk) { setPendingGroup(group); setBlockedNotice(true); return; }
    const errors = groupProblems(group);
    if (errors.length > 0) { setStartError(errors); return; }
    setCountdown({ groupId: group.id, seconds: 60 });
  };

  /**
   * Close out one category's riders when its race is flagged off (BUGS.md #31).
   *
   * Riders who already crossed for the last time, or who are classified out
   * (DNF/DSQ/DNS), are done — they only get a backfilled elapsed time.
   *
   * Riders still ON THE ROAD are deliberately left `raceStatus: "running"`. The
   * category is what closes, not the rider. Marking them "finished" here
   * recorded them as finishers of a distance they never completed, and made the
   * whole ON TRACK feature unreachable. Leaving them running is what the live
   * screen's `isOnTrackAfterEnd` expects (ribbon + "still on track" counter),
   * and what makes them finish on their next crossing. `startGroup` already
   * sweeps up any who never come back, when the next wave starts.
   */
  const closeOutCategoryRiders = (cat: CategoryProps, now: Date): RiderProps[] => {
    const catRiders = riders.filter(
      (r) => riderInCategory(r, cat) && r.raceUuid === raceUuid && r.status !== "DNS"
    );
    return catRiders
      .filter((r) => {
        const isOut = r.status === "DNF" || r.status === "DSQ" || r.status === "DNS";
        return isOut || r.raceStatus === "finished";
      })
      .map((r) => ({
        ...r,
        raceStatus: "finished" as const,
        elapsedTimeFromStart:
          r.elapsedTimeFromStart ?? formatElapsed(now, r.timeStartRace),
      }));
  };

  /**
   * Close out a rider who was still on the road when the WAVE closed — either
   * because the whole wave was finished or because the next wave was started.
   *
   * They count as a FINISHER, credited with the laps they actually completed.
   * They are NOT DNF: DNF is a human classification only — the commissaire
   * marks it, or the rider reports abandoning. Never infer it from the clock.
   *
   * An out-status a commissaire already set (DNF/DSQ/DNS) is preserved.
   *
   * Scope matters: finishing a single CATEGORY or a single START must NOT do
   * this — those riders stay `running` + ON TRACK so they can still finish on
   * their next crossing (see `closeOutCategoryRiders`). Only the wave-level
   * sweeps below close them out.
   */
  const closeOutRiderOnTrack = (r: RiderProps): RiderProps => ({
    ...r,
    raceStatus: "finished" as const,
    status: ["DNF", "DSQ", "DNS"].includes(r.status) ? r.status : ("finished" as const),
  });

  /** Riders of this race still on the road, optionally limited to `cats`. */
  const ridersStillOnTrack = (cats?: CategoryProps[]): RiderProps[] =>
    riders.filter(
      (r) =>
        r.raceUuid === raceUuid &&
        r.raceStatus === "running" &&
        (!cats || cats.some((c) => riderInCategory(r, c)))
    );

  const endRace = async (group: StartGroup) => {
    const now = new Date();
    if (countdown?.groupId === group.id) setCountdown(null);

    const cats = group.categoryIds
      .map((id) => categories.find((c) => c.id === id))
      .filter(Boolean) as CategoryProps[];

    if (isLiveRace(raceUuid)) {
      const running = cats.filter((c) => c.status === "running" && c.uuid);
      if (running.some((c) => !liveAllows(raceUuid, "CategoryFinished", { categoryUuid: c.uuid! }))) return;
      for (const c of running) void liveDispatch(raceUuid, "CategoryFinished", { categoryUuid: c.uuid! });
    }
    for (const cat of cats) {
      // Never-started categories have nothing to finalize.
      if (cat.status === "upcoming") continue;
      if (cat.status === "running") {
        await updateCategory({ ...cat, status: "finished" as const, finishedAt: now.getTime() });
      }
      const updatedRiders = closeOutCategoryRiders(cat, now);
      if (updatedRiders.length > 0) await updateAllRiders(updatedRiders);
    }

  };

  /**
   * Finish a SINGLE category while its siblings in the same start keep racing.
   * The category closes (status → finished); riders already in are finalized,
   * and riders still on the road stay "running" so — exactly like a whole-start
   * finish — they record time+lap on their NEXT tap at Live and are then marked
   * finished and drop off the active grid, no longer cluttering it (user req).
   */
  const finishCategory = async (cat: CategoryProps) => {
    if (cat.status !== "running") return;
    if (cat.uuid && !liveAllows(raceUuid, "CategoryFinished", { categoryUuid: cat.uuid })) return;
    if (isLiveRace(raceUuid) && cat.uuid) void liveDispatch(raceUuid, "CategoryFinished", { categoryUuid: cat.uuid });
    const now = new Date();
    await updateCategory({ ...cat, status: "finished" as const, finishedAt: now.getTime() });
    const updatedRiders = closeOutCategoryRiders(cat, now);
    if (updatedRiders.length > 0) await updateAllRiders(updatedRiders);
  };

  // Finish the ENTIRE wave: every category is closed, every started rider is
  // finalized in the DB, and never-started categories are marked finished so
  // the wave signs off as done (no new start groups can be added afterwards).
  const finishWave = async () => {
    const heat = Number(waveNum);
    if (!liveAllows(raceUuid, "WaveFinished", { heat })) return;
    if (isLiveRace(raceUuid)) void liveDispatch(raceUuid, "WaveFinished", { heat });
    const now = new Date();
    setCountdown(null);
    // One wave-finish rule for Race → Start and Live (utils/waveFinish.ts):
    // categories closed, finished riders finalized, riders still on the road
    // closed out as (administrative) finishers on the laps they completed.
    const plan = planWaveFinish(categories, riders, raceUuid, now);
    for (const cat of plan.categories) await updateCategory(cat);
    if (plan.finalized.length > 0) await updateAllRiders(plan.finalized);
    if (plan.closedOut.length > 0) await updateAllRiders(plan.closedOut);
    if (plan.markedDNS.length > 0) await updateAllRiders(plan.markedDNS); // never-started categories: DNS
  };

  const adjustTime = (groupId: string, seconds: number) => {
    setStartGroups((prev) =>
      prev.map((g) => {
        if (g.id !== groupId) return g;

        // Parse current time or use current time if empty
        let timeDate: Date;
        if (g.time) {
          const [hours, minutes, secs = 0] = g.time.split(":").map(Number);
          timeDate = new Date();
          timeDate.setHours(hours, minutes, secs, 0);
        } else {
          timeDate = new Date();
        }

        // Add/subtract seconds
        timeDate.setSeconds(timeDate.getSeconds() + seconds);

        // Format back to HH:MM:SS
        const newTime = timeDate.toLocaleTimeString("en-GB", {
          hour: "2-digit",
          minute: "2-digit",
          second: "2-digit"
        });

        return { ...g, time: newTime };
      })
    );
  };

  const setTimeToNow = (groupId: string) => {
    const now = new Date().toLocaleTimeString("en-GB", {
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit"
    });
    setStartGroups((prev) =>
      prev.map((g) => (g.id === groupId ? { ...g, time: now } : g))
    );
  };

  const saveStartGroupCategories = async (
    groupId: string,
    categoryIds: number[]
  ) => {
    // Update categories with the new start time
    const group = startGroups.find((g) => g.id === groupId);
    if (!group) return;

    for (const catId of categoryIds) {
      const cat = categories.find((c) => c.id === catId);
      if (cat) {
        await updateCategory({
          ...cat,
          startTime: group.time || null
        });
      }
    }

    // Update local state
    setStartGroups((prev) =>
      prev.map((g) => (g.id === groupId ? { ...g, categoryIds } : g))
    );
  };

  const addNewStart = () => {
    const newStart: StartGroup = {
      id: `start-${Date.now()}`,
      time: "",
      categoryIds: []
    };
    setStartGroups([...startGroups, newStart]);
  };

  const deleteStart = async (groupId: string) => {
    const group = startGroups.find((g) => g.id === groupId);
    if (!group) return;

    // Clear start times for categories in this group
    for (const catId of group.categoryIds) {
      const cat = categories.find((c) => c.id === catId);
      if (cat) {
        await updateCategory({ ...cat, startTime: null });
      }
    }

    setStartGroups(startGroups.filter((g) => g.id !== groupId));
  };

  // Get all assigned category IDs (excluding the one being edited)
  const getAssignedCategoryIds = (excludeGroupId?: string) => {
    const assigned = new Set<number>();
    startGroups.forEach((g) => {
      if (g.id !== excludeGroupId) {
        g.categoryIds.forEach((id) => assigned.add(id));
      }
    });
    return assigned;
  };

  const toggleExpandFinished = (groupId: string) => {
    setExpandedFinished((prev) => {
      const next = new Set(prev);
      if (next.has(groupId)) next.delete(groupId);
      else next.add(groupId);
      return next;
    });
  };

  if (!categories.length) {
    return <div className={styles.empty}>{modern ? t("start.noCategories", "No categories in this wave.") : "No categories in this wave."}</div>;
  }

  const overlays = (
    <>
      {startError && (
        <div className={styles.modalOverlay} onClick={() => setStartError(null)}>
          <div className={styles.errorModal} onClick={(e) => e.stopPropagation()} data-part="error-window">
            <div className={styles.errorModalHeader}>
              <span>{modern ? t("start.cannotStart", "Cannot Start Race") : "Cannot Start Race"}</span>
              <button className={styles.errorClose} onClick={() => setStartError(null)}>✕</button>
            </div>
            <div className={styles.errorList}>
              {startError.map((problem, i) => (
                <div key={i} className={styles.errorItem} data-part="error-line" dir="auto">
                  <span className={styles.errorIcon}>⚠</span>
                  {modern ? translateProblem(t, problem) : problemText(problem)}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {countdown && (
        <Countdown
          seconds={countdown.seconds}
          groupLabel={modern
            ? t("start.startNumber", { defaultValue: "Start {{number}}", number: startGroups.findIndex((g) => g.id === countdown.groupId) + 1 })
            : `Start ${startGroups.findIndex((g) => g.id === countdown.groupId) + 1}`}
          labels={modern ? {
            sec: t("start.sec", "sec"),
            startNow: t("start.startNow", "Start Now"),
            resume: t("start.resume", "Resume"),
            pause: t("start.pause", "Pause"),
            cancel: t("start.cancel", "Cancel"),
          } : undefined}
          onDone={() => {
            const group = startGroups.find((g) => g.id === countdown.groupId);
            if (group) startGroup(group);
            setCountdown(null);
          }}
          onStart={() => {
            const group = startGroups.find((g) => g.id === countdown.groupId);
            if (group) startGroup(group);
          }}
          onCancel={() => setCountdown(null)}
        />
      )}

    </>
  );

  /** One start group as the race-day layouts show it (Classic and the three Modern ones). */
  const describeGroup = (group: StartGroup) => {
    const cats = group.categoryIds
      .map((id) => categories.find((c) => c.id === id))
      .filter(Boolean) as CategoryProps[];
    if (cats.length === 0) return null;
    const upcoming = cats.some((c) => c.status === "upcoming");
    const allDone = cats.every((c) => c.status === "finished");
    const groupRiders = riders.filter(
      (r) => r.raceUuid === raceUuid && cats.some((c) => riderInCategory(r, c)) && r.status !== "DNS"
    );
    const unchecked = groupRiders.filter((r) => !r.checked && !["DNF", "DSQ"].includes(r.status)).length;
    const problems = upcoming ? groupProblems(group) : [];
    const started = groupRiders
      .filter((r) => r.raceStatus !== "upcoming" && r.timeStartRace)
      .map((r) => r.timeStartRace as string)
      .sort()[0];
    return {
      cats, upcoming, allDone, groupRiders, unchecked, started,
      otherProblems: problems.filter((p) => p.code !== "notChecked"),
      blocked: problems.length > 0,
    };
  };

  // ── Simple race-day layout: the same start handlers, nothing else ──
  // "Wave N is still in progress": banner + the notice Start opens (both layouts).
  const waveBlockUi = (
    <>
      {otherWaveRunning && (
        <div className={styles.otherWaveBanner} data-testid="other-wave-banner">
          {modern
            ? overlapOk
              ? t("start.banner.alongside", { defaultValue: "Wave {{active}} is still racing. Wave {{wave}} will start alongside it; riders of both waves stay on their own wave.", active: activeWave ?? "", wave: waveNum })
              : activeWave != null
                ? t("start.banner.finishFirst", { defaultValue: "Wave {{active}} is still in progress — finish it before starting Wave {{wave}}.", active: activeWave, wave: waveNum })
                : t("start.banner.another", "Another wave is still in progress — finish it before starting this wave.")
            : overlapOk
              ? `Wave ${activeWave ?? ""} is still racing. Wave ${waveNum} will start alongside it; riders of both waves stay on their own wave.`
              : activeWave != null ? `Wave ${activeWave} is still in progress — finish it before starting Wave ${waveNum}.` : "Another wave is still in progress — finish it before starting this wave."}
          {activeWave != null && (
            <button type="button" className={styles.otherWaveGo} onClick={() => navigate(`/race/${raceUuid}/heat/${activeWave}`)}>
              {modern ? t("start.banner.goTo", { defaultValue: "Go to Wave {{active}}", active: activeWave }) : `Go to Wave ${activeWave}`}
            </button>
          )}
        </div>
      )}

      {blockedNotice && (
        <WaveBlockedNotice
          activeWave={activeWave ?? 0}
          wave={waveNum}
          onBack={() => { setBlockedNotice(false); onBackToRace?.(); }}
          onGoToActive={() => { setBlockedNotice(false); if (activeWave != null) navigate(`/race/${raceUuid}/heat/${activeWave}`); }}
          onStartAnyway={pendingGroup ? () => { const g = pendingGroup; setBlockedNotice(false); setOverlapOk(true); setPendingGroup(null); void startGroup(g, true); } : undefined}
        />
      )}
    </>
  );

  if (modern) {
    const byId = (id: string) => startGroups.find((g) => g.id === id);
    const views: StartGroupView[] = startGroups.flatMap((group, index) => {
      const d = describeGroup(group);
      if (!d) return [];
      return [{
        id: group.id,
        number: index + 1,
        time: group.time,
        categories: d.cats,
        riders: d.groupRiders.length,
        state: d.upcoming ? (countdown?.groupId === group.id ? "countdown" as const : "upcoming" as const) : d.allDone ? "finished" as const : "running" as const,
        started: d.started,
        notCheckedIn: d.unchecked,
        problems: d.otherProblems.map((p) => translateProblem(t, p)),
        blocked: d.blocked,
        waitsForWave: otherWaveRunning && !overlapOk,
        stillOut: ridersStillOnTrack(d.cats).length,
        confirmingFinish: confirmFinishId === group.id,
      }];
    });
    const actions: StartActions = {
      start: (id) => { const g = byId(id); if (g) void startGroup(g); },
      plusMinute: (id) => { const g = byId(id); if (g) plusMinute(g); },
      askFinish: setConfirmFinishId,
      confirmFinish: (id) => { const g = byId(id); if (g) void endRace(g); setConfirmFinishId(null); },
      cancelFinish: () => setConfirmFinishId(null),
      fixCheckIn: onFixCheckIn,
    };
    return (
      <div className={modernStyles.root} data-testid="start-modern" data-start-layout={layout}>
        {overlays}
        {waveBlockUi}
        <StartViews layout={layout} groups={views} actions={actions} />
      </div>
    );
  }

  if (simple) {
    return (
      <div className={styles.simple}>
        {overlays}
        {waveBlockUi}
        {startGroups.map((group) => {
          const d = describeGroup(group);
          if (!d) return null;
          const { cats, upcoming, allDone, groupRiders, unchecked, started, blocked } = d;
          const otherIssues = d.otherProblems.map(problemText);
          return (
            <section
              key={group.id}
              className={styles.simpleGroup}
              data-testid="simple-start-group"
              // Start status colour: red = not started, orange = standing (countdown, before GO), green = after GO.
              data-start-state={upcoming ? (countdown?.groupId === group.id ? "standing" : "notStarted") : "started"}
            >
              <div className={styles.simpleHead}>
                <span className={styles.simpleTime}>{group.time || "No time"}</span>
                <span className={styles.simpleCount}>{groupRiders.length} riders</span>
              </div>
              <ul className={styles.simpleCats}>
                {cats.map((c) => (
                  <li key={c.id} dir="auto">
                    <span className={styles.simpleDot} style={{ background: c.color ?? "#9ca3af" }} />
                    {c.name}{c.subCategory ? ` · ${c.subCategory}` : ""}
                  </li>
                ))}
              </ul>
              {upcoming ? (
                <>
                  {(unchecked > 0 || otherIssues.length > 0) && (
                    <div className={styles.simpleWarn} role="alert">
                      {unchecked > 0 && (
                        <span>
                          {unchecked} rider{unchecked === 1 ? "" : "s"} not checked in
                          {onFixCheckIn && (
                            <button type="button" className={styles.simpleFix} onClick={onFixCheckIn}>Fix</button>
                          )}
                        </span>
                      )}
                      {otherIssues.map((m) => <span key={m}>{m}</span>)}
                    </div>
                  )}
                  <div className={styles.simpleActions}>
                    <button
                      type="button"
                      data-testid="start-all"
                      className={`${styles.simpleBtn} ${styles.simpleStart} ${blocked ? styles.btnBlocked : ""}`}
                      aria-disabled={blocked || (otherWaveRunning && !overlapOk)}
                      onClick={() => startGroup(group)}
                    >
                      <Play size={15} /> Start Now
                    </button>
                    <button
                      type="button"
                      className={`${styles.simpleBtn} ${blocked ? styles.btnBlocked : ""}`}
                      disabled={countdown?.groupId === group.id}
                      aria-disabled={blocked || (otherWaveRunning && !overlapOk)}
                      onClick={() => plusMinute(group)}
                    >
                      +1 Minute
                    </button>
                  </div>
                </>
              ) : allDone ? (
                <div className={styles.simpleStarted}>✓ Finished{started ? ` · started ${started}` : ""}</div>
              ) : (
                <div className={styles.simpleRunning}>
                  <span className={styles.simpleStarted}>✓ Started{started ? ` ${started}` : ""}</span>
                  {/* Flag off this start group (existing endRace + confirmation) */}
                  {confirmFinishId === group.id ? (
                    <div className={styles.confirmInline}>
                      <span className={styles.confirmText}>
                        {ridersStillOnTrack(cats).length > 0 ? (
                          <>Finish start? {ridersStillOnTrack(cats).length} still out — stay <strong>ON TRACK</strong>.</>
                        ) : (
                          "Finish start? Everyone is in."
                        )}
                      </span>
                      <button data-testid="confirm-yes" className={styles.confirmYes} onClick={() => { endRace(group); setConfirmFinishId(null); }}>
                        Yes <Flag size={14} />
                      </button>
                      <button className={styles.confirmNo} onClick={() => setConfirmFinishId(null)}>Cancel</button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      data-testid="finish-start-group"
                      className={styles.simpleBtn}
                      onClick={() => setConfirmFinishId(group.id)}
                    >
                      <Flag size={15} /> Finish
                    </button>
                  )}
                </div>
              )}
            </section>
          );
        })}
      </div>
    );
  }

  return (
    <div className={styles.container}>
      {overlays}

      {editingStartId && (
        <ManageCategoriesModal
          startGroup={startGroups.find((g) => g.id === editingStartId)!}
          allCategories={categories}
          assignedCategoryIds={getAssignedCategoryIds(editingStartId)}
          onClose={() => setEditingStartId(null)}
          onSave={(categoryIds) =>
            saveStartGroupCategories(editingStartId, categoryIds)
          }
        />
      )}

      <div className={styles.header}>
        <div className={styles.currentTime}>
          <span className={styles.timeLabel}>Current Time:</span>
          <span className={styles.timeValue}>
            {currentTime.toLocaleTimeString("en-GB")}
          </span>
        </div>
        <div className={styles.headerActions}>
          {waveFinished ? (
            <span className={styles.waveFinishedBadge}>
              <Flag size={13} /> Wave {waveNum} finished
            </span>
          ) : (
            <>
              {waveHasStarted &&
                (confirmFinishWave ? (
                  <div className={styles.confirmInline}>
                    <span className={styles.confirmText}>Finish whole wave?</span>
                    <button
                      data-testid="confirm-yes-wave"
                      className={styles.confirmYes}
                      onClick={() => { finishWave(); setConfirmFinishWave(false); }}
                    >
                      Yes <Flag size={13} />
                    </button>
                    <button
                      className={styles.confirmNo}
                      onClick={() => setConfirmFinishWave(false)}
                    >
                      Cancel
                    </button>
                  </div>
                ) : (
                  <button
                    data-testid="finish-wave"
                    className={styles.finishWaveBtn}
                    onClick={() => setConfirmFinishWave(true)}
                    title="Finish all starts in this wave and close it"
                  >
                    <Flag size={13} /> Finish Wave
                  </button>
                ))}
              {canSchedule && (
                <Button
                  variant="primary"
                  size="sm"
                  startIcon={<Plus size={14} />}
                  onClick={addNewStart}
                >
                  Add Start Group
                </Button>
              )}
            </>
          )}
        </div>
      </div>

      {/* Wave Time Control */}
      <div className={styles.waveTimeControl}>
        <div className={styles.waveTimeHeader}>
          <span className={styles.waveLabel}>Wave {waveNum} Start Time</span>
          <span className={styles.waveTimeHelp}>
            {waveHasStarted
              ? "🔒 Locked — wave already started"
              : "(Adjusting wave time shifts all starts)"}
          </span>
        </div>
        <div className={styles.waveTimeAdjust}>
          <button
            className={styles.waveTimeBtn}
            onClick={() => adjustWaveTime(-30)}
            disabled={waveHasStarted}
            title={waveHasStarted ? "Time locked — wave already started" : "Shift all starts -30 seconds"}
          >
            − 30s
          </button>
          <span
            className={styles.waveTimeDisplay}
            onClick={waveHasStarted ? undefined : setWaveTimeToNow}
            style={waveHasStarted ? { cursor: "default" } : undefined}
            title={waveHasStarted ? "Time locked — wave already started" : "Click to set wave time to now"}
          >
            {waveBaseTime || "Not Set"}
          </span>
          <button
            className={styles.waveTimeBtn}
            onClick={() => adjustWaveTime(30)}
            disabled={waveHasStarted}
            title={waveHasStarted ? "Time locked — wave already started" : "Shift all starts +30 seconds"}
          >
            + 30s
          </button>
        </div>
      </div>

      {waveBlockUi}

      {startGroups.map((group, si) => {
        const cats = group.categoryIds
          .map((id) => categories.find((c) => c.id === id))
          .filter(Boolean) as CategoryProps[];
        const hasCategories = cats.length > 0;
        // Derive finished from persisted category status — not local state that resets on navigation
        const isFinished = cats.length > 0 && cats.every((c) => c.status === "finished");
        const allStarted = cats.length > 0 && cats.every((c) => c.status !== "upcoming");
        const isRunning = allStarted && !isFinished;
        const firstStartTime = cats.find((c) => c.startTime)?.startTime;
        const catIssuesMap = Object.fromEntries(cats.map((c) => [c.id, getCatIssues(c)]));
        const totalIssues = Object.values(catIssuesMap).reduce((s, arr) => s + arr.length, 0);
        const groupBlockReasons = totalIssues > 0 ? validateGroup(group) : [];

        /* ── FINISHED ── */
        if (isFinished) {
          return (
            <div key={group.id} className={styles.startBlockFinished}>
              <div className={styles.startHeader}>
                <div className={styles.startInfo}>
                  <span className={styles.finishedFlag}><Flag size={16} /></span>
                  <span className={styles.startLabel}>Start {si + 1}</span>
                  <span className={styles.startTimeReadOnly}>{group.time || "--:--"}</span>
                  <span className={styles.finishedBadge}>FINISHED</span>
                </div>
                <button
                  className={styles.expandBtn}
                  onClick={() => toggleExpandFinished(group.id)}
                  title={expandedFinished.has(group.id) ? "Collapse" : "Expand"}
                >
                  {expandedFinished.has(group.id) ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
                </button>
              </div>
              {expandedFinished.has(group.id) && (
                <div className={styles.catList}>
                  {cats.map((cat) => (
                    <div key={cat.id} className={styles.catRow}>
                      <div className={styles.colorDot} style={{ background: cat.color ?? "#ccc" }} />
                      <span className={styles.catName}>
                        {cat.name}
                        {cat.subCategory && <span className={styles.subCategory}> · {cat.subCategory}</span>}
                      </span>
                      <span className={`${styles.statusTag} ${styles.finished}`}>finished</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          );
        }

        /* ── RUNNING ── */
        if (isRunning) {
          // Use rider timeStartRace for actual elapsed (cat.startTime is the scheduled time)
          const runningRider = riders.find(
            (r) => r.raceUuid === raceUuid && cats.some((c) => riderInCategory(r, c)) && r.raceStatus === "running" && r.timeStartRace
          );
          const actualStart = runningRider?.timeStartRace ?? group.time;

          // Riders who would still be out on course if this group is flagged off
          // now — the confirmation has to say what happens to them (BUGS.md #23).
          const stillOnCourse = riders.filter(
            (r) =>
              r.raceUuid === raceUuid &&
              cats.some((c) => riderInCategory(r, c)) &&
              r.raceStatus === "running" &&
              !["DNF", "DSQ", "DNS"].includes(r.status)
          ).length;

          return (
            <div key={group.id} className={`${styles.startBlock} ${styles.startBlockRunning}`}>
              <div className={`${styles.startHeader} ${styles.startHeaderRunning}`}>
                <div className={styles.startInfo}>
                  <span className={styles.startLabel}>Start {si + 1}</span>
                  <span className={styles.startTimeReadOnly}>{group.time || "--:--"}</span>
                  <span className={styles.runningBadge}>● RUNNING</span>
                </div>
              </div>

              <div className={styles.catList}>
                {cats.map((cat) => {
                  const catRider = riders.find(
                    (r) => r.raceUuid === raceUuid && riderInCategory(r, cat) && r.raceStatus === "running" && r.timeStartRace
                  );
                  const catFinished = cat.status === "finished";
                  const catOnCourse = riders.filter(
                    (r) =>
                      r.raceUuid === raceUuid &&
                      riderInCategory(r, cat) &&
                      r.raceStatus === "running" &&
                      !["DNF", "DSQ", "DNS"].includes(r.status)
                  ).length;
                  return (
                    <div key={cat.id} className={styles.catRow}>
                      <div className={styles.colorDot} style={{ background: cat.color ?? "#ccc" }} />
                      <span className={styles.catName}>
                        {cat.name}
                        {cat.subCategory && <span className={styles.subCategory}> · {cat.subCategory}</span>}
                      </span>
                      <span className={`${styles.statusTag} ${catFinished ? styles.finished : styles.running}`}>
                        {catFinished ? "finished" : "running"}
                      </span>
                      {catRider?.timeStartRace && !catFinished && (
                        <span className={styles.catElapsed}>
                          {formatElapsed(currentTime, catRider.timeStartRace)}
                        </span>
                      )}
                      {/* Finish just THIS category — siblings keep racing (user req) */}
                      {!catFinished && (
                        confirmFinishCatId === cat.id ? (
                          <span className={styles.catFinishConfirm}>
                            <span className={styles.catFinishConfirmText}>
                              {catOnCourse > 0
                                ? `Finish category? ${catOnCourse} still out.`
                                : "Finish this category?"}
                            </span>
                            <button
                              className={styles.catFinishYes}
                              onClick={() => { finishCategory(cat); setConfirmFinishCatId(null); }}
                            >
                              Finish
                            </button>
                            <button
                              className={styles.catFinishNo}
                              onClick={() => setConfirmFinishCatId(null)}
                            >
                              ✕
                            </button>
                          </span>
                        ) : (
                          <button
                            className={styles.catFinishBtn}
                            onClick={() => setConfirmFinishCatId(cat.id)}
                            title="Finish this category"
                          >
                            <Flag size={12} /> Finish
                          </button>
                        )
                      )}
                    </div>
                  );
                })}
              </div>

              <div className={styles.actions}>
                <div className={styles.runningBar}>
                  <span className={styles.startedLabel}>
                    Started {actualStart?.substring(0, 5) ?? "--:--"}
                  </span>
                  <span className={styles.elapsedDisplay}>
                    {formatElapsed(currentTime, actualStart)}
                  </span>
                </div>
                {confirmFinishId === group.id ? (
                  <div className={styles.confirmInline}>
                    <span className={styles.confirmText}>
                      {stillOnCourse > 0 ? (
                        <>
                          Finish start? {stillOnCourse} still out — stay <strong>ON TRACK</strong>.
                        </>
                      ) : (
                        "Finish start? Everyone is in."
                      )}
                    </span>
                    <button
                      data-testid="confirm-yes"
                      className={styles.confirmYes}
                      onClick={() => { endRace(group); setConfirmFinishId(null); }}
                    >
                      Yes <Flag size={14} />
                    </button>
                    <button
                      className={styles.confirmNo}
                      onClick={() => setConfirmFinishId(null)}
                    >
                      Cancel
                    </button>
                  </div>
                ) : (
                  <button
                    data-testid="finish-start-group"
                    className={styles.endRaceBtn}
                    onClick={() => setConfirmFinishId(group.id)}
                    title="Finish race"
                  >
                    <Flag size={15} /> Finish
                  </button>
                )}
              </div>
            </div>
          );
        }

        /* ── UPCOMING ── */
        return (
          <div key={group.id} className={styles.startBlock}>
            <div className={styles.startHeader}>
              <div className={styles.startInfo}>
                <span className={styles.startLabel}>Start {si + 1}</span>
                {totalIssues > 0 && (
                  <span className={styles.groupWarnBadge} title={`${totalIssues} issue${totalIssues > 1 ? "s" : ""} — not ready to start`}>
                    <AlertTriangle size={13} />
                    {totalIssues}
                  </span>
                )}
                <div className={styles.timeControls}>
                  <button
                    className={styles.timeBtn}
                    onClick={() => adjustTime(group.id, -30)}
                    title="Decrease 30 seconds"
                  >
                    −
                  </button>
                  <span
                    className={styles.startTime}
                    onClick={() => setTimeToNow(group.id)}
                    title="Click to set to current time"
                  >
                    {group.time || "Not Set"}
                  </span>
                  <button
                    className={styles.timeBtn}
                    onClick={() => adjustTime(group.id, 30)}
                    title="Increase 30 seconds"
                  >
                    +
                  </button>
                </div>
              </div>
              {canSchedule && (
                <div className={styles.startActions}>
                  <Button
                    variant="ghost"
                    size="sm"
                    iconOnly
                    onClick={() => setEditingStartId(group.id)}
                    title="Manage categories"
                  >
                    <Edit2 size={14} />
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    iconOnly
                    onClick={() => deleteStart(group.id)}
                    title="Delete start"
                  >
                    <Trash2 size={14} />
                  </Button>
                </div>
              )}
            </div>

            {hasCategories ? (
              <>
                <div className={styles.catList}>
                  {cats.map((cat) => {
                    const catRiders = riders.filter((r) => r.raceUuid === raceUuid && riderInCategory(r, cat));
                    const total = catRiders.length;
                    const accounted = catRiders.filter((r) => r.checked || ["DNS", "DNF", "DSQ"].includes(r.status)).length;
                    const allIn = total > 0 && accounted >= total;
                    const issues = catIssuesMap[cat.id] ?? [];
                    return (
                      <div key={cat.id} className={`${styles.catRow} ${issues.length > 0 ? styles.catRowWarn : ""}`}>
                        <div className={styles.colorDot} style={{ background: cat.color ?? "#ccc" }} />
                        <span className={styles.catName}>
                          {cat.name}
                          {cat.subCategory && (
                            <span className={styles.subCategory}> · {cat.subCategory}</span>
                          )}
                        </span>
                        {total > 0 && (
                          <span className={allIn ? styles.checkCountOk : styles.checkCountPending} title="Checked in">
                            🚴 {accounted}/{total}
                          </span>
                        )}
                        <span className={`${styles.statusTag}`}>{statusLabel(cat.status)}</span>
                        {issues.length > 0 && (
                          <span className={styles.catWarnIcon} title={issues.join(" · ")}>
                            <AlertTriangle size={13} />
                          </span>
                        )}
                      </div>
                    );
                  })}
                </div>

                {totalIssues > 0 && (
                  <div className={styles.blockedPanel}>
                    <div className={styles.blockedTitle}>
                      <AlertTriangle size={14} />
                      <span>Not ready to start</span>
                    </div>
                    {groupBlockReasons.map((msg, i) => (
                      <div key={i} className={styles.blockedReason} dir="auto">
                        {msg}
                      </div>
                    ))}
                    <div className={styles.blockedHint}>
                      Set laps in Categories and check riders in at Check-In to enable start.
                    </div>
                  </div>
                )}

                <div className={styles.actions}>
                  {[30, 60, 120].map((sec) => (
                    <button
                      key={sec}
                      className={`${styles.countdownBtn} ${totalIssues > 0 || (otherWaveRunning && !overlapOk) ? styles.btnBlocked : ""}`}
                      aria-disabled={totalIssues > 0 || (otherWaveRunning && !overlapOk)}
                      title={totalIssues > 0 ? "Resolve check-in / laps issues first" : undefined}
                      onClick={() => {
                        if (otherWaveRunning && !overlapOk) { setPendingGroup(group); setBlockedNotice(true); return; }
                        const errors = groupProblems(group);
                        if (errors.length > 0) { setStartError(errors); return; }
                        setCountdown({ groupId: group.id, seconds: sec });
                      }}
                    >
                      ⏱ {sec === 30 ? "30s" : sec === 60 ? "1 Min" : "2 Min"}
                    </button>
                  ))}
                  <button
                    data-testid="start-all"
                    className={`${styles.startBtn} ${totalIssues > 0 || (otherWaveRunning && !overlapOk) ? styles.btnBlocked : ""}`}
                    aria-disabled={totalIssues > 0 || (otherWaveRunning && !overlapOk)}
                    title={totalIssues > 0 ? "Resolve check-in / laps issues first" : undefined}
                    onClick={() => startGroup(group)}
                  >
                    <img src={Icons.buttonStart} alt="" width={14} height={14} />
                    Start All
                  </button>
                </div>
              </>
            ) : (
              <div className={styles.emptyStart}>
                <p>No categories assigned to this start</p>
                {canSchedule && (
                  <Button variant="secondary" size="sm" onClick={() => setEditingStartId(group.id)}>
                    Add Categories
                  </Button>
                )}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
};

export default StartManager;
