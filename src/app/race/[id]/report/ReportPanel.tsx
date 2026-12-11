/**
 * REPORT: officials write observations and correct their own; the creator or an admin chooses which go into the final
 * report, adds comments and a summary, previews it and shares or prints it.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Eye, Printer, Share2 } from "lucide-react";
import useRaceStore from "@/stores/racesStore";
import useCategoryStore from "@/stores/categoryStore";
import useRiderStore from "@/stores/ridersStore";
import { printDoc, shareDoc } from "@/utils/shareTable";
import { addReport, correctReport, loadReport, saveFinal, setIncluded, type ReportState, type ReportText } from "@/services/live/raceReports";
import { finalReportDoc, raceFigures } from "./raceReport";
import styles from "./raceReport.module.css";

const msg = (e: unknown) => (e instanceof Error ? e.message : String(e));
const when = (iso: string) => new Date(iso).toLocaleString([], { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false });

export default function ReportPanel({ raceUuid }: { raceUuid: string }) {
  const { t } = useTranslation();
  const race = useRaceStore((s) => s.races.find((r) => r.uuid === raceUuid));
  const allCategories = useCategoryStore((s) => s.categories);
  const allRiders = useRiderStore((s) => s.riders);
  const [state, setState] = useState<ReportState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [entry, setEntry] = useState({ rider: "", location: "", body: "" });
  const [final, setFinal] = useState({ comments: "", summary: "" });
  const [preview, setPreview] = useState(false);
  const [editing, setEditing] = useState<(ReportText & { id: string }) | null>(null);
  // Typed and not saved yet: a reload must not overwrite it.
  const dirty = useRef(false);

  const load = useCallback(async () => {
    try {
      const next = await loadReport(raceUuid);
      setState(next);
      if (!dirty.current) setFinal({ comments: next.final.comments, summary: next.final.summary });
      setError(null);
    } catch (e) {
      setError(msg(e));
    }
  }, [raceUuid]);

  useEffect(() => {
    void load();
    const again = () => void load();
    window.addEventListener("online", again);
    return () => window.removeEventListener("online", again);
  }, [load]);

  const run = async (work: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await work();
      await load();
    } catch (e) {
      setError(msg(e));
    } finally {
      setBusy(false);
    }
  };

  // The tick shows at once; the reload that follows puts back what was really saved.
  const include = (id: string, included: boolean) => {
    setState((s) => s && { ...s, entries: s.entries.map((e) => (e.id === id ? { ...e, included } : e)) });
    void run(async () => {
      try {
        await setIncluded(raceUuid, id, included);
      } catch (e) {
        await load();
        throw e;
      }
    });
  };

  const figures = useMemo(
    () => raceFigures(allCategories.filter((c) => c.raceUuid === raceUuid), allRiders.filter((r) => r.raceUuid === raceUuid)),
    [allCategories, allRiders, raceUuid],
  );
  const doc = () => finalReportDoc(
    { name: race?.name ?? "", location: race?.location, date: race?.date },
    figures,
    (state?.entries ?? []).filter((e) => e.included),
    final,
    (key, fallback) => t(key, fallback),
  );
  const type = (patch: Partial<typeof final>) => {
    dirty.current = true;
    setFinal({ ...final, ...patch });
  };

  if (!state) {
    return (
      <div className={styles.wrap}>
        <div className={styles.card}>
          <p className={error ? styles.error : styles.muted} dir="auto">{error ?? t("raceReport.loading", "Loading…")}</p>
          {error && <button className={styles.secondary} onClick={() => void load()}>{t("live.teamRetry", "Try again")}</button>}
        </div>
      </div>
    );
  }

  return (
    <div className={styles.wrap}>
      {state.offline && <p className={styles.muted} data-testid="report-offline">{t("raceReport.offline", "No connection: new entries are kept on this phone and sent later.")}</p>}
      {error && <p className={styles.error} role="alert" dir="auto">{error}</p>}

      {state.canAdd ? (
        <form
          className={styles.card}
          data-testid="report-form"
          onSubmit={(e) => {
            e.preventDefault();
            if (!entry.body.trim() || busy) return;
            void run(async () => {
              await addReport(raceUuid, entry);
              setEntry({ rider: "", location: "", body: "" });
            });
          }}
        >
          <h2 className={styles.title}>{t("raceReport.add", "New report")}</h2>
          <div className={styles.pair}>
            <input className={styles.input} dir="auto" maxLength={120} placeholder={t("raceReport.riderOptional", "Rider or bib (optional)")} aria-label={t("raceReport.rider", "Rider")} value={entry.rider} onChange={(e) => setEntry({ ...entry, rider: e.target.value })} data-testid="report-rider" />
            <input className={styles.input} dir="auto" maxLength={120} placeholder={t("raceReport.placeOptional", "Location (optional)")} aria-label={t("raceReport.place", "Location")} value={entry.location} onChange={(e) => setEntry({ ...entry, location: e.target.value })} data-testid="report-place" />
          </div>
          <textarea className={styles.input} dir="auto" rows={4} maxLength={2000} placeholder={t("raceReport.what", "What happened?")} aria-label={t("raceReport.observation", "Observation")} value={entry.body} onChange={(e) => setEntry({ ...entry, body: e.target.value })} data-testid="report-body" />
          <button type="submit" className={styles.primary} disabled={busy || !entry.body.trim()} data-testid="report-save">{t("raceReport.save", "Save report")}</button>
        </form>
      ) : (
        <p className={styles.muted} data-testid="report-readonly">{t("raceReport.readOnly", "Your role in this race can't add reports.")}</p>
      )}

      {state.entries.length > 0 && (
        <div className={styles.card}>
          <h2 className={styles.title}>{state.canManage ? t("raceReport.officials", "Officials' reports") : t("raceReport.mine", "My reports")}</h2>
          <ul className={styles.list}>
            {state.entries.map((e) => (
              <li key={e.id} className={styles.entry} data-testid="report-entry">
                <div className={styles.meta} dir="auto">{[when(e.recordedAt), e.authorName, e.rider, e.location].filter(Boolean).join(" · ")}</div>
                {editing?.id === e.id ? (
                  <div className={styles.edit}>
                    <div className={styles.pair}>
                      <input className={styles.input} dir="auto" maxLength={120} aria-label={t("raceReport.rider", "Rider")} placeholder={t("raceReport.riderOptional", "Rider or bib (optional)")} value={editing.rider} onChange={(ev) => setEditing({ ...editing, rider: ev.target.value })} data-testid="report-edit-rider" />
                      <input className={styles.input} dir="auto" maxLength={120} aria-label={t("raceReport.place", "Location")} placeholder={t("raceReport.placeOptional", "Location (optional)")} value={editing.location} onChange={(ev) => setEditing({ ...editing, location: ev.target.value })} data-testid="report-edit-place" />
                    </div>
                    <textarea className={styles.input} dir="auto" rows={3} maxLength={2000} aria-label={t("raceReport.observation", "Observation")} value={editing.body} onChange={(ev) => setEditing({ ...editing, body: ev.target.value })} data-testid="report-edit-body" />
                    <div className={styles.buttons}>
                      <button type="button" className={styles.primary} disabled={busy || !editing.body.trim()} onClick={() => void run(async () => { await correctReport(raceUuid, e.id, editing); setEditing(null); })} data-testid="report-edit-save">{t("raceReport.saveFinal", "Save")}</button>
                      <button type="button" className={styles.secondary} onClick={() => setEditing(null)}>{t("raceReport.cancel", "Cancel")}</button>
                    </div>
                  </div>
                ) : (
                  <div className={styles.body} dir="auto">{e.body}</div>
                )}
                {e.history.length > 0 && (
                  <details className={styles.history} data-testid="report-history">
                    <summary>{t("raceReport.corrected", "Corrected · earlier versions")} ({e.history.length})</summary>
                    {e.history.map((v) => (
                      <div key={v.replacedAt} className={styles.version}>
                        <div className={styles.meta} dir="auto">{[when(v.replacedAt), v.rider, v.location].filter(Boolean).join(" · ")}</div>
                        <div className={styles.body} dir="auto">{v.body}</div>
                      </div>
                    ))}
                  </details>
                )}
                {e.waiting && <div className={e.error ? styles.error : styles.muted} dir="auto">{e.error ?? t("raceReport.waiting", "Waiting to be sent")}</div>}
                {state.canAdd && e.mine && editing?.id !== e.id && (
                  <button type="button" className={styles.link} onClick={() => setEditing({ id: e.id, rider: e.rider, location: e.location, body: e.body })} data-testid="report-edit">
                    {t("raceReport.correct", "Correct")}
                  </button>
                )}
                {state.canManage && !e.waiting && (
                  <label className={styles.include}>
                    <input type="checkbox" checked={e.included} disabled={busy} onChange={(ev) => include(e.id, ev.target.checked)} data-testid="report-include" />
                    {t("raceReport.include", "Include in the final report")}
                  </label>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}

      {state.canManage && (
        <div className={styles.card} data-testid="report-final">
          <h2 className={styles.title}>{t("raceReport.final", "Final report")}</h2>
          <dl className={styles.figures}>
            {([
              ["registered", t("raceReport.registered", "Registered")], ["starters", t("raceReport.starters", "Starters")],
              ["finishers", t("raceReport.finishers", "Finishers")], ["dns", "DNS"], ["dnf", "DNF"], ["dsq", "DSQ"],
            ] as const).map(([key, label]) => (
              <div key={key}>
                <dt>{label}</dt>
                <dd data-testid={`report-${key}`}>{figures.total[key]}</dd>
              </div>
            ))}
          </dl>
          <label className={styles.field}>
            {t("raceReport.comments", "General comments and observations")}
            <textarea className={styles.input} dir="auto" rows={3} maxLength={5000} value={final.comments} onChange={(e) => type({ comments: e.target.value })} data-testid="report-comments" />
          </label>
          <label className={styles.field}>
            {t("raceReport.summary", "Final summary")}
            <textarea className={styles.input} dir="auto" rows={3} maxLength={5000} value={final.summary} onChange={(e) => type({ summary: e.target.value })} data-testid="report-summary" />
          </label>
          <div className={styles.buttons}>
            <button type="button" className={styles.primary} disabled={busy} onClick={() => void run(async () => { await saveFinal(raceUuid, final); dirty.current = false; })} data-testid="report-final-save">{t("raceReport.saveFinal", "Save")}</button>
            <button type="button" className={styles.secondary} aria-expanded={preview} onClick={() => setPreview((p) => !p)} data-testid="report-preview"><Eye size={16} aria-hidden="true" /> {t("raceReport.preview", "Preview")}</button>
            <button type="button" className={styles.secondary} onClick={() => void shareDoc(doc())} data-testid="report-share"><Share2 size={16} aria-hidden="true" /> {t("teamUi.share", "Share")}</button>
            <button type="button" className={styles.secondary} onClick={() => printDoc(doc())} data-testid="report-print"><Printer size={16} aria-hidden="true" /> {t("raceReport.print", "Print / PDF")}</button>
          </div>
          {preview && (
            <div className={styles.preview} data-testid="report-document">
              {doc().sections.map((s, i) => (
                <section key={i}>
                  {s.title && <h3 dir="auto">{s.title}</h3>}
                  <div className={styles.scroll}>
                    <table>
                      <thead><tr>{s.columns.map((c, k) => <th key={k}>{c}</th>)}</tr></thead>
                      <tbody>{s.rows.map((r, j) => <tr key={j}>{r.map((c, k) => <td key={k} dir="auto">{c}</td>)}</tr>)}</tbody>
                    </table>
                  </div>
                </section>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
