/**
 * VISION: the race's registration mode as the app last learned it from the server (administrator only; absent everywhere else).
 * The one tiny integration point of the LIVE lap path: `recordLap` asks whether a manual lap is blocked (CAMERA_ONLY) so the judge is
 * told at once instead of seeing a lap that the server then refuses. The server enforces the same rule (server/src/vision/policy.ts).
 * When VISION is off, unknown or not available to this user, nothing is blocked: the race behaves exactly as without the module.
 */
import { create } from "zustand";
import type { VisionMode } from "../../shared/vision/modes";

interface State {
  modes: Record<string, VisionMode | undefined>;
  set(raceUuid: string, mode: VisionMode | null): void;
}

export const useVisionMode = create<State>((set) => ({
  modes: {},
  set: (raceUuid, mode) => set((s) => (s.modes[raceUuid] === (mode ?? undefined) ? s : { modes: { ...s.modes, [raceUuid]: mode ?? undefined } })),
}));

export const visionModeOf = (raceUuid: string): VisionMode | null => useVisionMode.getState().modes[raceUuid] ?? null;
/** A judge's tapped, spoken or typed lap is refused in CAMERA_ONLY (corrections and recovered passages are not laps of this kind). */
export const manualLapBlocked = (raceUuid: string): boolean => visionModeOf(raceUuid) === "CAMERA_ONLY";
/** A camera may register in HYBRID and CAMERA_ONLY; in COMMISSAIRE_ONLY it only observes. */
export const cameraMayRegister = (raceUuid: string): boolean => {
  const m = visionModeOf(raceUuid);
  return m === "HYBRID" || m === "CAMERA_ONLY";
};
