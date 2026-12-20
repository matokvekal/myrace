import React, { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { canAmendResults, canOnScreen, isLiveRace, liveAllows, liveDispatch } from "@/services/live/liveBridge";
import AmendResult from "./AmendResult";
import useRaceStore from "@/stores/racesStore";
import { RiderProps } from "@/types/types";
import styles from "./results.module.css";

/**
 * Results judge (0.2) — correct a rider's lap count or out-status from the Results tab.
 * Shared races only, for members whose role updates Results (results judge, admin, owner).
 * Sends the Actions the server already checks (LapCountCorrection, StatusCorrection); offline
 * they wait in the outbox, and a refused one is kept for review, never lost.
 *
 * Hidden: local races, a rider whose wave
 * hasn't started; a final race shows the Amend form instead (AmendResult, owner / admin). Every change asks first. "Clear" is offered only to undo DNF/DSQ/DNS — never
 * on a rider who finished or is still standing, because clearing puts a rider back on course.
 *
 * Undo (0.2 decision): the rider's latest lap correction still in effect can be undone. That
 * sends a NEW `Undo` event (nothing in the log is deleted or rewritten); the server re-derives
 * the rider from the recorded laps, and refuses it as "stale" if a newer correction replaced it.
 */

/** Corrections sent from this device this session (found again even before history loads / offline). */
const sentHere = new Map<string, { actionId: string; laps: number }>();

/** The rider's latest lap correction still in effect, from the race history (shared races). */
async function latestCorrection(raceUuid: string, riderUuid: string): Promise<{ actionId: string; laps: number } | null> {
  try {
    const { team } = await import("@/services/live/liveClient");
    const { events } = await team.history(raceUuid, riderUuid);
    // The newest correction still in effect (an older one stays undoable after the newest is undone).
    // Race order = event time (as the server judges "stale"), not arrival order.
    const at = (e: Record<string, unknown>) => Date.parse(String(e.eventAt ?? "")) || 0;
    const last = events
      .filter((e) => e.type === "LapCountCorrection" && e.applied && !e.undone)
      .sort((a, b) => at(a) - at(b) || Number(a.seq ?? 0) - Number(b.seq ?? 0))
      .at(-1);
    if (!last) return null;
    return { actionId: String(last.actionId), laps: Number((last as { laps?: number; payload?: { laps?: number } }).laps ?? (last as { payload?: { laps?: number } }).payload?.laps ?? 0) };
  } catch {
    return sentHere.get(riderUuid) ?? null; // offline: what this device sent
  }
}
type OutStatus = "DNF" | "DSQ" | "DNS";
const OUT: OutStatus[] = ["DNF", "DSQ", "DNS"]; // project order: DNF → DSQ → DNS

export default function ResultCorrection({ raceUuid, rider }: { raceUuid: string; rider: RiderProps }) {
  const finalized = useRaceStore((s) => !!s.races.find((r) => r.uuid === raceUuid)?.finalized);
  if (!isLiveRace(raceUuid) || !rider.uuid || rider.raceStatus === "upcoming") return null;
  // An OFFICIAL race is not reopened: the owner / an admin amends it (new signed version, reason required).
  if (finalized) return canAmendResults(raceUuid) ? <AmendResult key={`${rider.lapsCounter}:${rider.status}`} raceUuid={raceUuid} rider={rider} /> : null;
  if (!canOnScreen(raceUuid, "results", "update")) return null;
  // Re-mount when the count or status changes on another device, so the form never shows stale values.
  return <CorrectionForm key={`${rider.lapsCounter}:${rider.status}`} raceUuid={raceUuid} rider={rider} />;
}

function CorrectionForm({ raceUuid, rider }: { raceUuid: string; rider: RiderProps }) {
  const { t } = useTranslation();
  const current = rider.lapsCounter ?? 0;
  const [laps, setLaps] = useState<number>(current);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const isOut = (OUT as string[]).includes(rider.status);
  const [lastFix, setLastFix] = useState<{ actionId: string; laps: number } | null>(sentHere.get(rider.uuid!) ?? null);
  useEffect(() => {
    let live = true;
    void latestCorrection(raceUuid, rider.uuid!).then((c) => { if (live) setLastFix(c); });
    return () => { live = false; };
  }, [raceUuid, rider.uuid]);

  const send = async (type: "LapCountCorrection" | "StatusCorrection", payload: Record<string, unknown>, confirmText: string, done: string) => {
    if (busy) return;
    if (!liveAllows(raceUuid, type, payload)) {
      setNote(t("results.correctNotAllowed", "Your role in this race doesn't allow this."));
      return;
    }
    if (!window.confirm(confirmText)) return;
    setBusy(true);
    try {
      const id = await liveDispatch(raceUuid, type, payload);
      if (type === "LapCountCorrection" && id) {
        const fix = { actionId: id, laps: Number(payload.laps) };
        sentHere.set(rider.uuid!, fix);
        setLastFix(fix);
      }
      setNote(done);
    } catch (e) {
      setNote(t("results.correctFailed", "Could not send: {{msg}}", { msg: e instanceof Error ? e.message : String(e) }));
    } finally {
      setBusy(false);
    }
  };

  const name = `#${rider.bibNumber ?? "?"} ${rider.firstName ?? ""} ${rider.lastName ?? ""}`.trim();

  return (
    <div className={styles.correction} data-testid="result-correction" dir="auto">
      <div className={styles.correctionTitle}>{t("results.correctTitle", "Correct result")}</div>
      <div className={styles.correctionRow} role="group" aria-label={t("results.correctLaps", "Laps")}>
        <label htmlFor="correct-laps">{t("results.correctLaps", "Laps")}</label>
        <button type="button" disabled={busy} aria-label={t("results.lapLess", "One lap less")} onClick={() => setLaps((n) => Math.max(0, n - 1))}>−</button>
        <input
          id="correct-laps"
          type="number"
          min={0}
          inputMode="numeric"
          value={laps}
          disabled={busy}
          onChange={(e) => setLaps(Math.max(0, Math.floor(Number(e.target.value) || 0)))}
          data-testid="correct-laps"
        />
        <button type="button" disabled={busy} aria-label={t("results.lapMore", "One lap more")} onClick={() => setLaps((n) => n + 1)}>+</button>
        <button
          type="button"
          disabled={busy || laps === current}
          onClick={() =>
            void send(
              "LapCountCorrection",
              { riderUuid: rider.uuid, laps },
              t("results.confirmLaps", "Set {{name}} to {{laps}} laps (now {{current}})? Lap times after that count are dropped and a later correction won't bring them back; with more laps the rider is ranked by their last recorded crossing.", { name, laps, current }),
              t("results.lapsSent", "Laps set to {{laps}} — sent.", { laps }),
            )
          }
          data-testid="correct-laps-save"
        >
          {t("results.saveLaps", "Save laps")}
        </button>
      </div>
      <div className={styles.correctionRow} role="group" aria-label={t("results.correctStatus", "Status")}>
        <span>{t("results.correctStatus", "Status")}</span>
        {OUT.map((s) => (
          <button
            key={s}
            type="button"
            disabled={busy || rider.status === s}
            aria-pressed={rider.status === s}
            onClick={() => void send("StatusCorrection", { riderUuid: rider.uuid, status: s }, t("results.confirmStatus", "Mark {{name}} as {{status}}?", { name, status: s }), t("results.statusSent", "{{status}} — sent.", { status: s }))}
            data-testid={`correct-status-${s}`}
          >
            {s}
          </button>
        ))}
        {isOut && (
          <button
            type="button"
            disabled={busy}
            onClick={() =>
              void send(
                "StatusCorrection",
                { riderUuid: rider.uuid, status: "running" },
                t("results.confirmClear", "Remove {{status}} from {{name}}? The rider is counted again from their recorded laps.", { name, status: rider.status }),
                t("results.clearSent", "Status cleared — sent."),
              )
            }
            data-testid="correct-status-clear"
          >
            {t("results.clearStatus", "Clear {{status}}", { status: rider.status })}
          </button>
        )}
      </div>
      {lastFix && (
        <div className={styles.correctionRow}>
          <button
            type="button"
            disabled={busy}
            data-testid="correct-laps-undo"
            onClick={async () => {
              if (busy) return;
              if (!window.confirm(t("results.confirmUndo", "Undo the lap correction ({{laps}} laps) for {{name}}? The count goes back to the recorded laps.", { laps: lastFix.laps, name }))) return;
              setBusy(true);
              try {
                // The server checks the role for the TARGET (a correction) and refuses a stale undo;
                // a refusal is kept on this device for review.
                await liveDispatch(raceUuid, "Undo", { targetActionId: lastFix.actionId });
                sentHere.delete(rider.uuid!);
                setLastFix(null);
                setNote(t("results.undoSent", "Correction undone — sent."));
              } catch (e) {
                setNote(t("results.correctFailed", "Could not send: {{msg}}", { msg: e instanceof Error ? e.message : String(e) }));
              } finally {
                setBusy(false);
              }
            }}
          >
            {t("results.undoCorrection", "Undo lap correction ({{laps}} laps)", { laps: lastFix.laps })}
          </button>
        </div>
      )}
      <NameCorrection raceUuid={raceUuid} rider={rider} busy={busy} setBusy={setBusy} setNote={setNote} />
      {note && <p className={styles.correctionNote} role="status">{note}</p>}
    </div>
  );
}

/**
 * 0.3.5 — audited name correction after GO (the normal rider edit is locked once the wave
 * started). Sends `RiderNameCorrected` with a required reason; the server checks results.update,
 * keeps who/when/why in the race log, and withdraws the category's approval if there was one.
 */
function NameCorrection({ raceUuid, rider, busy, setBusy, setNote }: {
  raceUuid: string;
  rider: RiderProps;
  busy: boolean;
  setBusy: (b: boolean) => void;
  setNote: (n: string | null) => void;
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [first, setFirst] = useState(rider.firstName ?? "");
  const [last, setLast] = useState(rider.lastName ?? "");
  const [reason, setReason] = useState("");
  const changes: Record<string, string> = {};
  if (first.trim() !== (rider.firstName ?? "")) changes.firstName = first.trim();
  if (last.trim() !== (rider.lastName ?? "")) changes.lastName = last.trim();
  const valid = Object.keys(changes).length > 0 && (first.trim() || last.trim()) && reason.trim().length >= 3;

  if (!open) {
    return (
      <div className={styles.correctionRow}>
        <button type="button" disabled={busy} onClick={() => setOpen(true)} data-testid="correct-name-open">
          {t("results.correctName", "Correct name")}
        </button>
      </div>
    );
  }
  const save = async () => {
    if (!valid || busy) return;
    const payload = { riderUuid: rider.uuid, changes, reason: reason.trim() };
    if (!liveAllows(raceUuid, "RiderNameCorrected", payload)) {
      setNote(t("results.correctNotAllowed", "Your role in this race doesn't allow this."));
      return;
    }
    const to = `${first.trim()} ${last.trim()}`.trim();
    if (!window.confirm(t("results.confirmName", "Correct the name to \"{{to}}\"? This is recorded with your name, the time and the reason.", { to }))) return;
    setBusy(true);
    try {
      await liveDispatch(raceUuid, "RiderNameCorrected", payload);
      setNote(t("results.nameSent", "Name correction sent."));
      setOpen(false);
      setReason("");
    } catch (e) {
      setNote(t("results.correctFailed", "Could not send: {{msg}}", { msg: e instanceof Error ? e.message : String(e) }));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className={styles.correctionRow} role="group" aria-label={t("results.correctName", "Correct name")} data-testid="correct-name">
      <input value={first} onChange={(e) => setFirst(e.target.value)} placeholder={t("results.firstName", "First name")} aria-label={t("results.firstName", "First name")} dir="auto" maxLength={100} data-testid="correct-name-first" />
      <input value={last} onChange={(e) => setLast(e.target.value)} placeholder={t("results.lastName", "Last name")} aria-label={t("results.lastName", "Last name")} dir="auto" maxLength={100} data-testid="correct-name-last" />
      <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder={t("results.nameReason", "Reason (required)")} aria-label={t("results.nameReason", "Reason (required)")} dir="auto" maxLength={300} data-testid="correct-name-reason" />
      <button type="button" disabled={busy || !valid} onClick={() => void save()} data-testid="correct-name-save">
        {t("results.saveName", "Save name")}
      </button>
      <button type="button" disabled={busy} onClick={() => setOpen(false)}>{t("common.cancel", "Cancel")}</button>
    </div>
  );
}
