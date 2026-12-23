/**
 * The CAMERA icon of LIVE, beside the input-plugin (voice) icon. Drawn only when the server says VISION is available to this user in this
 * race (private beta: the administrator); everyone else sees nothing. Opening it shows the live camera at once.
 */
import React, { lazy, Suspense, useCallback, useEffect } from "react";
import { create } from "zustand";
import { Camera } from "lucide-react";
import type { RiderProps } from "@/types/types";
import { useVisionAccess } from "../../../../vision/useVisionAccess";
import type { LapOutcome } from "./useLapRecording";
import styles from "./inputPlugins.module.css";

const CameraModal = lazy(() => import("../../../../vision/CameraModal"));

/** Shared so the plugin menu's VISION entry opens the same window as the camera button. */
export const useCameraModal = create<{ open: boolean; setOpen(open: boolean): void }>((set) => ({ open: false, setOpen: (open) => set({ open }) }));

export default function CameraPlugin({ raceUuid, isRacing, register }: { raceUuid: string; isRacing: (r: RiderProps) => boolean; register: (rider: RiderProps, at: Date) => LapOutcome }) {
  const access = useVisionAccess(raceUuid);
  const { open, setOpen } = useCameraModal();
  const close = useCallback(() => setOpen(false), [setOpen]);
  useEffect(() => () => setOpen(false), [setOpen]); // leaving LIVE closes the camera
  if (!access.enabled || !access.serverUuid) return null;
  return (
    <>
      <button
        type="button"
        className={styles.plugBtn}
        data-part="control-btn"
        data-testid="camera-btn"
        aria-label="Camera"
        aria-haspopup="dialog"
        title="Camera"
        onClick={() => setOpen(true)}
      >
        <Camera size={20} aria-hidden="true" />
        {open && <span className={styles.dot} data-status="active" aria-hidden="true" />}
      </button>
      {open && (
        <Suspense fallback={null}>
          <CameraModal raceUuid={raceUuid} serverUuid={access.serverUuid} mode={access.mode} isRacing={isRacing} register={register} onClose={close} />
        </Suspense>
      )}
    </>
  );
}
