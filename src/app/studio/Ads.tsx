/** Advertisements: file or text, where on TV, which races, duration, Save and Publish. */
import React, { useState } from "react";
import { useTranslation } from "react-i18next";
import { AD_KINDS, LIMITS, placementAccepts, STUDIO_PLACEMENT_IDS, type AdKind, type StudioPlacement } from "../../shared/broadcast/studio";
import { mediaSrc } from "../share/studio/adSource";
import { studio, type Ad, type AdFields, type Org, type RaceItem } from "./api";
import { prepareImage } from "./images";
import { AdThumb, placementLabel } from "./Planner";
import { Check, Field, Loading, StatusTag, useAction, useLoad } from "./ui";
import styles from "./studio.module.css";

const EMPTY: AdFields = { name: "", kind: "image", body: null, placements: [], durationSec: 10, minIntervalMin: null, startsOn: null, endsOn: null };
const fieldsOf = (a: Ad): AdFields => ({
  name: a.name, kind: a.kind, body: a.body, placements: a.placements, durationSec: a.durationSec, minIntervalMin: a.minIntervalMin, startsOn: a.startsOn, endsOn: a.endsOn,
});
const HINTS: Record<StudioPlacement, string> = {
  TV_HEADER: "image · 300×140",
  TV_SIDE: "image or text · 600×300",
  TV_PARTNER_STRIP: "image or text · 480×160 · Modern only",
  TV_TICKER: "text · short line",
  TV_RESULTS_SPONSOR: "image or text · 640×200",
  TV_FULLSCREEN: "image, video or text · 1920×1080",
};
const mb = (bytes: number) => (bytes / (1024 * 1024)).toFixed(1);

export function Ads({ org }: { org: Org }) {
  const { t } = useTranslation();
  const list = useLoad(() => studio.ads(org.accountId), org.accountId);
  const races = useLoad(() => studio.races(org.accountId), org.accountId);
  const [open, setOpen] = useState<string | "new" | null>(null);
  if (!list.data || !races.data) return <Loading error={list.error ?? races.error} />;
  const { ads, usedBytes, quotaBytes } = list.data;
  const id = open ?? ads[0]?.id ?? "new";
  const ad = ads.find((a) => a.id === id) ?? null;
  return (
    <div className={styles.cols}>
      <aside>
        <div className={styles.card}>
          <h2>{t("studio.nav.ads", "Advertisements")}</h2>
          <div className={styles.muted}>{t("studio.ads.storage", "Storage {{used}} of {{quota}} MB", { used: mb(usedBytes), quota: Math.round(quotaBytes / (1024 * 1024)) })}</div>
          <div className={styles.meter}><i style={{ width: `${Math.min(100, (usedBytes / quotaBytes) * 100)}%` }} /></div>
          {ads.map((a) => (
            <button key={a.id} type="button" className={styles.item} aria-pressed={a.id === id} onClick={() => setOpen(a.id)}>
              <AdThumb ad={a} />
              <span className={styles.grow}>
                <b dir="auto">{a.name}</b>
                <span className={styles.muted}>{a.placements.map((p) => placementLabel(t, p)).join(", ")}</span> <StatusTag status={a.status} />
              </span>
            </button>
          ))}
          {org.canAdvertise && <button type="button" style={{ width: "100%" }} onClick={() => setOpen("new")} data-testid="studio-new-ad">{t("studio.ads.new", "+ New advertisement")}</button>}
        </div>
      </aside>
      {ad || org.canAdvertise ? (
        <AdEditor key={ad?.id ?? "new"} org={org} ad={ad} races={races.data.races} onSaved={(newId) => { if (newId) setOpen(newId); list.reload(); }} onDeleted={() => { setOpen(null); list.reload(); }} />
      ) : (
        <div className={styles.card}><p>{t("studio.ads.noPerm", "You don't have advertising permission.")}</p></div>
      )}
    </div>
  );
}

function AdEditor({ org, ad, races, onSaved, onDeleted }: { org: Org; ad: Ad | null; races: RaceItem[]; onSaved: (newId?: string) => void; onDeleted: () => void }) {
  const { t } = useTranslation();
  const { busy, run } = useAction();
  const [form, setForm] = useState<AdFields>(ad ? fieldsOf(ad) : EMPTY);
  const [inRaces, setInRaces] = useState<string[]>(ad?.races ?? []);
  const set = (patch: Partial<AdFields>) => setForm((f) => ({ ...f, ...patch }));
  const racesChanged = JSON.stringify([...inRaces].sort()) !== JSON.stringify([...(ad?.races ?? [])].sort());
  const dirty = !ad || racesChanged || JSON.stringify(form) !== JSON.stringify(fieldsOf(ad));
  const locked = !org.canAdvertise || busy;
  const setKind = (kind: AdKind) => set({ kind, placements: form.placements.filter((p) => placementAccepts(p, kind)) });

  const persist = async () => {
    const body: AdFields = { ...form, name: form.name.trim(), body: form.kind === "text" ? form.body?.trim() || null : null, durationSec: Math.min(20, Math.max(5, form.durationSec || 10)) };
    const id = ad ? ad.id : (await studio.createAd(org.accountId, body)).id;
    if (ad) await studio.saveAd(org.accountId, ad.id, body);
    if (racesChanged) await studio.adRaces(org.accountId, id, inRaces);
    return ad ? undefined : id;
  };
  const save = () => {
    let created: string | undefined;
    void run(async () => (created = await persist()), t("studio.saved", "Saved")).then((done) => done && onSaved(created));
  };
  const act = (action: () => Promise<unknown>, message?: string) => void run(action, message).then((done) => done && onSaved());

  const upload = (file: File) =>
    act(async () => {
      if (!ad) return;
      if (ad.kind === "video") {
        if (file.size > LIMITS.video) throw new Error(t("studio.ads.videoTooBig", "The video is larger than 10 MB"));
        await studio.adFile(org.accountId, ad.id, file);
      } else await studio.adFile(org.accountId, ad.id, await prepareImage(file, 1920, 1080, LIMITS.image));
    });

  return (
    <div>
      <div className={styles.card}>
        <div className={styles.between}>
          <h1 dir="auto">{ad ? form.name : t("studio.ads.new", "+ New advertisement")}</h1>
          {ad && <StatusTag status={ad.status} />}
        </div>
        <div className={styles.grid} style={{ marginTop: 12 }}>
          <Field label={t("studio.ads.name", "Name")}><input dir="auto" maxLength={80} value={form.name} disabled={locked} onChange={(e) => set({ name: e.target.value })} data-testid="ad-name" /></Field>
          <Field label={t("studio.ads.type", "Type")}>
            <select value={form.kind} disabled={locked} onChange={(e) => setKind(e.target.value as AdKind)} data-testid="ad-kind">
              {AD_KINDS.map((k) => <option key={k} value={k}>{t(`studio.ads.kind.${k}`, k === "image" ? "Image" : k === "video" ? "Video" : "Text")}</option>)}
            </select>
          </Field>
        </div>
        {form.kind === "text" ? (
          <Field label={t("studio.ads.text", "Text")}><textarea rows={2} dir="auto" maxLength={200} value={form.body ?? ""} disabled={locked} onChange={(e) => set({ body: e.target.value })} data-testid="ad-text" /></Field>
        ) : ad && ad.kind === form.kind ? (
          <div className={styles.drop}>
            {ad.fileUrl && (form.kind === "video" ? <video className={styles.preview} src={mediaSrc(ad.fileUrl)} muted controls /> : <img className={styles.preview} src={mediaSrc(ad.fileUrl)} alt="" />)}
            <Field label={ad.fileUrl ? t("studio.ads.replace", "Replace file") : t("studio.ads.choose", "Choose file")}>
              <input
                type="file"
                disabled={locked}
                accept={form.kind === "video" ? "video/mp4" : "image/jpeg,image/png,image/webp"}
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = "";
                  if (file) upload(file);
                }}
              />
            </Field>
            <p className={styles.muted}>{form.kind === "video" ? t("studio.ads.videoRule", "MP4, plays muted, up to 10 MB") : t("studio.ads.imageRule", "PNG, JPEG or WebP, up to 1.5 MB")}</p>
          </div>
        ) : (
          <p className={styles.muted}>{t("studio.ads.saveFirst", "Save first, then add the file.")}</p>
        )}
      </div>

      <div className={styles.card}>
        <h2>{t("studio.ads.where", "Where on TV")}</h2>
        <div className={styles.grid}>
          {STUDIO_PLACEMENT_IDS.map((p) => (
            <Check
              key={p}
              disabled={locked || !placementAccepts(p, form.kind)}
              checked={form.placements.includes(p)}
              onChange={(on) => set({ placements: on ? [...form.placements, p] : form.placements.filter((x) => x !== p) })}
              label={<>{placementLabel(t, p)}<br /><span className={styles.muted}>{t(`studio.ads.hint.${p}`, HINTS[p])}</span></>}
            />
          ))}
        </div>
      </div>

      <div className={styles.card}>
        <h2>{t("studio.ads.races", "Races")}</h2>
        {races.map((r) => (
          <Check key={r.uuid} disabled={locked} checked={inRaces.includes(r.uuid)} onChange={(on) => setInRaces(on ? [...inRaces, r.uuid] : inRaces.filter((x) => x !== r.uuid))} label={<><bdi>{r.name}</bdi> <span className={styles.muted}>{r.date}</span></>} />
        ))}
        {!races.length && <p className={styles.muted}>{t("studio.planner.noRaces", "No races in the Studio yet.")}</p>}
      </div>

      <div className={styles.card}>
        <h2>{t("studio.ads.duration", "Duration and frequency")}</h2>
        <div className={styles.grid}>
          <Field label={t("studio.ads.seconds", "Seconds on screen")}><input type="number" min={5} max={20} disabled={locked} value={form.durationSec || ""} onChange={(e) => set({ durationSec: Number(e.target.value) })} /></Field>
          <Field label={t("studio.ads.minInterval", "Full screen: not more often than (min)")}>
            <input type="number" min={1} max={240} disabled={locked || !form.placements.includes("TV_FULLSCREEN")} value={form.minIntervalMin ?? ""} onChange={(e) => set({ minIntervalMin: e.target.value ? Math.min(240, Math.max(1, Number(e.target.value))) : null })} />
          </Field>
          <Field label={t("studio.ads.from", "Show from (optional)")}><input type="date" disabled={locked} value={form.startsOn ?? ""} onChange={(e) => set({ startsOn: e.target.value || null })} /></Field>
          <Field label={t("studio.ads.until", "Show until (optional)")}><input type="date" disabled={locked} value={form.endsOn ?? ""} onChange={(e) => set({ endsOn: e.target.value || null })} /></Field>
        </div>
      </div>

      {org.canAdvertise && (
        <div className={styles.saveBar}>
          {ad ? (
            <button type="button" data-variant="delete" disabled={busy} onClick={() => window.confirm(t("studio.ads.deleteConfirm", "Delete this advertisement and its file?")) && void run(() => studio.deleteAd(org.accountId, ad.id)).then((done) => done && onDeleted())}>
              {t("studio.delete", "Delete")}
            </button>
          ) : <span />}
          <div className={styles.row}>
            <button type="button" disabled={busy || !dirty || !form.name.trim()} onClick={save} data-testid="studio-save">{t("studio.save", "Save")}</button>
            {ad && ad.status !== "draft" && <button type="button" disabled={busy} onClick={() => act(() => studio.publishAd(org.accountId, ad.id, false))}>{t("studio.unpublish", "Unpublish")}</button>}
            <button
              type="button"
              data-variant="primary"
              disabled={busy || !ad}
              onClick={() => ad && act(async () => { if (dirty) await persist(); await studio.publishAd(org.accountId, ad.id, true); }, t("studio.published", "Published"))}
              data-testid="studio-publish"
            >
              {t("studio.publish", "Publish")}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
