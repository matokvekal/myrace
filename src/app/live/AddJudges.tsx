/**
 * TEAM → Add Judges (TASK-029): a compact dialog with two ways to name judges before they join —
 * Existing Judges (people from races I manage) and Manual Entry (name + email). Roles are the same
 * six boxes as the table. The invitation link stays in JudgeInvite; the server decides everything.
 */
import React, { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { team } from "@/services/live/liveClient";
import { TEAM_COLUMNS, cellState, setColumn, type TeamColumn } from "../../shared/race/teamRoles";
import live from "./live.module.css";
import styles from "./teamTable.module.css";

const PICKABLE = TEAM_COLUMNS.filter((c) => c !== "viewer" && c !== "admin");
const msg = (e: unknown) => (e instanceof Error ? e.message : String(e));
type Judge = { userId: string; name: string; email: string | null };

export default function AddJudges({ raceUuid, isOwner, onClose, onDone }: { raceUuid: string; isOwner: boolean; onClose: () => void; onDone: () => void }) {
  const { t } = useTranslation();
  const [tab, setTab] = useState<"existing" | "manual">("existing");
  const [access, setAccess] = useState<{ roles: ReturnType<typeof setColumn>["roles"]; permissions: ReturnType<typeof setColumn>["permissions"] }>({ roles: ["viewer"], permissions: {} });
  const [q, setQ] = useState("");
  const [found, setFound] = useState<Judge[]>([]);
  const [picked, setPicked] = useState<string[]>([]);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (tab !== "existing") return;
    let off = false;
    const id = window.setTimeout(() => {
      team.myJudges(raceUuid, q.trim()).then((r) => !off && setFound(r.judges)).catch((e) => !off && setError(msg(e)));
    }, 250);
    return () => { off = true; window.clearTimeout(id); };
  }, [tab, q, raceUuid]);

  const label = (c: TeamColumn) => t(`teamUi.role_${c}`, c === "start" ? "Start" : c === "finish" ? "Finish" : c === "standings" ? "Standings" : "Approve");
  const manualOk = name.trim().length > 0 && /^\S+@\S+\.\S+$/.test(email.trim());
  const ready = tab === "existing" ? picked.length > 0 : manualOk;

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      const people = tab === "existing" ? picked.map((userId) => ({ userId })) : [{ name: name.trim(), email: email.trim() }];
      const r = await team.assign(raceUuid, { people, roles: access.roles, permissions: access.permissions });
      if (r.results.some((x) => x.status === "not_found")) throw new Error(t("teamUi.addNotFound", "Some people could not be added."));
      onDone();
      onClose();
    } catch (e) {
      setError(msg(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className={styles.dialogBack} role="dialog" aria-modal="true" aria-label={t("teamUi.addJudges", "Add Judges")} data-testid="add-judges-dialog">
      <div className={`${live.card} ${styles.dialog}`}>
        <h2 className={live.subtitle}>{t("teamUi.addJudges", "Add Judges")}</h2>
        <div role="tablist" className={styles.tabs}>
          {(["existing", "manual"] as const).map((k) => (
            <button key={k} role="tab" type="button" aria-selected={tab === k} data-testid={`add-judges-tab-${k}`} onClick={() => setTab(k)}>
              {k === "existing" ? t("teamUi.existingJudges", "Existing Judges") : t("teamUi.manualEntry", "Manual Entry")}
            </button>
          ))}
        </div>
        {tab === "existing" ? (
          <>
            <input type="search" dir="auto" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("teamUi.searchJudges", "Search name or email")} aria-label={t("teamUi.searchJudges", "Search name or email")} data-testid="add-judges-search" />
            <ul className={styles.pickList}>
              {found.length === 0 && <li className={live.muted}>{t("teamUi.noJudges", "No judges found.")}</li>}
              {found.map((j) => (
                <li key={j.userId}>
                  <label>
                    <input type="checkbox" checked={picked.includes(j.userId)} onChange={(e) => setPicked((p) => (e.target.checked ? [...p, j.userId] : p.filter((x) => x !== j.userId)))} />
                    <span dir="auto">{j.name}</span>
                    {j.email && <span className={styles.email} dir="ltr">{j.email}</span>}
                  </label>
                </li>
              ))}
            </ul>
          </>
        ) : (
          <>
            <input dir="auto" value={name} onChange={(e) => setName(e.target.value)} placeholder={t("teamUi.judgeName", "Name")} aria-label={t("teamUi.judgeName", "Name")} data-testid="add-judges-name" />
            <input type="email" dir="ltr" autoComplete="off" value={email} onChange={(e) => setEmail(e.target.value)} placeholder={t("teamUi.judgeEmail", "Email")} aria-label={t("teamUi.judgeEmail", "Email")} data-testid="add-judges-email" />
          </>
        )}
        <div className={styles.rolePick}>
          {PICKABLE.map((c) => (
            <label key={c}>
              <input type="checkbox" data-testid={`add-judges-${c}`} checked={cellState(access, c) === "on"} onChange={(e) => setAccess((a) => setColumn({ ...a }, c, e.target.checked))} />
              {label(c)}
            </label>
          ))}
        </div>
        <p className={live.muted}>{t("teamUi.addHint", "Roles apply when the judge joins with a verified email. Share the race link with them.")}</p>
        {error && <p className={live.error} role="alert" dir="auto">{error}</p>}
        <div className={styles.dialogActions}>
          <button type="button" className={live.button} onClick={onClose}>{t("teamUi.cancel", "Cancel")}</button>
          <button type="button" className={live.button} disabled={!ready || busy} onClick={() => void save()} data-testid="add-judges-save">{t("teamUi.add", "Add")}</button>
        </div>
      </div>
    </div>
  );
}
