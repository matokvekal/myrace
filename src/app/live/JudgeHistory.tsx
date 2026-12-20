/** TEAM → click a judge's name: this judge's races, status and role/removal timeline (read-only, from the server). */
import React, { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { team, type JudgeHistory as History } from "@/services/live/liveClient";
import live from "./live.module.css";
import styles from "./teamTable.module.css";

const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString() : "");

export default function JudgeHistory({ raceUuid, userId, name, onClose }: { raceUuid: string; userId: string; name: string; onClose: () => void }) {
  const { t } = useTranslation();
  const [data, setData] = useState<History | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    team.judgeHistory(raceUuid, userId).then(setData).catch((e) => setError(e instanceof Error ? e.message : String(e)));
  }, [raceUuid, userId]);
  const status = (s: string) => t(`teamUi.hist_${s}`, { invited: "Invited", joined: "Joined", participated: "Participated", removed: "Removed" }[s] ?? s);
  const kind = (k: string) => t(`teamUi.step_${k}`, { invited: "Invited", assignment: "Roles set", joined: "Joined", roles: "Roles changed", removed: "Removed", restored: "Restored" }[k] ?? k);
  return (
    <div className={styles.dialogBack} role="dialog" aria-modal="true" aria-label={t("teamUi.history", "Judge history")} data-testid="judge-history">
      <div className={`${live.card} ${styles.dialog}`}>
        <h2 className={live.subtitle} dir="auto">{name}</h2>
        {error && <p className={live.error} role="alert" dir="auto">{error}</p>}
        {!data && !error && <p className={live.muted}>…</p>}
        {data?.races.map((r) => (
          <section key={r.raceUuid} data-testid="judge-history-race">
            <strong dir="auto">{r.name}</strong>{" "}
            <span className={styles.chip} data-status={r.status === "removed" ? "removed" : r.status === "invited" ? "pending" : r.status === "joined" ? "joined" : "synced"}>{status(r.status)}</span>
            <p className={live.muted} dir="auto">{[r.date, r.location, r.roles.join(", ")].filter(Boolean).join(" · ")}</p>
            <p className={live.muted}>{t("teamUi.actions", "Actions recorded: {{n}}", { n: r.actions })}</p>
            <ul className={styles.mine}>
              {r.timeline.map((s, i) => (
                <li key={i} dir="auto">
                  {when(s.at)} · <strong>{kind(s.kind)}</strong>{s.roles ? ` (${s.roles.join(", ")})` : ""}{s.by ? ` — ${s.by}` : ""}
                </li>
              ))}
            </ul>
          </section>
        ))}
        {data && data.races.length === 0 && <p className={live.muted}>{t("teamUi.noHistory", "No history yet.")}</p>}
        <div className={styles.dialogActions}>
          <button type="button" className={live.button} onClick={onClose} data-testid="judge-history-close">{t("teamUi.close", "Close")}</button>
        </div>
      </div>
    </div>
  );
}
