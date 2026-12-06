/** Rider profiles: details, photo, achievements, publication consent, Save and Publish. */
import React, { useState } from "react";
import { useTranslation } from "react-i18next";
import { consentValid, isMinor, LIMITS } from "../../shared/broadcast/studio";
import { mediaSrc } from "../share/studio/adSource";
import { studio, type Org, type Rider, type RiderFields } from "./api";
import { prepareImage } from "./images";
import { Check, Field, Loading, StatusTag, useAction, useLoad } from "./ui";
import styles from "./studio.module.css";

const EMPTY: RiderFields = { firstName: "", lastName: "", birthYear: null, gender: null, team: null, biography: null, achievements: [] };
const fieldsOf = (r: Rider): RiderFields => ({
  firstName: r.firstName, lastName: r.lastName, birthYear: r.birthYear, gender: r.gender, team: r.team, biography: r.biography, achievements: r.achievements,
});

export function Riders({ org }: { org: Org }) {
  const { t } = useTranslation();
  const list = useLoad(() => studio.riders(org.accountId), org.accountId);
  const races = useLoad(() => studio.races(org.accountId), org.accountId);
  const [open, setOpen] = useState<string | "new" | null>(null);
  const [search, setSearch] = useState("");
  if (!list.data) return <Loading error={list.error} />;
  const all = list.data.riders;
  const id = open ?? all[0]?.id ?? "new";
  const rider = all.find((r) => r.id === id) ?? null;
  const shown = all.filter((r) => `${r.firstName} ${r.lastName} ${r.team ?? ""}`.toLowerCase().includes(search.trim().toLowerCase()));
  return (
    <div className={styles.cols}>
      <aside>
        <div className={styles.card}>
          <h2>{t("studio.nav.riders", "Rider Profiles")}</h2>
          <input type="search" aria-label={t("studio.riders.search", "Search name or team")} placeholder={t("studio.riders.search", "Search name or team")} value={search} onChange={(e) => setSearch(e.target.value)} />
          <div style={{ marginTop: 8 }}>
            {shown.map((r) => (
              <button key={r.id} type="button" className={styles.item} aria-pressed={r.id === id} onClick={() => setOpen(r.id)}>
                {r.photoUrl ? <img className={styles.avatar} src={mediaSrc(r.photoUrl)} alt="" /> : <span className={styles.avatar}>{r.firstName.slice(0, 1)}{r.lastName.slice(0, 1)}</span>}
                <span className={styles.grow}>
                  <b><bdi>{r.firstName} {r.lastName}</bdi></b>
                  <span className={styles.muted} dir="auto">{r.team}</span>{" "}
                  {r.consentValid ? <StatusTag status={r.status} /> : <span className={styles.tag} data-tone="bad">{t("studio.riders.noConsentTag", "No consent")}</span>}
                </span>
              </button>
            ))}
          </div>
          <button type="button" style={{ width: "100%" }} onClick={() => setOpen("new")} data-testid="studio-new-rider">{t("studio.riders.new", "+ New rider")}</button>
        </div>
      </aside>
      <RiderEditor key={rider?.id ?? "new"} org={org} rider={rider} raceNames={new Map(races.data?.races.map((r) => [r.uuid, r.name]))} onSaved={(newId) => { if (newId) setOpen(newId); list.reload(); }} onDeleted={() => { setOpen(null); list.reload(); }} />
    </div>
  );
}

function RiderEditor({ org, rider, raceNames, onSaved, onDeleted }: { org: Org; rider: Rider | null; raceNames: Map<string, string>; onSaved: (newId?: string) => void; onDeleted: () => void }) {
  const { t } = useTranslation();
  const { busy, run } = useAction();
  const [form, setForm] = useState<RiderFields>(rider ? fieldsOf(rider) : EMPTY);
  const [achievement, setAchievement] = useState({ title: "", year: "" });
  const [consent, setConsent] = useState({ by: "", guardian: false });
  const set = (patch: Partial<RiderFields>) => setForm((f) => ({ ...f, ...patch }));
  const dirty = !rider || JSON.stringify(form) !== JSON.stringify(fieldsOf(rider));
  const minor = isMinor(form.birthYear);
  const year = new Date().getFullYear();
  // As the server would judge it with the birth year on screen.
  const ok = !!rider?.consent && consentValid({ consentAt: rider.consent.at, consentGuardian: rider.consent.guardian, birthYear: form.birthYear });

  const clean = (): RiderFields => ({
    ...form,
    firstName: form.firstName.trim(),
    lastName: form.lastName.trim(),
    team: form.team?.trim() || null,
    biography: form.biography?.trim() || null,
  });
  const persist = async () => {
    if (rider) {
      await studio.saveRider(org.accountId, rider.id, clean());
      return undefined;
    }
    return (await studio.createRider(org.accountId, clean())).id;
  };
  const save = () => {
    let created: string | undefined;
    void run(async () => (created = await persist()), t("studio.saved", "Saved")).then((done) => done && onSaved(created));
  };
  const act = (action: () => Promise<unknown>, message?: string) => void run(action, message).then((done) => done && onSaved());

  return (
    <div>
      <div className={styles.card}>
        <div className={styles.between}>
          <h1><bdi>{rider ? `${form.firstName} ${form.lastName}` : t("studio.riders.new", "+ New rider")}</bdi></h1>
          <div className={styles.row}>
            {minor && <span className={styles.tag} data-tone="warn">{t("studio.riders.minor", "Minor or unknown age – guardian consent required · age is never shown")}</span>}
            {rider && <StatusTag status={rider.status} />}
          </div>
        </div>
        <div className={styles.row} style={{ alignItems: "flex-start", marginTop: 12 }}>
          <div style={{ width: 150, textAlign: "center" }}>
            {rider?.photoUrl ? <img className={styles.portrait} src={mediaSrc(rider.photoUrl)} alt={t("studio.riders.photoAlt", "Photo of the rider")} /> : <div className={styles.portrait}>{t("studio.riders.noPhoto", "No photo")}</div>}
            {rider ? (
              <label className={styles.field}>
                {t("studio.riders.photo", "Photo")}
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  disabled={busy}
                  style={{ width: 150 }}
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    e.target.value = "";
                    if (file) act(async () => studio.riderPhoto(org.accountId, rider.id, await prepareImage(file, 600, 760, LIMITS.photo)));
                  }}
                />
              </label>
            ) : (
              <p className={styles.muted}>{t("studio.riders.saveFirst", "Save first, then add a photo.")}</p>
            )}
          </div>
          <div className={`${styles.grid} ${styles.grow}`}>
            <Field label={t("studio.riders.first", "First name")}><input dir="auto" maxLength={60} value={form.firstName} onChange={(e) => set({ firstName: e.target.value })} data-testid="rider-first" /></Field>
            <Field label={t("studio.riders.last", "Last name")}><input dir="auto" maxLength={60} value={form.lastName} onChange={(e) => set({ lastName: e.target.value })} data-testid="rider-last" /></Field>
            <Field label={`${t("studio.riders.birthYear", "Birth year")}${form.birthYear && form.birthYear <= year ? ` (${year - form.birthYear})` : ""}`}>
              <input type="number" min={1900} max={year} value={form.birthYear ?? ""} onChange={(e) => set({ birthYear: e.target.value ? Number(e.target.value) : null })} data-testid="rider-year" />
            </Field>
            <Field label={t("studio.riders.gender", "Gender")}>
              <select value={form.gender ?? ""} onChange={(e) => set({ gender: (e.target.value || null) as RiderFields["gender"] })}>
                <option value="">{t("studio.riders.notStated", "Not stated")}</option>
                <option value="female">{t("studio.riders.female", "Female")}</option>
                <option value="male">{t("studio.riders.male", "Male")}</option>
              </select>
            </Field>
            <Field label={t("studio.riders.team", "Team / club")}><input dir="auto" maxLength={80} value={form.team ?? ""} onChange={(e) => set({ team: e.target.value })} /></Field>
          </div>
        </div>
        <Field label={t("studio.riders.bio", "Biography")}>
          <textarea rows={3} dir="auto" maxLength={300} value={form.biography ?? ""} onChange={(e) => set({ biography: e.target.value })} />
        </Field>
      </div>

      <div className={styles.card}>
        <h2>{t("studio.riders.achievements", "Achievements")} <span className={styles.muted}>({t("studio.riders.first3", "TV shows the first three")})</span></h2>
        {form.achievements.map((a, i) => (
          <div key={`${a.title}${i}`} className={styles.line}>
            <span className={styles.grow}><bdi>{a.title}</bdi></span>
            <span className={styles.muted}>{a.year}</span>
            <button type="button" data-variant="quiet" onClick={() => set({ achievements: form.achievements.filter((_, n) => n !== i) })}>{t("studio.remove", "Remove")}</button>
          </div>
        ))}
        <div className={styles.line}>
          <input className={styles.grow} style={{ width: "auto" }} dir="auto" maxLength={80} aria-label={t("studio.riders.achTitle", "Achievement title")} placeholder={t("studio.riders.achTitle", "Achievement title")} value={achievement.title} onChange={(e) => setAchievement({ ...achievement, title: e.target.value })} />
          <input type="number" style={{ width: 110 }} aria-label={t("studio.riders.achYear", "Year")} placeholder={t("studio.riders.achYear", "Year")} value={achievement.year} onChange={(e) => setAchievement({ ...achievement, year: e.target.value })} />
          <button
            type="button"
            disabled={!achievement.title.trim() || form.achievements.length >= 10 || (!!achievement.year && !/^\d{4}$/.test(achievement.year))}
            onClick={() => {
              set({ achievements: [...form.achievements, { title: achievement.title.trim(), ...(achievement.year ? { year: achievement.year } : {}) }] });
              setAchievement({ title: "", year: "" });
            }}
          >
            {t("studio.riders.add", "+ Add")}
          </button>
        </div>
      </div>

      {rider && (
        <div className={styles.card}>
          <h2>{t("studio.riders.consent", "Publication consent")}</h2>
          {rider.consent ? (
            <>
              <div className={styles.line}>
                <span className={styles.grow}>
                  {t("studio.riders.givenBy", "Given by")} <bdi>{rider.consent.by}</bdi>
                  {rider.consent.guardian && ` (${t("studio.riders.guardian", "parent or guardian")})`} · {new Date(rider.consent.at).toLocaleDateString()}
                </span>
                <span className={styles.tag} data-tone={ok ? "ok" : "bad"}>{ok ? t("studio.riders.valid", "Valid") : t("studio.riders.needGuardian", "Guardian needed")}</span>
                <button type="button" disabled={busy} onClick={() => window.confirm(t("studio.riders.withdrawConfirm", "Withdraw consent? The rider and the photo leave all screens.")) && act(() => studio.withdraw(org.accountId, rider.id))}>
                  {t("studio.riders.withdraw", "Withdraw")}
                </button>
              </div>
              <p className={styles.muted}>{t("studio.riders.withdrawNote", "Withdrawing removes the rider and the photo from all screens.")}</p>
            </>
          ) : null}
          {!ok && (
            <>
              <div className={styles.grid}>
                <Field label={t("studio.riders.consentBy", "Consent given by")}><input dir="auto" maxLength={80} value={consent.by} onChange={(e) => setConsent({ ...consent, by: e.target.value })} data-testid="consent-by" /></Field>
                <Check label={t("studio.riders.isGuardian", "This person is a parent or guardian")} checked={consent.guardian} onChange={(guardian) => setConsent({ ...consent, guardian })} />
              </div>
              <button type="button" disabled={busy || dirty || consent.by.trim().length < 2} onClick={() => act(() => studio.consent(org.accountId, rider.id, consent.by.trim(), consent.guardian))} data-testid="consent-record">
                {t("studio.riders.record", "Record consent")}
              </button>
              {dirty && <p className={styles.muted}>{t("studio.riders.saveBeforeConsent", "Save the profile before recording consent.")}</p>}
            </>
          )}
        </div>
      )}

      {rider && (
        <div className={styles.card}>
          <h2>{t("studio.riders.races", "Assigned races")}</h2>
          {rider.races.map((r) => <div key={r} className={styles.line} dir="auto">{raceNames.get(r) ?? r}</div>)}
          {!rider.races.length && <p className={styles.muted}>{t("studio.riders.noRaces", "Not assigned. Assign riders in the Race Planner.")}</p>}
        </div>
      )}

      <div className={styles.saveBar}>
        {rider ? (
          <button type="button" data-variant="delete" disabled={busy} onClick={() => window.confirm(t("studio.riders.deleteConfirm", "Delete this profile and its photo?")) && void run(() => studio.deleteRider(org.accountId, rider.id)).then((done) => done && onDeleted())}>
            {t("studio.delete", "Delete")}
          </button>
        ) : <span />}
        <span className={styles.muted}>{ok ? t("studio.riders.publishNote", "Publish makes this profile available to TV screens.") : t("studio.riders.needConsent", "Publishing needs valid consent.")}</span>
        <div className={styles.row}>
          <button type="button" disabled={busy || !dirty || !form.firstName.trim() || !form.lastName.trim()} onClick={save} data-testid="studio-save">{t("studio.save", "Save")}</button>
          {rider && rider.status !== "draft" && <button type="button" disabled={busy} onClick={() => act(() => studio.publishRider(org.accountId, rider.id, false))}>{t("studio.unpublish", "Unpublish")}</button>}
          <button
            type="button"
            data-variant="primary"
            disabled={busy || !rider || !ok}
            onClick={() => rider && act(async () => { if (dirty) await persist(); await studio.publishRider(org.accountId, rider.id, true); }, t("studio.published", "Published"))}
            data-testid="studio-publish"
          >
            {t("studio.publish", "Publish")}
          </button>
        </div>
      </div>
    </div>
  );
}
