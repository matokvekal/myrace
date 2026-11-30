import React, { useState } from "react";
import { useTranslation } from "react-i18next";
import { RiderProps } from "@/types/types";
import styles from "./results.module.css";

/**
 * Correct an OFFICIAL result after an appeal (feature 3). Only for the owner or an admin (the server decides again).
 *
 * The correction does not reopen anything: it becomes a new signed official version (n+1) with the reason, who and
 * when, the previous versions stay in the history, and ONLY the category whose result changed loses its approval
 * (it must be approved again; the other categories stay approved). Lap count and status only: a finisher is not
 * removed under a UCI rule after the race is official.
 */
type OutStatus = "DNF" | "DSQ" | "DNS";
const OUT: OutStatus[] = ["DNF", "DSQ", "DNS"];

export default function AmendResult({ raceUuid, rider }: { raceUuid: string; rider: RiderProps }) {
  const { t } = useTranslation();
  const current = rider.lapsCounter ?? 0;
  const [laps, setLaps] = useState<number>(current);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const isOut = (OUT as string[]).includes(rider.status);
  const name = `#${rider.bibNumber ?? "?"} ${rider.firstName ?? ""} ${rider.lastName ?? ""}`.trim();
  const reasonOk = reason.trim().length >= 3;

  const send = async (type: "LapCountCorrection" | "StatusCorrection", payload: Record<string, unknown>, confirmText: string) => {
    if (busy || !reasonOk) return;
    if (!window.confirm(confirmText)) return;
    setBusy(true);
    try {
      const { amendShared } = await import("@/services/live/liveClient");
      const version = await amendShared(raceUuid, reason.trim(), [{ type, payload }]);
      setNote(t("results.amended", "Result amended (official version {{version}}). This category's approval was withdrawn: approve it again.", { version }));
      setReason("");
    } catch (e) {
      setNote(t("results.amendFailed", "Could not amend: {{msg}}", { msg: e instanceof Error ? e.message : String(e) }));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className={styles.correction} data-testid="amend-result" dir="auto">
      <div className={styles.correctionTitle}>{t("results.amendTitle", "Amend the official result")}</div>
      <div className={styles.correctionRow}>
        <input
          style={{ width: "100%", textAlign: "start" }}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          placeholder={t("results.amendReason", "Reason for the amendment, e.g. appeal (required)")}
          aria-label={t("results.amendReason", "Reason for the amendment, e.g. appeal (required)")}
          maxLength={500}
          data-testid="amend-reason"
        />
      </div>
      <div className={styles.correctionRow} role="group" aria-label={t("results.correctLaps", "Laps")}>
        <label htmlFor="amend-laps">{t("results.correctLaps", "Laps")}</label>
        <button type="button" disabled={busy} aria-label={t("results.lapLess", "One lap less")} onClick={() => setLaps((n) => Math.max(0, n - 1))}>−</button>
        <input id="amend-laps" type="number" min={0} inputMode="numeric" value={laps} disabled={busy} onChange={(e) => setLaps(Math.max(0, Math.floor(Number(e.target.value) || 0)))} data-testid="amend-laps" />
        <button type="button" disabled={busy} aria-label={t("results.lapMore", "One lap more")} onClick={() => setLaps((n) => n + 1)}>+</button>
        <button
          type="button"
          disabled={busy || !reasonOk || laps === current}
          onClick={() =>
            void send(
              "LapCountCorrection",
              { riderUuid: rider.uuid, laps },
              t("results.amendConfirmLaps", "Amend the official result: set {{name}} to {{laps}} laps (now {{current}})? A new official version is issued and this category must be approved again.", { name, laps, current }),
            )
          }
          data-testid="amend-laps-save"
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
            disabled={busy || !reasonOk || rider.status === s}
            aria-pressed={rider.status === s}
            onClick={() => void send("StatusCorrection", { riderUuid: rider.uuid, status: s }, t("results.amendConfirmStatus", "Amend the official result: mark {{name}} as {{status}}? A new official version is issued and this category must be approved again.", { name, status: s }))}
            data-testid={`amend-status-${s}`}
          >
            {s}
          </button>
        ))}
        {isOut && (
          <button
            type="button"
            disabled={busy || !reasonOk}
            onClick={() => void send("StatusCorrection", { riderUuid: rider.uuid, status: "running" }, t("results.amendConfirmClear", "Amend the official result: remove {{status}} from {{name}}? The rider is counted again from their recorded laps.", { name, status: rider.status }))}
            data-testid="amend-status-clear"
          >
            {t("results.clearStatus", "Clear {{status}}", { status: rider.status })}
          </button>
        )}
      </div>
      {note && <p className={styles.correctionNote} role="status" data-testid="amend-note">{note}</p>}
    </div>
  );
}
