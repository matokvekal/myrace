import React, { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { isLiveRace } from "@/services/live/liveBridge";
import { refreshRaceData, useLiveRaceRoom } from "@/services/live/liveRaceRoom";
import { accessFor, detachRace, outboxCounts, publishRace, team, useLiveStore } from "@/services/live/liveClient";
import JudgeInvite from "./JudgeInvite";
import { MyRole, TeamTable } from "./TeamTable";
import styles from "./live.module.css";

const msg = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** Race → Team: your role, the judge invitation link and the members' roles (one table). */
export default function TeamPanel({ raceUuid }: { raceUuid: string }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const user = useLiveStore((s) => s.user);
  const access = useLiveStore((s) => s.access[raceUuid]) ?? accessFor(raceUuid);
  const [linked, setLinked] = useState(isLiveRace(raceUuid));
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // TEAM may be the first race screen opened: join the race so the server says what this user may do.
  useLiveRaceRoom(raceUuid);

  if (!user) {
    return (
      <div className={styles.card}>
        <h2 className={styles.subtitle}>{t("live.teamTitle", "Team")}</h2>
        <p className={styles.muted}>{t("live.teamSignIn", "Sign in to share this race with other commissaires.")}</p>
        <button className={styles.button} onClick={() => navigate(`/account?next=${encodeURIComponent(`/race/${raceUuid}`)}`)}>{t("live.signIn", "Sign in")}</button>
      </div>
    );
  }

  if (!linked) {
    return (
      <div className={styles.card}>
        <h2 className={styles.subtitle}>{t("live.shareTitle", "Share this race")}</h2>
        <p className={styles.muted}>
          {t("live.shareWhy", "Sharing uploads the race, categories and start list (no phone, email or ID numbers) so your team can work on it from their phones. Share before the first wave starts.")}
        </p>
        {error && <p className={styles.error} dir="auto">{error}</p>}
        <button
          className={styles.button}
          disabled={busy}
          data-testid="publish-race"
          onClick={async () => {
            setBusy(true);
            setError(null);
            try {
              await publishRace(raceUuid);
              setLinked(true);
            } catch (e) {
              setError(msg(e));
            } finally {
              setBusy(false);
            }
          }}
        >
          {t("live.share", "Share race")}
        </button>
      </div>
    );
  }

  // Not answered yet (or no connection): say so. Never show the creator as a viewer meanwhile.
  if (!access) {
    return (
      <div className={styles.card} data-testid="team-access-pending">
        <h2 className={styles.subtitle}>{t("live.teamTitle", "Team")}</h2>
        <p className={styles.muted}>{t("live.teamAccessPending", "Checking your access to this race… A connection to the server is needed.")}</p>
        <button className={styles.button} onClick={() => void refreshRaceData(raceUuid)}>{t("live.teamRetry", "Try again")}</button>
      </div>
    );
  }
  const canManage = !!access.screens.team.update;
  // Admins see the table even while judging is paused (read-only then); other judges only their role.
  const canSee = !!access.screens.team.view;
  return (
    <div className={styles.inner} style={{ maxWidth: "none" }}>
      <MyRole access={access} />
      {!access.isOwner && access.memberWrites === false && (
        <div className={styles.card}>
          <p className={styles.muted} data-testid="member-writes-off">
            {t("live.memberWritesOffNote", "The race owner hasn't turned on judging for this race yet — you can view it, not change it.")}
          </p>
        </div>
      )}
      {canManage && <JudgeInvite raceUuid={raceUuid} />}
      {canSee && <TeamTable raceUuid={raceUuid} isOwner={access.isOwner} canManage={canManage} memberWrites={!!access.memberWrites} />}
      {access.isOwner && <MemberWritesSwitch raceUuid={raceUuid} enabled={!!access.memberWrites} />}
      <div className={styles.card}>
        <button
          className={styles.danger}
          onClick={async () => {
            // Say exactly what stays behind (0.2): unsent and refused Actions are kept on this phone.
            const { pending, rejected } = await outboxCounts(raceUuid);
            const kept = pending || rejected
              ? " " + t("live.detachKept", "{{pending}} waiting to be sent and {{rejected}} not applied stay on this phone; they are no longer shown once syncing stops.", { pending, rejected })
              : "";
            if (window.confirm(t("live.detachConfirm", "Stop syncing this race on this phone? Your local copy and anything still waiting to be sent stay here.") + kept)) {
              detachRace(raceUuid);
              setLinked(false);
            }
          }}
        >
          {t("live.detach", "Work offline on this phone (stop syncing)")}
        </button>
      </div>
    </div>
  );
}

/** Owner only: pause or allow judging in THIS race. Off = members only view. The server enforces it. */
function MemberWritesSwitch({ raceUuid, enabled }: { raceUuid: string; enabled: boolean }) {
  const { t } = useTranslation();
  const [busy, setBusy] = useState(false);
  const [on, setOn] = useState(enabled);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => setOn(enabled), [enabled]);
  return (
    <div className={styles.card}>
      <label className={styles.spread}>
        <span>
          <strong>{t("live.memberWrites", "Judges can record in this race")}</strong>
          <br />
          <span className={styles.muted}>
            {t("live.memberWritesHelp", "Off: only you change the race.")}
          </span>
        </span>
        <input
          type="checkbox"
          data-testid="member-writes-toggle"
          checked={on}
          disabled={busy}
          onChange={async (e) => {
            const next = e.target.checked;
            setBusy(true);
            setError(null);
            try {
              await team.setMemberWrites(raceUuid, next);
              setOn(next);
            } catch (err) {
              setError(msg(err));
            } finally {
              setBusy(false);
            }
          }}
        />
      </label>
      {error && <p className={styles.error} dir="auto">{error}</p>}
    </div>
  );
}
