/**
 * Team: "Your role" and the members' table — name (email under it) and the six role columns
 * (shared/race/teamRoles). Presentation only: the server enforces who may change what (only the
 * creator appoints, changes or removes an admin; the creator's own access can't be changed).
 * Wave limits and older per-screen settings are kept untouched and only named under the judge.
 */
import React, { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { UserMinus, UserPlus, RotateCcw, Share2 } from "lucide-react";
import useRaceStore from "@/stores/racesStore";
import AddJudges from "./AddJudges";
import JudgeHistory from "./JudgeHistory";
import { shareJudgeLink } from "./shareJudgeLink";
import { team, type AccessSummary, type Member, type PendingJudge } from "@/services/live/liveClient";
import { TEAM_COLUMNS, cellState, setColumn, type TeamColumn } from "../../shared/race/teamRoles";
import live from "./live.module.css";
import styles from "./teamTable.module.css";

const REFRESH_MS = 15_000;
const msg = (e: unknown) => (e instanceof Error ? e.message : String(e));

const LABELS: Record<TeamColumn, [string, string]> = {
  admin: ["Admin (all)", "Everything except deleting the race and appointing admins."],
  viewer: ["Viewer", "Read-only."],
  start: ["Start", "Check-In, starting waves, adding riders, DNS."],
  finish: ["Finish", "Recording crossings and laps, DNF / DSQ, finishing waves."],
  standings: ["Standings", "Correcting results."],
  approve: ["Approve", "Approving results."],
};

function useColumnText() {
  const { t } = useTranslation();
  return {
    name: (c: TeamColumn) => t(`teamUi.role_${c}`, LABELS[c][0]),
    help: (c: TeamColumn) => t(`teamUi.help_${c}`, LABELS[c][1]),
  };
}

/** What the signed-in user is in this race, and what that lets them do. */
export function MyRole({ access }: { access: AccessSummary }) {
  const { t } = useTranslation();
  const text = useColumnText();
  const mine = access.roles.includes("admin")
    ? (["admin"] as TeamColumn[])
    : TEAM_COLUMNS.filter((c) => c !== "admin" && cellState(access, c) !== "off");
  const rows: [string, string][] = access.isOwner
    ? [[t("teamUi.creator", "Race creator"), t("teamUi.creatorHelp", "Full control of this race.")]]
    : (mine.length ? mine : (["viewer"] as TeamColumn[])).map((c) => [text.name(c), text.help(c)]);
  return (
    <div className={live.card} data-testid="team-my-role">
      <h2 className={live.subtitle}>{t("teamUi.yourRole", "Your role")}</h2>
      <ul className={styles.mine}>
        {rows.map(([name, help]) => (
          <li key={name} dir="auto">
            <strong>{name}</strong> <span className={live.muted}>{help}</span>
          </li>
        ))}
      </ul>
      {access.waves && <p className={live.muted}>{t("teamUi.waves", "Waves {{waves}}", { waves: access.waves.join(", ") })}</p>}
    </div>
  );
}

export function TeamTable({ raceUuid, isOwner, canManage, memberWrites }: { raceUuid: string; isOwner: boolean; canManage: boolean; memberWrites: boolean }) {
  const { t } = useTranslation();
  const text = useColumnText();
  const [members, setMembers] = useState<Member[] | null>(null);
  const [pending, setPending] = useState<PendingJudge[]>([]);
  const [removed, setRemoved] = useState<Member[]>([]);
  const [adding, setAdding] = useState(false);
  const [history, setHistory] = useState<Member | null>(null);
  const raceName = useRaceStore((st) => st.races.find((r) => r.uuid === raceUuid)?.name) ?? "";
  const [saving, setSaving] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const busy = useRef(false);

  const load = useCallback(async () => {
    try {
      const r = await team.members(raceUuid);
      setMembers(r.members.filter((m) => !m.revokedAt));
      setRemoved(r.members.filter((m) => !!m.revokedAt));
      setPending(r.pending ?? []);
    } catch (e) {
      setError(msg(e));
    }
  }, [raceUuid]);

  // Judges who just joined appear without leaving the screen.
  useEffect(() => {
    void load();
    const again = () => {
      if (!document.hidden && !busy.current) void load();
    };
    const timer = window.setInterval(again, REFRESH_MS);
    window.addEventListener("focus", again);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", again);
    };
  }, [load]);

  const run = async (userId: string, change: () => Promise<unknown>) => {
    busy.current = true;
    setSaving(userId);
    setError(null);
    try {
      await change();
    } catch (e) {
      setError(msg(e));
    } finally {
      await load();
      busy.current = false;
      setSaving(null);
    }
  };

  const toggle = (m: Member, column: TeamColumn, on: boolean) =>
    run(m.userId, async () => {
      const next = setColumn(m, column, on);
      // The first working role the creator hands out turns judging on; later the switch is theirs.
      const works = (x: { roles: Member["roles"] }) => x.roles.some((r) => r !== "viewer");
      const first = !(members ?? []).some((x) => !x.isOwner && works(x));
      // The tick shows at once; run() reloads what was really saved.
      setMembers((list) => list && list.map((x) => (x.userId === m.userId ? { ...x, ...next } : x)));
      await team.updateMember(raceUuid, m.userId, next);
      if (isOwner && !memberWrites && first && works(next)) await team.setMemberWrites(raceUuid, true);
    });

  const remove = (m: Member) => {
    if (!window.confirm(t("teamUi.removeConfirm", "Remove {{name}} from this race?", { name: m.name }))) return;
    void run(m.userId, () => team.removeMember(raceUuid, m.userId));
  };

  const chip = (status: "pending" | "joined" | "synced" | "removed") => {
    const text = {
      pending: t("teamUi.statusPending", "Pending"),
      joined: t("teamUi.statusJoined", "Joined"),
      synced: t("teamUi.statusSynced", "Synced"),
      removed: t("teamUi.statusRemoved", "Removed"),
    }[status];
    return <span className={styles.chip} data-status={status} data-testid={`judge-status-${status}`} title={text}>{text}</span>;
  };

  const note = (m: Member): string =>
    [
      m.isOwner ? t("teamUi.creator", "Race creator") : "",
      m.trialUntil ? t("teamUi.trial", "Trial access") : "",
      m.permissions.waves ? t("teamUi.waves", "Waves {{waves}}", { waves: m.permissions.waves.join(", ") }) : "",
      m.permissions.categories || m.permissions.screens ? t("teamUi.custom", "Custom limits") : "",
    ].filter(Boolean).join(" · ");

  const waiting = !memberWrites && (members ?? []).some((m) => !m.isOwner && m.roles.some((r) => r !== "viewer"));

  return (
    <div className={`${live.card} ${styles.wrap}`}>
      <div className={live.spread}>
        <h2 className={live.subtitle}>{t("live.members", "Members")}</h2>
        {canManage && (
          <button type="button" className={live.button} onClick={() => setAdding(true)} data-testid="add-judges">
            <UserPlus size={16} aria-hidden="true" /> {t("teamUi.addJudges", "Add Judges")}
          </button>
        )}
      </div>
      {history && <JudgeHistory raceUuid={raceUuid} userId={history.userId} name={history.name} onClose={() => setHistory(null)} />}
      {adding && <AddJudges raceUuid={raceUuid} isOwner={isOwner} onClose={() => setAdding(false)} onDone={() => void load()} />}
      {waiting && <p className={live.muted} data-testid="team-judging-paused">{t("teamUi.paused", "Judging is paused: roles take effect when the race creator turns it on.")}</p>}
      {error && <p className={live.error} role="alert" dir="auto">{error}</p>}
      <table className={styles.table} data-testid="team-table">
        <thead>
          <tr>
            <th scope="col">{t("teamUi.judge", "Judge")}</th>
            {TEAM_COLUMNS.map((c) => <th key={c} scope="col" title={text.help(c)}>{text.name(c)}</th>)}
            <th scope="col"><span className={styles.srOnly}>{t("teamUi.remove", "Remove")}</span></th>
          </tr>
        </thead>
        <tbody>
          {(members ?? []).map((m) => {
            const locked = m.isOwner || !canManage || (!isOwner && m.roles.includes("admin"));
            return (
              <tr key={m.userId} data-testid="team-member">
                <th scope="row">
                  {canManage && !m.isOwner ? (
                    <button type="button" className={styles.nameBtn} dir="auto" onClick={() => setHistory(m)} data-testid="judge-name">{m.name}</button>
                  ) : <span dir="auto">{m.name}</span>}
                  {m.email && <span className={styles.email} dir="ltr">{m.email}</span>}
                  {note(m) && <span className={styles.note} dir="auto">{note(m)}</span>}
                  {!m.isOwner && <span>{chip(m.synced ? "synced" : "joined")}</span>}
                </th>
                {TEAM_COLUMNS.map((c) => {
                  const state = m.isOwner ? (c === "viewer" ? "off" : "on") : cellState(m, c);
                  const included = c !== "admin" && c !== "viewer" && m.roles.includes("admin");
                  return (
                    <td key={c}>
                      <label className={styles.cell}>
                        <input
                          type="checkbox"
                          data-testid={`team-${c}`}
                          data-state={state}
                          aria-label={`${m.name}: ${text.name(c)}`}
                          checked={state === "on"}
                          ref={(el) => {
                            if (el) el.indeterminate = state === "partial";
                          }}
                          disabled={locked || saving !== null || included || (c === "admin" && !isOwner) || (c === "viewer" && state === "on")}
                          onChange={(e) => void toggle(m, c, e.target.checked)}
                        />
                        <span className={styles.cellName} aria-hidden="true">{text.name(c)}</span>
                      </label>
                    </td>
                  );
                })}
                <td className={styles.actions}>
                  {!locked && (
                    <button type="button" className={styles.remove} onClick={() => remove(m)} disabled={saving !== null} aria-label={`${t("teamUi.remove", "Remove")} ${m.name}`} data-testid="judge-remove">
                      <UserMinus size={16} aria-hidden="true" />
                    </button>
                  )}
                </td>
              </tr>
            );
          })}
          {pending.map((p) => (
            <tr key={p.id} data-testid="team-pending">
              <th scope="row">
                <span dir="auto">{p.name}</span>
                {p.email && <span className={styles.email} dir="ltr">{p.email}</span>}
                <span>{chip("pending")}</span>
              </th>
              {TEAM_COLUMNS.map((c) => (
                <td key={c}><input type="checkbox" readOnly disabled checked={cellState(p, c) === "on"} aria-label={`${p.name}: ${text.name(c)}`} /></td>
              ))}
              <td className={styles.actions}>
                {canManage && (
                  <button type="button" className={styles.restore} aria-label={`${t("teamUi.shareInvitation", "Share Invitation")} ${p.name}`} title={t("teamUi.shareInvitation", "Share Invitation")} data-testid="judge-share-invitation"
                    onClick={() => void shareJudgeLink(raceUuid, raceName, t("teamUi.shareText", 'Judge "{{race}}" with me on Commissaire:', { race: raceName })).catch((e) => setError(msg(e)))}>
                    <Share2 size={16} aria-hidden="true" />
                  </button>
                )}
              </td>
            </tr>
          ))}
          {removed.map((m) => (
            <tr key={m.userId} data-testid="team-removed">
              <th scope="row">
                {canManage ? <button type="button" className={styles.nameBtn} dir="auto" onClick={() => setHistory(m)} data-testid="judge-name">{m.name}</button> : <span dir="auto">{m.name}</span>}
                {m.email && <span className={styles.email} dir="ltr">{m.email}</span>}
                <span>{chip("removed")}</span>
              </th>
              <td colSpan={TEAM_COLUMNS.length} />
              <td className={styles.actions}>
                {canManage && !(!isOwner && m.roles.includes("admin")) && (
                  <button type="button" className={styles.restore} disabled={saving !== null} aria-label={`${t("teamUi.restore", "Restore")} ${m.name}`} data-testid="judge-restore" onClick={() => void run(m.userId, () => team.restoreMember(raceUuid, m.userId))}>
                    <RotateCcw size={16} aria-hidden="true" />
                  </button>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
