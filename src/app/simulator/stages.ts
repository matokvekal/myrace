/** The prepared stages. Shared by the shell (menu) and the app frame (what to open). No app imports. */
export const STAGES = [
  { id: "schedule", en: "Schedule", he: "לוח זמנים" },
  { id: "checkin", en: "Check-In", he: "צ'ק-אין" },
  { id: "start", en: "Staging and Start", he: "היערכות וזינוק" },
  { id: "live", en: "LIVE Cards", he: "LIVE כרטיסים" },
  { id: "keypad", en: "LIVE Keypad", he: "LIVE מקלדת" },
  { id: "board", en: "Board", he: "טבלה" },
  { id: "finish", en: "Finish", he: "סיום" },
  { id: "results", en: "Results", he: "תוצאות" },
] as const;

export type StageId = (typeof STAGES)[number]["id"] | "full";

export const isStageId = (v: unknown): v is StageId => v === "full" || STAGES.some((s) => s.id === v);

/** The time of day each stage starts at. */
export const STAGE_TIME: Record<StageId, string> = {
  full: "07:40",
  schedule: "07:40",
  checkin: "07:45",
  start: "07:58",
  live: "09:00",
  keypad: "09:00",
  board: "09:00",
  finish: "09:15",
  results: "11:30",
};

export const SPEEDS = [1, 5, 10, 20] as const;
export type ArrivalMode = "auto" | "manual";

/** What the shell may ask of the app frame (the only coupling between them). */
export interface SimController {
  status(): SimStatus;
  setPaused(paused: boolean): void;
  setSpeed(speed: number): void;
  setArrivals(mode: ArrivalMode): void;
}

export interface SimStatus {
  paused: boolean;
  speed: number;
  arrivals: ArrivalMode;
  /** The simulated time of day, HH:MM:SS. */
  clock: string;
  /** Bibs crossing the line now that nobody has recorded yet (manual arrivals). */
  crossing: number[];
}

declare global {
  interface Window {
    __simulator?: SimController;
  }
}
