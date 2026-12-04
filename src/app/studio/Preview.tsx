/** Moment, view and layout controls around the TV preview; says why something would not be shown. */
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { clampGuards, DEFAULT_GUARDS, NO_BROADCAST, type BroadcastPayload } from "../../shared/broadcast/studio";
import { buildSnapshot } from "../share/broadcast/core/snapshot";
import { protection, type Protection } from "../share/studio/protection";
import { featuredRiders } from "../share/studio/spotlight";
import { studio, type Org, type RaceDetail, type RaceSettings } from "./api";
import type { PreviewMessage } from "./PreviewFrame";
import { MOMENTS, previewInput, type Moment } from "./synthetic";
import styles from "./studio.module.css";

type Show = PreviewMessage["show"];

export function Preview({ org, race, form }: { org: Org; race: RaceDetail; form: Partial<RaceSettings> }) {
  const { t } = useTranslation();
  const [moment, setMoment] = useState<Moment>("before");
  const [show, setShow] = useState<Show>("board");
  const [layout, setLayout] = useState<"modern" | "classic">("modern");
  const [turn, setTurn] = useState(0);
  const [payload, setPayload] = useState<BroadcastPayload>(NO_BROADCAST);
  const [error, setError] = useState<string | null>(null);
  const [ready, setReady] = useState(0);
  const frame = useRef<HTMLIFrameElement>(null);
  const [box, setBox] = useState<HTMLDivElement | null>(null);

  // The content as the unsaved form would give it (nothing is written).
  const asked = JSON.stringify(form);
  useEffect(() => {
    let alive = true;
    const timer = setTimeout(() => {
      studio
        .preview(org.accountId, race.uuid, JSON.parse(asked) as Partial<RaceSettings>)
        .then((p) => alive && (setPayload(p), setError(null)))
        .catch((e: Error) => alive && setError(e.message));
    }, 400);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [org.accountId, race.uuid, asked]);

  const input = useMemo(() => previewInput(race.state, moment, Date.now()), [race.state, moment]);

  const post = useCallback(() => {
    const message: PreviewMessage = { type: "studio-preview", input, payload, show, layout, turn };
    frame.current?.contentWindow?.postMessage(message, window.location.origin);
  }, [input, payload, show, layout, turn]);
  useEffect(() => post(), [post, ready]);
  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      if (e.origin === window.location.origin && e.source === frame.current?.contentWindow && e.data?.type === "studio-preview-ready") setReady((n) => n + 1);
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, []);

  // The iframe is a real 1920×1080 screen, scaled to the card.
  useEffect(() => {
    if (!box) return;
    const fit = () => {
      if (frame.current) frame.current.style.transform = `scale(${box.clientWidth / 1920})`;
    };
    fit();
    const watch = new ResizeObserver(fit);
    watch.observe(box);
    return () => watch.disconnect();
  }, [box]);

  const why = reason();
  function reason(): string | null {
    if (error) return error;
    if (form.stopped) return t("studio.preview.stopped", "Emergency stop is on");
    if (!form.enabled) return t("studio.preview.off", "Broadcast content is off for this race");
    if (show === "board") return null;
    const snapshot = buildSnapshot(input, Date.now());
    const blocked = protection(snapshot, payload.settings ? clampGuards(payload.settings.guards) : DEFAULT_GUARDS, Date.now());
    if (blocked) return protectedText(blocked);
    if (show === "spot") {
      if (layout === "classic") return t("studio.preview.classicSpot", "Rider Spotlight exists only in the Modern layout");
      return featuredRiders(snapshot, payload, false).length ? null : t("studio.preview.noSpot", "No rider would be featured at this moment");
    }
    if (snapshot.phase === "running") return t("studio.preview.runningBreak", "Full-screen breaks never run while a wave is racing");
    return payload.ads.some((a) => a.placements.includes("TV_FULLSCREEN")) ? null : t("studio.preview.noAd", "No published full-screen advertisement is assigned");
  }
  function protectedText(p: Protection): string {
    const texts: Record<Protection, string> = {
      stale: "Protected: race data is not up to date",
      start_soon: "Protected: a start is about to happen",
      just_started: "Protected: a wave has just started",
      final_laps: "Protected: riders are on their final lap",
      just_finished: "Protected: a finish has just happened",
    };
    return t(`studio.preview.protected.${p}`, texts[p]);
  }

  const momentLabel: Record<Moment, string> = { before: "Before start", soon: "Start soon", live: "Live", final: "Final lap", between: "Between waves", results: "Results" };
  const showLabel: Record<Show, string> = { board: "Race screen", spot: "Show Spotlight", break: "Show break" };

  return (
    <div data-testid="studio-preview">
      <div className={styles.seg} style={{ marginBottom: 8 }}>
        {MOMENTS.map((m) => (
          <button key={m} type="button" aria-pressed={moment === m} onClick={() => setMoment(m)} data-testid={`preview-moment-${m}`}>
            {t(`studio.preview.moment.${m}`, momentLabel[m])}
          </button>
        ))}
      </div>
      <div className={styles.between} style={{ marginBottom: 8 }}>
        <div className={styles.seg}>
          {(Object.keys(showLabel) as Show[]).map((s) => (
            <button key={s} type="button" aria-pressed={show === s} onClick={() => setShow(s)} data-testid={`preview-show-${s}`}>
              {t(`studio.preview.show.${s}`, showLabel[s])}
            </button>
          ))}
          {show === "spot" && <button type="button" onClick={() => setTurn((n) => n + 1)}>{t("studio.preview.next", "Next rider ›")}</button>}
        </div>
        <div className={styles.seg}>
          {(["modern", "classic"] as const).map((l) => (
            <button key={l} type="button" aria-pressed={layout === l} onClick={() => setLayout(l)}>
              {l === "modern" ? "Modern" : "Classic"}
            </button>
          ))}
        </div>
      </div>
      {why && (
        <div className={styles.banner} role="status" data-testid="preview-note">
          {why} — {t("studio.preview.raceStays", "the race screen stays.")}
        </div>
      )}
      <div className={styles.tvBox} ref={setBox}>
        <iframe ref={frame} src="/studio-preview" title={t("studio.preview.title", "Preview")} />
      </div>
      <p className={styles.muted}>{t("studio.preview.invented", "Your categories and start list; positions and times in this preview are invented.")}</p>
    </div>
  );
}
