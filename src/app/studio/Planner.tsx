/** Race Planner: pick a race, assign riders and advertisements, set timing and protection, preview, save. */
import React, { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { toast } from "react-toastify";
import { clampGuards, DEFAULT_GUARDS, MAX_GUARDS, STUDIO_PLACEMENTS } from "../../shared/broadcast/studio";
import { mediaSrc } from "../share/studio/adSource";
import { studio, type Ad, type Org, type RaceDetail, type RaceSettings, type Rider } from "./api";
import { Preview } from "./Preview";
import { Check, Field, Loading, StatusTag, useAction, useLoad } from "./ui";
import styles from "./studio.module.css";

const DEFAULTS: RaceSettings = {
  enabled: false, stopped: false, leaders: false, selected: false, breakEveryMin: 5, spotlightEveryMin: 3, spotlightSec: 10,
  guards: DEFAULT_GUARDS, adIds: [], riders: [],
};
const within = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, Math.round(n) || lo));
const nameKey = (a?: string | null, b?: string | null) => `${a ?? ""} ${b ?? ""}`.trim().toLowerCase().replace(/\s+/g, " ");

export function Planner({ org }: { org: Org }) {
  const { t } = useTranslation();
  const [params, setParams] = useSearchParams();
  const list = useLoad(() => studio.races(org.accountId), org.accountId);
  const { busy, run } = useAction();
  const uuid = params.get("race") ?? list.data?.races[0]?.uuid ?? null;
  const open = (id: string | null) => setParams(id ? { race: id } : {});

  if (!list.data) return <Loading error={list.error} />;
  const { races, available } = list.data;
  return (
    <div className={styles.cols}>
      <aside>
        <div className={styles.card}>
          <h2>{t("studio.planner.races", "Races by date")}</h2>
          {races.map((r) => (
            <button key={r.uuid} type="button" className={styles.item} aria-pressed={r.uuid === uuid} onClick={() => open(r.uuid)}>
              <span className={styles.grow}>
                <b dir="auto">{r.name}</b>
                <span className={styles.muted}>{r.date} · {r.ads} {t("studio.planner.adsCount", "ads")} · {r.riders} {t("studio.planner.ridersCount", "riders")}</span>
              </span>
              <span className={styles.tag} data-tone={r.stopped ? "bad" : r.enabled ? "ok" : "off"}>
                {r.stopped ? t("studio.planner.stopped", "Stopped") : r.enabled ? t("studio.planner.on", "On") : t("studio.planner.off", "Off")}
              </span>
            </button>
          ))}
          {!races.length && <p className={styles.muted}>{t("studio.planner.noRaces", "No races in the Studio yet.")}</p>}
          {!!available.length && (
            <select
              aria-label={t("studio.planner.addRace", "+ Add my race")}
              value=""
              disabled={busy}
              onChange={(e) => {
                const id = e.target.value;
                void run(() => studio.saveRace(org.accountId, id, {})).then((ok) => {
                  if (!ok) return;
                  list.reload();
                  open(id);
                });
              }}
            >
              <option value="">{t("studio.planner.addRace", "+ Add my race")}</option>
              {available.map((r) => <option key={r.uuid} value={r.uuid}>{r.name} · {r.date}</option>)}
            </select>
          )}
        </div>
      </aside>
      <div>
        {uuid ? (
          <RacePlan key={uuid} org={org} uuid={uuid} onChanged={list.reload} onRemoved={() => { open(null); list.reload(); }} />
        ) : (
          <div className={styles.card}><p>{t("studio.planner.pick", "Add one of your races to start planning its broadcast.")}</p></div>
        )}
      </div>
    </div>
  );
}

function RacePlan({ org, uuid, onChanged, onRemoved }: { org: Org; uuid: string; onChanged: () => void; onRemoved: () => void }) {
  const detail = useLoad(() => studio.race(org.accountId, uuid), uuid);
  const ads = useLoad(() => studio.ads(org.accountId), org.accountId);
  const riders = useLoad(() => (org.canRiderContent ? studio.riders(org.accountId) : Promise.resolve({ riders: [] as Rider[] })), org.accountId);
  if (!detail.data || !ads.data || !riders.data) return <Loading error={detail.error ?? ads.error ?? riders.error} />;
  return <PlanForm org={org} race={detail.data} ads={ads.data.ads} profiles={riders.data.riders} onChanged={onChanged} onRemoved={onRemoved} reload={detail.reload} />;
}

function PlanForm({ org, race, ads, profiles, onChanged, onRemoved, reload }: { org: Org; race: RaceDetail; ads: Ad[]; profiles: Rider[]; onChanged: () => void; onRemoved: () => void; reload: () => void }) {
  const { t } = useTranslation();
  const { busy, run } = useAction();
  const saved = race.broadcast ?? DEFAULTS;
  const [form, setForm] = useState<RaceSettings>(saved);
  const [stopped, setStopped] = useState(saved.stopped);
  const dirty = JSON.stringify({ ...form, stopped: false }) !== JSON.stringify({ ...saved, stopped: false });
  const set = (patch: Partial<RaceSettings>) => setForm((f) => ({ ...f, ...patch }));
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  /** What is sent: the form with numbers inside their limits. The emergency stop has its own button. */
  const body = useMemo((): Partial<RaceSettings> => {
    const { stopped: _stopped, ...rest } = form;
    return {
      ...rest,
      breakEveryMin: within(form.breakEveryMin, 2, 60),
      spotlightEveryMin: within(form.spotlightEveryMin, 1, 30),
      spotlightSec: within(form.spotlightSec, 6, 20),
      guards: clampGuards(form.guards),
    };
  }, [form]);

  const save = () =>
    run(() => studio.saveRace(org.accountId, race.uuid, body), t("studio.saved", "Saved")).then((ok) => {
      if (!ok) return;
      setForm((f) => ({ ...f, ...body }));
      reload();
      onChanged();
    });
  const toggleStop = () =>
    run(() => studio.saveRace(org.accountId, race.uuid, { stopped: !stopped })).then((ok) => {
      if (!ok) return;
      setStopped(!stopped);
      onChanged();
    });

  const riderByUuid = useMemo(() => new Map(race.state.riders.map((r) => [r.uuid!, r])), [race.state.riders]);
  const startOf = (category?: string | null) => race.state.categories.find((c) => c.name === category)?.startTime ?? null;
  const profileOf = (id: string) => profiles.find((p) => p.id === id);
  const adOf = (id: string) => ads.find((a) => a.id === id);
  const drafts =
    form.riders.filter((x) => profileOf(x.profileId)?.status === "draft").length + form.adIds.filter((id) => adOf(id)?.status === "draft").length;

  const move = (i: number) => set({ riders: form.riders.map((x, n) => (n === i - 1 ? form.riders[i] : n === i ? form.riders[i - 1] : x)) });

  const copyLink = async () => {
    if (!race.share) return void toast.info(t("studio.planner.publishFirst", "Publish the race first (race → Info). Screens can only open a published race."));
    const url = `${window.location.origin}/share/${race.share.token}?view=tv&layout=modern&screen=${race.share.screenKey}`;
    try {
      await navigator.clipboard.writeText(url);
      toast.success(t("studio.planner.linkCopied", "Venue screen link copied"));
    } catch {
      window.prompt(t("studio.planner.copy", "Copy venue screen link"), url);
    }
  };

  return (
    <>
      {stopped && (
        <div className={styles.banner} data-tone="bad" role="alert">
          {t("studio.planner.stopBanner", "Emergency stop is ON. No advertisements or rider content on any screen. Race information continues.")}
        </div>
      )}
      <div className={styles.card}>
        <div className={styles.between}>
          <div>
            <h1 dir="auto">{race.name}</h1>
            <div className={styles.muted}>
              {race.date} · <bdi>{race.location}</bdi>
              {drafts > 0 && <> · <span className={styles.tag} data-tone="warn">{t("studio.planner.drafts", "{{count}} assigned item(s) still draft – not shown on TV", { count: drafts })}</span></>}
            </div>
          </div>
          <div className={styles.row}>
            <Check label={t("studio.planner.contentOn", "Broadcast content on")} checked={form.enabled} onChange={(enabled) => set({ enabled })} />
            <button type="button" data-variant={stopped ? undefined : "stop"} disabled={busy} onClick={() => void toggleStop()} data-testid="studio-stop">
              {stopped ? t("studio.planner.resume", "Resume content") : t("studio.planner.stop", "■ Stop all content")}
            </button>
          </div>
        </div>
      </div>

      <div className={styles.card}>
        <h2>1 · {t("studio.planner.spotlight", "Rider Spotlight")} <span className={styles.muted}>({t("studio.planner.modernOnly", "Modern TV")})</span></h2>
        {!org.canRiderContent ? (
          <p className={styles.muted}>{t("studio.planner.noRiderPerm", "You don't have rider content permission.")}</p>
        ) : (
          <>
            <Check label={t("studio.planner.leaders", "During racing: current category leaders (automatic)")} checked={form.leaders} onChange={(leaders) => set({ leaders })} />
            <Check label={t("studio.planner.selected", "Before starts and between waves: the riders I select below")} checked={form.selected} onChange={(selected) => set({ selected })} />
            {form.riders.map((x, i) => {
              const p = profileOf(x.profileId);
              const r = riderByUuid.get(x.riderUuid);
              const shown = p && p.status !== "draft" && p.consentValid;
              return (
                <div key={x.profileId} className={styles.line}>
                  <input
                    type="checkbox"
                    aria-label={t("studio.planner.feature", "Feature {{name}}", { name: p ? `${p.firstName} ${p.lastName}` : "" })}
                    checked={x.selected}
                    onChange={(e) => set({ riders: form.riders.map((y) => (y === x ? { ...y, selected: e.target.checked } : y)) })}
                  />
                  {p?.photoUrl ? <img className={styles.avatar} src={mediaSrc(p.photoUrl)} alt="" /> : <span className={styles.avatar}>{r?.bibNumber ?? "—"}</span>}
                  <span className={styles.grow}>
                    <b><bdi>{p ? `${p.firstName} ${p.lastName}` : "—"}</bdi></b>
                    <span className={styles.muted}>
                      {r ? <>{t("studio.planner.bib", "Bib")} {r.bibNumber} · <bdi>{r.category}</bdi> {startOf(r.category) && <>· {startOf(r.category)}</>}</> : t("studio.planner.notOnList", "No longer on the start list")}
                    </span>
                  </span>
                  {shown ? <StatusTag status={p.status} /> : <span className={styles.tag} data-tone="bad">{p?.consentValid ? t("studio.planner.draftNotShown", "Draft – not shown") : t("studio.planner.noConsent", "No consent – not shown")}</span>}
                  <button type="button" data-variant="quiet" aria-label={t("studio.planner.moveUp", "Move up")} disabled={!i} onClick={() => move(i)}>↑</button>
                  <button type="button" data-variant="quiet" onClick={() => set({ riders: form.riders.filter((y) => y !== x) })}>{t("studio.remove", "Remove")}</button>
                </div>
              );
            })}
            {!form.riders.length && <p className={styles.muted}>{t("studio.planner.noRiders", "No rider profiles assigned to this race.")}</p>}
            <AssignRider profiles={profiles} race={race} linked={form.riders} onAdd={(link) => set({ riders: [...form.riders, link] })} />
          </>
        )}
      </div>

      <div className={styles.card}>
        <h2>2 · {t("studio.nav.ads", "Advertisements")}</h2>
        {form.adIds.map((id) => {
          const a = adOf(id);
          return (
            <div key={id} className={styles.line}>
              <AdThumb ad={a} />
              <span className={styles.grow}>
                <b dir="auto">{a?.name ?? "—"}</b>
                <span className={styles.muted}>{a?.placements.map((p) => placementLabel(t, p)).join(" · ")} · {a?.durationSec} {t("studio.sec", "s")}</span>
              </span>
              {a && <StatusTag status={a.status} />}
              <button type="button" data-variant="quiet" disabled={!org.canAdvertise} onClick={() => set({ adIds: form.adIds.filter((x) => x !== id) })}>{t("studio.remove", "Remove")}</button>
            </div>
          );
        })}
        {!form.adIds.length && <p className={styles.muted}>{t("studio.planner.noAds", "No advertisements assigned.")}</p>}
        {org.canAdvertise && (
          <div className={styles.line}>
            <select aria-label={t("studio.planner.assignAd", "+ Assign an advertisement…")} value="" onChange={(e) => set({ adIds: [...form.adIds, e.target.value] })}>
              <option value="">{t("studio.planner.assignAd", "+ Assign an advertisement…")}</option>
              {ads.filter((a) => !form.adIds.includes(a.id)).map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
            </select>
          </div>
        )}
      </div>

      <div className={styles.card}>
        <h2>3 · {t("studio.planner.timing", "Timing")}</h2>
        <div className={styles.grid}>
          <Num label={t("studio.planner.breakEvery", "Full-screen break every (min)")} value={form.breakEveryMin} min={2} max={60} onChange={(breakEveryMin) => set({ breakEveryMin })} />
          <Num label={t("studio.planner.spotEvery", "Spotlight every (min)")} value={form.spotlightEveryMin} min={1} max={30} onChange={(spotlightEveryMin) => set({ spotlightEveryMin })} />
          <Num label={t("studio.planner.spotSec", "Seconds per rider")} value={form.spotlightSec} min={6} max={20} onChange={(spotlightSec) => set({ spotlightSec })} />
        </div>
        <h2 style={{ marginTop: 16 }}>{t("studio.planner.protection", "Critical moment protection")}</h2>
        <div className={styles.grid}>
          <Num label={t("studio.planner.guardBefore", "Before a start (min, at least 3)")} value={form.guards.beforeMin} min={DEFAULT_GUARDS.beforeMin} max={MAX_GUARDS.beforeMin} onChange={(beforeMin) => set({ guards: { ...form.guards, beforeMin } })} />
          <Num label={t("studio.planner.guardAfter", "After GO (min, at least 2)")} value={form.guards.afterGoMin} min={DEFAULT_GUARDS.afterGoMin} max={MAX_GUARDS.afterGoMin} onChange={(afterGoMin) => set({ guards: { ...form.guards, afterGoMin } })} />
          <Num label={t("studio.planner.guardFinish", "After a finish (sec, at least 60)")} value={form.guards.finishSec} min={DEFAULT_GUARDS.finishSec} max={MAX_GUARDS.finishSec} onChange={(finishSec) => set({ guards: { ...form.guards, finishSec } })} />
        </div>
        <p className={styles.muted}>{t("studio.planner.guardNote", "You can lengthen protection, not shorten it. Final lap and finishing riders are always protected.")}</p>
        <Timeline race={race} guards={clampGuards(form.guards)} />
      </div>

      <div className={styles.card}>
        <h2>4 · {t("studio.preview.title", "Preview")} <span className={styles.muted}>({t("studio.preview.note", "shows your unsaved choices · changes nothing on air")})</span></h2>
        <Preview org={org} race={race} form={{ ...body, stopped }} />
      </div>

      <div className={styles.saveBar}>
        <span className={styles.muted}>
          {dirty ? t("studio.planner.unsaved", "Unsaved changes.") : t("studio.planner.reach", "Saved changes reach TV screens within about 30 seconds.")}
        </span>
        <div className={styles.row}>
          <button
            type="button"
            data-variant="delete"
            disabled={busy}
            onClick={() => {
              if (window.confirm(t("studio.planner.removeConfirm", "Remove this race from the Studio? Its screens stop showing Studio content. The race itself is not touched."))) {
                void run(() => studio.removeRace(org.accountId, race.uuid)).then((ok) => ok && onRemoved());
              }
            }}
          >
            {t("studio.planner.removeRace", "Remove from Studio")}
          </button>
          <button type="button" onClick={() => void copyLink()}>{t("studio.planner.copy", "Copy venue screen link")}</button>
          <button type="button" data-variant="primary" disabled={busy || !dirty} onClick={() => void save()} data-testid="studio-save">{t("studio.save", "Save")}</button>
        </div>
      </div>
    </>
  );
}

/** A profile is matched to the start list by name; otherwise the organizer picks the rider. */
function AssignRider({ profiles, race, linked, onAdd }: { profiles: Rider[]; race: RaceDetail; linked: RaceSettings["riders"]; onAdd: (link: RaceSettings["riders"][number]) => void }) {
  const { t } = useTranslation();
  const [pending, setPending] = useState<Rider | null>(null);
  const taken = new Set(linked.map((x) => x.riderUuid));
  const free = profiles.filter((p) => !linked.some((x) => x.profileId === p.id));
  const startList = race.state.riders.filter((r) => !taken.has(r.uuid!)).sort((a, b) => Number(a.bibNumber) - Number(b.bibNumber));
  const add = (profileId: string, riderUuid: string) => {
    onAdd({ profileId, riderUuid, selected: true });
    setPending(null);
  };
  return (
    <div className={styles.line}>
      <select
        aria-label={t("studio.planner.assignRider", "+ Assign a rider profile…")}
        value={pending?.id ?? ""}
        onChange={(e) => {
          const p = free.find((x) => x.id === e.target.value) ?? null;
          const matches = p ? startList.filter((r) => nameKey(r.firstName, r.lastName) === nameKey(p.firstName, p.lastName)) : [];
          if (p && matches.length === 1) add(p.id, matches[0].uuid!);
          else setPending(p);
        }}
      >
        <option value="">{t("studio.planner.assignRider", "+ Assign a rider profile…")}</option>
        {free.map((p) => <option key={p.id} value={p.id}>{p.firstName} {p.lastName}{p.team ? ` · ${p.team}` : ""}</option>)}
      </select>
      {pending && (
        <select aria-label={t("studio.planner.whichRider", "Which rider on the start list?")} value="" onChange={(e) => add(pending.id, e.target.value)}>
          <option value="">{t("studio.planner.whichRider", "Which rider on the start list?")}</option>
          {startList.map((r) => <option key={r.uuid} value={r.uuid}>{r.bibNumber} · {r.firstName} {r.lastName} · {r.category}</option>)}
        </select>
      )}
    </div>
  );
}

function Num({ label, value, min, max, onChange }: { label: string; value: number; min: number; max: number; onChange: (n: number) => void }) {
  return (
    <Field label={label}>
      <input type="number" min={min} max={max} value={value || ""} onChange={(e) => onChange(Number(e.target.value))} onBlur={() => onChange(within(value, min, max))} />
    </Field>
  );
}

/** Start protection on the race day. Finish and final-lap protection follow the race itself. */
function Timeline({ race, guards }: { race: RaceDetail; guards: RaceSettings["guards"] }) {
  const { t } = useTranslation();
  const starts = [...new Set(race.state.categories.map((c) => String(c.startTime ?? "")).filter((s) => /^\d{1,2}:\d{2}/.test(s)))].sort();
  if (!starts.length) return <p className={styles.muted}>{t("studio.planner.noStarts", "Set category start times to see the protected windows.")}</p>;
  const minutes = starts.map((s) => Number(s.split(":")[0]) * 60 + Number(s.split(":")[1].slice(0, 2)));
  const from = Math.floor((Math.min(...minutes) - 30) / 60) * 60;
  const span = Math.max(120, Math.ceil((Math.max(...minutes) + 60) / 60) * 60 - from);
  const pct = (m: number) => ((m - from) / span) * 100;
  return (
    <>
      <div className={styles.timeline} role="img" aria-label={t("studio.planner.timelineLabel", "Protected windows around starts: {{starts}}", { starts: starts.join(", ") })}>
        {minutes.map((m, i) => (
          <React.Fragment key={starts[i]}>
            <i style={{ left: `${pct(m - guards.beforeMin)}%`, width: `${((guards.beforeMin + guards.afterGoMin) / span) * 100}%` }} />
            <span style={{ left: `${pct(m + guards.afterGoMin)}%` }}>{starts[i]}</span>
          </React.Fragment>
        ))}
      </div>
      <p className={styles.muted}>{t("studio.planner.timelineNote", "Striped = no full-screen break and no Spotlight around a start. Race information is always shown.")}</p>
    </>
  );
}

export function AdThumb({ ad }: { ad: Ad | undefined }) {
  if (ad?.kind === "image" && ad.fileUrl) return <img className={styles.thumb} src={mediaSrc(ad.fileUrl)} alt="" />;
  return <span className={styles.thumb}>{ad?.kind === "video" ? "▶ MP4" : "Aa"}</span>;
}

export function placementLabel(t: (k: string, d: string) => string, p: keyof typeof STUDIO_PLACEMENTS): string {
  const labels = {
    TV_HEADER: "Header logo",
    TV_SIDE: "Side",
    TV_PARTNER_STRIP: "Bottom strip",
    TV_TICKER: "Ticker",
    TV_RESULTS_SPONSOR: "Under podium",
    TV_FULLSCREEN: "Full screen",
  };
  return t(`studio.place.${p}`, labels[p]);
}
