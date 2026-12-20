/** Activity Log: administrative changes, and playback totals reported by venue screens. */
import React, { useState } from "react";
import { useTranslation } from "react-i18next";
import { studio, type Org } from "./api";
import { Loading, useLoad } from "./ui";
import styles from "./studio.module.css";

const ACTIONS: Record<string, string> = {
  race_added: "Added the race to the Studio",
  race_saved: "Saved race broadcast settings",
  race_removed: "Removed the race from the Studio",
  stopped: "Stopped all content",
  resumed: "Resumed content",
  ad_created: "Created advertisement",
  ad_saved: "Saved advertisement",
  ad_file_uploaded: "Uploaded file",
  ad_published: "Published advertisement",
  ad_unpublished: "Unpublished advertisement",
  ad_assigned: "Assigned advertisement",
  ad_unassigned: "Unassigned advertisement",
  ad_deleted: "Deleted advertisement",
  rider_created: "Created rider profile",
  rider_saved: "Saved rider profile",
  rider_photo_uploaded: "Uploaded rider photo",
  rider_consent_recorded: "Recorded publication consent",
  rider_consent_withdrawn: "Withdrew publication consent",
  rider_published: "Published rider profile",
  rider_unpublished: "Unpublished rider profile",
  rider_deleted: "Deleted rider profile",
};

const duration = (s: number) => (s >= 60 ? `${Math.floor(s / 60)} min ${String(s % 60).padStart(2, "0")} s` : `${s} s`);

export function Log({ org }: { org: Org }) {
  const { t } = useTranslation();
  const log = useLoad(() => studio.log(org.accountId), org.accountId);
  const [tab, setTab] = useState<"changes" | "plays">("changes");
  const [race, setRace] = useState("");
  if (!log.data) return <Loading error={log.error} />;
  const races = new Map<string, string>();
  for (const r of [...log.data.changes, ...log.data.plays]) if (r.raceUuid && r.race) races.set(r.raceUuid, r.race);
  const changes = log.data.changes.filter((c) => !race || c.raceUuid === race);
  const plays = log.data.plays.filter((p) => !race || p.raceUuid === race);
  return (
    <>
      <div className={styles.card}>
        <div className={styles.between}>
          <h1>{t("studio.nav.log", "Activity Log")}</h1>
          <div className={styles.row}>
            <div className={styles.seg}>
              <button type="button" aria-pressed={tab === "changes"} onClick={() => setTab("changes")}>{t("studio.log.changes", "Changes")}</button>
              <button type="button" aria-pressed={tab === "plays"} onClick={() => setTab("plays")}>{t("studio.log.playback", "Playback")}</button>
            </div>
            <select aria-label={t("studio.log.filter", "Filter by race")} value={race} onChange={(e) => setRace(e.target.value)} style={{ width: "auto" }}>
              <option value="">{t("studio.log.allRaces", "All races")}</option>
              {[...races].map(([id, name]) => <option key={id} value={id}>{name}</option>)}
            </select>
          </div>
        </div>
      </div>
      <div className={styles.card}>
        <div className={styles.scroll}>
          {tab === "changes" ? (
            <table className={styles.table} data-testid="log-changes">
              <thead>
                <tr>
                  <th>{t("studio.log.when", "When")}</th><th>{t("studio.log.who", "Who")}</th><th>{t("studio.log.what", "What")}</th>
                  <th>{t("studio.log.item", "Item")}</th><th>{t("studio.log.race", "Race")}</th>
                </tr>
              </thead>
              <tbody>
                {changes.map((c, i) => (
                  <tr key={i}>
                    <td>{new Date(c.at).toLocaleString()}</td>
                    <td><bdi>{c.who ?? "—"}</bdi></td>
                    <td>{t(`studio.log.action.${c.action}`, ACTIONS[c.action] ?? c.action)}</td>
                    <td><bdi>{c.item ?? "—"}</bdi></td>
                    <td><bdi>{c.race ?? "—"}</bdi></td>
                  </tr>
                ))}
                {!changes.length && <tr><td colSpan={5}>{t("studio.log.nothing", "Nothing recorded.")}</td></tr>}
              </tbody>
            </table>
          ) : (
            <table className={styles.table} data-testid="log-plays">
              <thead>
                <tr>
                  <th>{t("studio.log.date", "Date")}</th><th>{t("studio.log.race", "Race")}</th><th>{t("studio.log.item", "Item")}</th><th>{t("studio.log.where", "Where")}</th>
                  <th>{t("studio.log.times", "Times shown")}</th><th>{t("studio.log.total", "Total time")}</th>
                </tr>
              </thead>
              <tbody>
                {plays.map((p, i) => (
                  <tr key={i}>
                    <td>{p.day}</td>
                    <td><bdi>{p.race ?? "—"}</bdi></td>
                    <td><bdi>{p.item ?? t("studio.log.deleted", "(deleted)")}</bdi></td>
                    <td>{p.placement === "break" ? t("studio.place.TV_FULLSCREEN", "Full screen") : t("studio.planner.spotlight", "Rider Spotlight")}</td>
                    <td>{p.plays}</td>
                    <td dir="ltr">{duration(p.seconds)}</td>
                  </tr>
                ))}
                {!plays.length && <tr><td colSpan={6}>{t("studio.log.nothing", "Nothing recorded.")}</td></tr>}
              </tbody>
            </table>
          )}
        </div>
        {tab === "plays" && <p className={styles.muted}>{t("studio.log.playsNote", "Reported only by screens opened with the venue screen link, as daily totals of full-screen breaks and Spotlight. It does not show that anyone watched.")}</p>}
      </div>
    </>
  );
}
