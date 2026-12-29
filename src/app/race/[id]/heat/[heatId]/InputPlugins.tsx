/**
 * INPUT PLUGINS: the one LIVE entry point for rider input sources (a plug icon). Today the only source is the existing
 * voice input, driven by the existing store and handlers; nothing here records a rider by itself. A source that is not
 * available on this device is not listed. See docs/input-sdk-architecture.md for the future sources.
 */
import React, { useState } from "react";
import { createPortal } from "react-dom";
import { Plug, Mic, List, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import { useVoiceSettingsStore } from "@/stores/voiceSettingsStore";
import { isIos, isStandalone } from "@/components/pwa/usePwaInstall";
import { useNavigate, useInRouterContext } from "react-router-dom";
import PrivateTag, { privateClass } from "../../../../components/private/PrivateTag";
import { usePluginEntries } from "../../../../plugins/menu";
import { useVisionAccess } from "../../../../vision/useVisionAccess";
import { useCameraModal } from "./CameraPlugin";
import styles from "./inputPlugins.module.css";

/** The other input sources this user may use in this race: VISION and drop-in plugins. */
function MorePlugins({ raceUuid, onPick }: { raceUuid: string; onPick(): void }) {
  const vision = useVisionAccess(raceUuid);
  const entries = usePluginEntries(raceUuid);
  const navigate = useNavigate();
  const rows = [
    ...(vision.enabled && vision.serverUuid
      ? [{ id: "vision", name: "VISION", description: "Camera number recognition", private: true, run: () => useCameraModal.getState().setOpen(true) }]
      : []),
    ...entries.map((e) => ({ ...e, run: () => navigate(e.path) })),
  ];
  return (
    <>
      {rows.map((row) => (
        <button key={row.id} type="button" data-lv="btn" className={`${styles.entry} ${row.private ? privateClass : ""}`} data-testid={`plugin-${row.id}`} onClick={() => { onPick(); row.run(); }}>
          <strong>{row.name}</strong>
          <span className={styles.sub}>{row.description}</span>
          {row.private && <PrivateTag />}
        </button>
      ))}
    </>
  );
}

export const voiceSupported = (): boolean =>
  typeof window !== "undefined" && !!((window as any).SpeechRecognition || (window as any).webkitSpeechRecognition);

export interface AudioPluginControls {
  /** Listening was switched on by the judge. */
  active: boolean;
  isListening: boolean;
  heardCount: number;
  /** Absent where listening is not available (Keypad): settings only. */
  onToggle?: () => void;
  onShowHeard?: () => void;
  onUseCards?: () => void;
}

export default function InputPlugins({ audio, raceUuid }: { audio: AudioPluginControls; raceUuid?: string }) {
  const inRouter = useInRouterContext();
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const { settings, setEnabled, setLanguage, setAutoConfirm } = useVoiceSettingsStore();
  const supported = voiceSupported();
  const status = !audio.active ? "off" : audio.isListening ? "active" : "problem";
  const statusText =
    status === "off"
      ? t("plugins.off", "Off")
      : status === "active"
        ? t("plugins.listening", "Listening")
        : t("plugins.notConnected", "Not connected");
  const close = () => setOpen(false);

  return (
    <>
      <button
        type="button"
        className={styles.plugBtn}
        data-part="control-btn"
        data-testid="input-plugins-btn"
        data-status={status}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={`${t("plugins.title", "Input plugins")}${status === "off" ? "" : `: ${statusText}`}`}
        title={t("plugins.title", "Input plugins")}
        onClick={() => setOpen(true)}
      >
        <Plug size={20} aria-hidden="true" />
        {status !== "off" && <span className={styles.dot} data-status={status} aria-hidden="true" />}
      </button>
      {open &&
        createPortal(
          <div className={styles.overlay} onClick={close}>
            <div
              data-lv="sheet"
              className={styles.sheet}
              role="dialog"
              aria-label={t("plugins.title", "Input plugins")}
              data-testid="input-plugins-menu"
              onClick={(e) => e.stopPropagation()}
            >
              <div data-lv="head" className={styles.head}>
                <span>{t("plugins.title", "Input plugins")}</span>
                <button type="button" data-lv="btn" className={styles.close} onClick={close} aria-label={t("common.close", "Close")}>
                  <X size={18} aria-hidden="true" />
                </button>
              </div>
              {!supported ? (
                <p className={styles.note} data-testid="plugins-none">
                  {t("plugins.none", "No input plugins are available on this device.")}
                </p>
              ) : (
                <section className={styles.plugin} data-testid="plugin-audio">
                  <label data-lv="row" className={styles.row}>
                    <Mic size={18} aria-hidden="true" />
                    <span className={styles.grow}>
                      <strong>{t("plugins.audio", "Audio / Microphone")}</strong>
                      <span data-lv="muted" className={styles.sub}>{statusText}</span>
                    </span>
                    <input
                      type="checkbox"
                      className={styles.check}
                      checked={settings.enabled}
                      onChange={(e) => setEnabled(e.target.checked)}
                      data-testid="plugin-audio-enabled"
                      aria-label={t("prefs.voiceEnabled", "Voice input on Live (experimental)")}
                    />
                  </label>
                  {isIos() && isStandalone() && (
                    <p className={styles.note}>
                      {t("prefs.voiceIosPwa", "Voice doesn't work in the installed app on iPhone/iPad — open Commissaire in Safari.")}
                    </p>
                  )}
                  {settings.enabled && (
                    <>
                      {audio.onToggle ? (
                        <button
                          type="button"
                          data-lv={audio.active ? "btn" : "primary"}
                          className={styles.action}
                          data-testid="plugin-audio-toggle"
                          onClick={() => {
                            audio.onToggle!();
                            close();
                          }}
                        >
                          {audio.active ? t("plugins.stop", "Stop listening") : t("plugins.start", "Start listening")}
                        </button>
                      ) : (
                        <>
                          <p className={styles.note}>{t("plugins.cardsOnly", "Listening works in Cards mode.")}</p>
                          {audio.onUseCards && (
                            <button type="button" data-lv="btn" className={styles.action} onClick={() => { audio.onUseCards!(); close(); }}>
                              {t("plugins.useCards", "Go to Cards")}
                            </button>
                          )}
                        </>
                      )}
                      {audio.active && audio.onShowHeard && (
                        <button type="button" data-lv="btn" className={styles.action} data-testid="plugin-audio-heard" onClick={() => { audio.onShowHeard!(); close(); }}>
                          <List size={18} aria-hidden="true" /> {t("plugins.heard", "Heard numbers")} ({audio.heardCount})
                        </button>
                      )}
                      <div className={styles.row} role="group" aria-label={t("prefs.voiceLanguage", "Language")}>
                        <span className={styles.grow}>{t("prefs.voiceLanguage", "Language")}</span>
                        {([["en", "English"], ["he", "עברית"]] as const).map(([code, label]) => (
                          <button key={code} type="button" data-lv={settings.language === code ? "primary" : "btn"} className={styles.choice} aria-pressed={settings.language === code} onClick={() => setLanguage(code)}>
                            {label}
                          </button>
                        ))}
                      </div>
                      <label data-lv="row" className={styles.row}>
                        <span className={styles.grow}>{t("prefs.autoConfirm", "Auto-record spoken bibs")}</span>
                        <input type="checkbox" className={styles.check} checked={settings.autoConfirm} onChange={(e) => setAutoConfirm(e.target.checked)} data-testid="plugin-audio-auto" />
                      </label>
                    </>
                  )}
                </section>
              )}
              {raceUuid && inRouter && <MorePlugins raceUuid={raceUuid} onPick={close} />}
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}
