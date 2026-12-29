import React, { Suspense, lazy, useEffect, useMemo, useRef, useState } from "react";
import { DEMO_RACE_UUID } from "@/utils/demoSeed";
// Upload / Share Race, next to Edit (server builds only; liveClient stays out of the eager bundle).
const RaceServerButton = lazy(() => import("../../../live/RaceServerButton"));
const serverConfigured = !!import.meta.env.VITE_SERVER_URL;
import styles from "./info.module.css";
import { RaceProps } from "@/types/types";
import Icons from "@/constants/Icons";
import DeleteConfirmModal from "@/components/ui/DeleteConfirmModal";
import useRaceStore from "@/stores/racesStore";
import useRiderStore from "@/stores/ridersStore";
import useCategoryStore from "@/stores/categoryStore";
import { safeHttpUrl } from "@/utils/safeUrl";
import { useAuthStore } from "@/stores/authStore";
import { Edit2, Check, Plus, X, ExternalLink, Download, Upload, ShieldCheck, ScrollText, Flag, Lock, Calendar, Clock, MapPin, Route, Trophy, Bike, Building2, UserRound, Phone, Globe, ImagePlus, Trash2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import { knownLocation, locationLabel } from "@/utils/locationLabel";
import { compressImage } from "@/utils/compressImage";
import { resolveRaceImage } from "@/utils/resolveRaceImage";
// xlsx (~430 kB) and its wrappers load on demand from the handlers below so they
// stay out of the Race page's initial chunk (BUGS.md #1). Types are erased.
import type { VerificationResult } from "@/utils/raceExport";
import type { ImportResult } from "@/utils/raceImport";
import { riderInCategory, catWaveKey } from "../schedule/Schedule";
import ExportCategoriesModal from "./ExportCategoriesModal";
import MergeImportModal, { ImportMode } from "./MergeImportModal";
import AuditLogViewer from "./AuditLogViewer";
import FinishRaceModal from "./FinishRaceModal";
import ElNinoLink from "./ElNinoLink";
import MoreText from "./MoreText";
import { AuditLogService } from "@/services/auditLog/auditLogService";
import { CategoryProps } from "@/types/types";
import { finalizeRace } from "@/utils/finalizeRace";
import {
  riderResultsDigest,
  shortToken,
  verifyRaceFinalization,
  type FinalizationCheck,
} from "@/utils/raceSignature";
import { toast } from "react-toastify";
import { deletesForEveryone, isLiveRace, readLiveAccess } from "@/services/live/liveBridge";
import { canManageSummary } from "../../../../shared/race/access";
import { raceBadge } from "../../../main/modern/raceCardData";
import { parseRaceDate } from "@/utils/raceDashboard";

interface Props {
  race: RaceProps;
  onDeleteRace?: () => Promise<void>;
}

type EditForm = Pick<
  RaceProps,
  "name" | "date" | "time" | "location" | "distance" | "type" | "level" |
  "orgenizer" | "manager" | "phone" | "site" | "takanon" | "image" | "logo" | "federationLogo"
>;

/** "2026-06-12" → "Fri, 12 June 2026" (date-only string, parsed as a local date). */
const formatEventDate = (d: string): string => {
  const m = d?.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return d || "";
  const dt = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return dt.toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "long", year: "numeric" });
};

const Info: React.FC<Props> = ({ race, onDeleteRace }) => {
  const { t, i18n } = useTranslation();
  const [showDeleteRace, setShowDeleteRace] = useState(false);
  // The server only hides a FINISHED shared race (even for its creator), and only the
  // creator deletes an active one — everyone else just removes it from their list.
  const deletesAll = deletesForEveryone(race.uuid) && !(isLiveRace(race.uuid) && race.finalized);
  const [editMode, setEditMode] = useState(false);
  const [form, setForm] = useState<EditForm>({} as EditForm);
  const [originalForm, setOriginalForm] = useState<EditForm>({} as EditForm);
  const [importing, setImporting] = useState(false);
  const [showExportModal, setShowExportModal] = useState(false);
  const [pendingImport, setPendingImport] = useState<ImportResult | null>(null);
  const importRef = useRef<HTMLInputElement>(null);
  const verifyRef = useRef<HTMLInputElement>(null);
  const [verifying, setVerifying] = useState(false);
  const [verification, setVerification] = useState<VerificationResult | null>(null);
  const [showAuditLog, setShowAuditLog] = useState(false);
  const [showFinishRace, setShowFinishRace] = useState(false);
  const [editingRules, setEditingRules] = useState(false);
  const [rulesDraft, setRulesDraft] = useState("");
  const [rulesError, setRulesError] = useState(false);
  const [finalCheck, setFinalCheck] = useState<FinalizationCheck | null>(null);
  const updateRace = useRaceStore((s) => s.updateRace);
  const currentUser = useAuthStore((s) => s.currentUser);
  const { riders, deleteRidersByRace, insertRiders } = useRiderStore();
  const { categories } = useCategoryStore();

  const raceRiders = useMemo(
    () => riders.filter((r) => r.raceUuid === race.uuid),
    [riders, race.uuid]
  );
  const raceCats = useMemo(
    () => categories.filter((c) => c.raceUuid === race.uuid),
    [categories, race.uuid]
  );

  /** Identity stamped on exports and on the finalization record. */
  const actingUser = currentUser?.email || currentUser?.id || "anonymous";
  const finalized = race.finalized;
  // Shared race: Finish Race is the owner's or an admin's (the server checks). Unknown access: shown, as before.
  const liveAccess = isLiveRace(race.uuid) ? readLiveAccess(race.uuid) : null;
  const mayFinish = !liveAccess || canManageSummary(liveAccess);

  // Re-verify the certificate against the riders actually in the store, so a
  // race whose data was altered out-of-band (dev tools, a hand-edited import)
  // is reported as broken instead of presenting itself as official.
  //
  // The dependency is the results DIGEST, not the rider count: the whole point
  // is to notice a swapped placing or a flipped status, and neither of those
  // changes how many riders there are.
  const storedDigest = useMemo(
    () => (finalized ? riderResultsDigest(raceRiders) : ""),
    [finalized, raceRiders]
  );

  useEffect(() => {
    // A shared race's official result is keyed by rider uuid and signed by the server.
    if (!finalized || isLiveRace(race.uuid)) { setFinalCheck(null); return; }
    let cancelled = false;
    verifyRaceFinalization(finalized, raceRiders)
      .then((result) => { if (!cancelled) setFinalCheck(result); })
      .catch(() => { if (!cancelled) setFinalCheck(null); });
    return () => { cancelled = true; };
    // raceRiders is covered by storedDigest — depending on the array itself
    // would re-hash on every unrelated store write.
  }, [finalized, storedDigest]); // eslint-disable-line react-hooks/exhaustive-deps

  const handleFinishRace = async (progress: (text: string) => void) => {
    if (isLiveRace(race.uuid)) {
      // Shared race: the server closes every wave, computes and signs the official result.
      // Errors are RETHROWN: FinishRaceModal shows them and re-enables its buttons.
      // Swallowing them here left the modal stuck on "Finishing…" (no Cancel, no retry).
      // finalizeShared refuses (and changes nothing) while this device still has unsent laps.
      const { finalizeShared } = await import("@/services/live/liveClient");
      const n = await finalizeShared(race.uuid, (s) =>
        progress(
          s.stage === "sending"
            ? s.pending > 0
              ? `Sending ${s.pending} recorded change${s.pending === 1 ? "" : "s"} to the server…`
              : "Checking everything reached the server…"
            : s.stage === "finalizing"
              ? "Computing and signing the official results…"
              : "Loading the official results…",
        ),
      );
      setShowFinishRace(false);
      toast.success(`Race finished — ${n} results are official (signed by the server).`);
      return;
    }
    progress("Locking and signing the results on this device…");
    const result = await finalizeRace(race, actingUser);
    AuditLogService.log({
      race,
      action: "FINISH_RACE",
      screen: "Info",
      entityType: "race",
      entityId: race.uuid,
      details: {
        finalizedBy: result.finalized.by,
        finalizedAt: result.finalized.at,
        token: result.finalized.token,
        riderCount: result.riderCount,
        categoryCount: result.categoryCount,
      },
    });
    setShowFinishRace(false);
    toast.success(
      `Race finished — ${result.riderCount} results locked and signed.`
    );
  };

  const handleExportConfirm = async (selected: CategoryProps[]) => {
    const partial = selected.length !== raceCats.length;
    // Full export keeps every rider (even ones without a category);
    // partial export only takes riders of the chosen categories.
    const exportRiders = partial
      ? raceRiders.filter((r) => selected.some((c) => riderInCategory(r, c)))
      : raceRiders;
    // Stamp the file with whoever is signed in, so a results sheet arriving at
    // the main commissaire can be traced back and checked for edits.
    const exportedBy = currentUser?.email || currentUser?.id || "anonymous";
    try {
      const { exportRaceToXlsx } = await import("@/utils/raceExport");
      await exportRaceToXlsx(
        race,
        selected,
        exportRiders,
        partial ? "partial" : undefined,
        exportedBy
      );
    } catch (err) {
      toast.error(
        `Export failed: ${err instanceof Error ? err.message : "Unknown error"}`
      );
      AuditLogService.log({
        race,
        action: "EXPORT_RACE",
        screen: "Info",
        entityType: "race",
        entityId: race.uuid,
        details: { partial, categoryCount: selected.length },
        success: false,
      });
      return;
    }
    AuditLogService.log({
      race,
      action: "EXPORT_RACE",
      screen: "Info",
      entityType: "race",
      entityId: race.uuid,
      details: { partial, categoryCount: selected.length, riderCount: exportRiders.length },
    });
    setShowExportModal(false);
  };

  /**
   * Check a received workbook against its own Signature sheet (BUGS.md #28).
   * Read-only — it never imports anything, so a tampered file can be inspected
   * safely before deciding what to do with it.
   */
  const handleVerifyFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = "";
    setVerifying(true);
    setVerification(null);
    try {
      const [XLSX, { verifyRaceWorkbook }] = await Promise.all([
        import("xlsx"),
        import("@/utils/raceExport"),
      ]);
      const wb = XLSX.read(await file.arrayBuffer(), { type: "array" });
      setVerification(await verifyRaceWorkbook(wb));
    } catch (err) {
      setVerification({
        status: "invalid",
        message: `Could not read that file: ${err instanceof Error ? err.message : "unsupported format"}`,
      });
    } finally {
      setVerifying(false);
    }
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = "";
    try {
      const { importRaceFromXlsx } = await import("@/utils/raceImport");
      const data = await importRaceFromXlsx(file);
      setPendingImport(data);
    } catch (err) {
      toast.error(`Import failed: ${err instanceof Error ? err.message : "Unknown error"}`);
    }
  };

  const handleImportConfirm = async (selected: CategoryProps[], mode: ImportMode) => {
    if (!pendingImport) return;
    setImporting(true);
    try {
      const { replaceCategoriesForRace, mergeCategoriesIntoRace } = await import(
        "@/utils/raceImport"
      );
      // Remap to current race UUID (supports cross-device import)
      const remappedCats = pendingImport.categories.map((c) => ({ ...c, raceUuid: race.uuid }));
      const remappedRiders = pendingImport.riders.map((r) => ({ ...r, raceUuid: race.uuid }));

      if (mode === "replace") {
        await deleteRidersByRace(race.uuid);
        await replaceCategoriesForRace(race.uuid, remappedCats);
        useCategoryStore.setState((s) => ({
          categories: [
            ...s.categories.filter((c) => c.raceUuid !== race.uuid),
            ...remappedCats,
          ],
        }));
        await insertRiders(remappedRiders);
        // A full replace makes this race BE the imported one, so a file from a
        // finished race brings its lock with it — that's how a final result
        // handed to another commissaire stays final on their device. Stamped
        // last, after the data is in, or the store guards would block the writes
        // above. Merge mode deliberately does NOT adopt it: a partial merge is
        // still someone's own in-progress race.
        // Course maps travel with the file (files from before multi-map support
        // carry none, so the race keeps the maps it has). They go in the SAME
        // update as the lock — a second write after it would be blocked.
        const importedMaps =
          pendingImport.tracks && pendingImport.tracks.length > 0
            ? { tracks: pendingImport.tracks }
            : {};
        if (pendingImport.finalized) {
          await updateRace({
            ...race,
            ...importedMaps,
            status: "finished",
            finalized: pendingImport.finalized,
          });
        } else if (importedMaps.tracks) {
          await updateRace({ ...race, ...importedMaps });
        }
        toast.success(
          (pendingImport.finalized
            ? `Imported final results — ${remappedRiders.length} riders. This race is now read-only.`
            : `Imported ${remappedRiders.length} riders across ${remappedCats.length} categories`) +
            (importedMaps.tracks ? ` and ${importedMaps.tracks.length} maps` : "")
        );
        AuditLogService.log({
          race,
          action: "IMPORT_RACE",
          screen: "Info",
          entityType: "race",
          entityId: race.uuid,
          details: {
            mode,
            raceName: pendingImport.raceName,
            riderCount: remappedRiders.length,
            categoryCount: remappedCats.length,
          },
        });
      } else {
        const selectedKeys = new Set(selected.map((c) => catWaveKey(c.name, c.subCategory)));
        const catsToMerge = remappedCats.filter((c) =>
          selectedKeys.has(catWaveKey(c.name, c.subCategory))
        );
        const ridersToMerge = remappedRiders.filter((r) =>
          catsToMerge.some((c) => riderInCategory(r, c))
        );

        const result = await mergeCategoriesIntoRace(race.uuid, catsToMerge, ridersToMerge);

        // Sync Zustand with what actually landed in IDB
        useCategoryStore.setState((s) => ({
          categories: [
            ...s.categories.filter(
              (c) =>
                !(c.raceUuid === race.uuid && selectedKeys.has(catWaveKey(c.name, c.subCategory)))
            ),
            ...result.categories,
          ],
        }));
        useRiderStore.setState((s) => ({
          riders: [
            ...s.riders.filter(
              (r) =>
                !(r.raceUuid === race.uuid && catsToMerge.some((c) => riderInCategory(r, c)))
            ),
            ...result.riders,
          ],
        }));
        toast.success(
          `Merged ${result.riders.length} riders in ${result.categories.length} ${
            result.categories.length === 1 ? "category" : "categories"
          }`
        );
        AuditLogService.log({
          race,
          action: "IMPORT_RACE",
          screen: "Info",
          entityType: "race",
          entityId: race.uuid,
          details: {
            mode,
            raceName: pendingImport.raceName,
            riderCount: result.riders.length,
            categoryCount: result.categories.length,
          },
        });
      }
      setPendingImport(null);
    } catch (err) {
      toast.error(`Import failed: ${err instanceof Error ? err.message : "Unknown error"}`);
      AuditLogService.log({
        race,
        action: "IMPORT_RACE",
        screen: "Info",
        entityType: "race",
        entityId: race.uuid,
        details: { mode, raceName: pendingImport?.raceName },
        success: false,
      });
    } finally {
      setImporting(false);
    }
  };

  // Cancel / Save sit at the top of the form, and Edit is at the bottom of the screen: bring the form into view.
  const containerRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (editMode) containerRef.current?.scrollIntoView?.({ block: "start" });
  }, [editMode]);

  const openEdit = () => {
    const snapshot: EditForm = {
      name: race.name ?? "",
      date: race.date ?? "",
      time: race.time ?? "",
      location: knownLocation(race.location),
      distance: race.distance ?? 0,
      type: race.type ?? "",
      level: race.level ?? "",
      orgenizer: race.orgenizer ?? "",
      manager: race.manager ?? "",
      phone: race.phone ?? "",
      site: race.site ?? "",
      takanon: race.takanon ?? "",
      image: race.image ?? "",
      logo: race.logo ?? null,
      federationLogo: race.federationLogo ?? null,
    };
    setForm(snapshot);
    setOriginalForm(snapshot);
    setEditMode(true);
  };

  const handleSave = async () => {
    await updateRace({ ...race, ...form });
    AuditLogService.log({
      race,
      action: "EDIT_RACE",
      screen: "Info",
      entityType: "race",
      entityId: race.uuid,
      before: originalForm,
      after: form,
    });
    setEditMode(false);
  };

  const handleCancel = () => setEditMode(false);

  const startEditRules = () => {
    setRulesDraft(race.takanon ?? "");
    setRulesError(false);
    setEditingRules(true);
  };

  const saveRules = async () => {
    const draft = rulesDraft.trim();
    const takanon = draft ? safeHttpUrl(draft) : "";
    if (takanon === null) {
      setRulesError(true);
      return;
    }
    await updateRace({ ...race, takanon });
    AuditLogService.log({
      race,
      action: "EDIT_RACE",
      screen: "Info",
      entityType: "race",
      entityId: race.uuid,
      before: { takanon: race.takanon ?? "" },
      after: { takanon },
    });
    setEditingRules(false);
  };

  const set = (field: keyof EditForm, value: string | number | null) =>
    setForm((prev) => ({ ...prev, [field]: value }));

  // Banner and logos: compressed like the race cover (logos stay PNG for transparency).
  const uploadImage = async (field: "image" | "logo" | "federationLogo", file?: File) => {
    if (!file) return;
    try {
      const data =
        field === "image"
          ? await compressImage(file)
          : await compressImage(file, { maxDimension: 512, maxBytes: 120_000, mimeType: "image/png" });
      set(field, data);
    } catch {
      toast.error("Couldn't process that image. Please pick a JPG or PNG.");
    }
  };

  const editing = editMode && !finalized;
  const badge = raceBadge(race);
  const day = parseRaceDate(race.date) ? new Date(parseRaceDate(race.date)) : null;
  const place = race.location ? locationLabel(race.location, t) : "";

  // Edit / Save / Cancel — gone once the race is finalized: race details are part of the signed record and the store
  // rejects changes. Server builds: the upload / sync / sharing panel sits behind one icon at the start of this bar.
  const editBar = (
    <div className={styles.editBar}>
      {serverConfigured && !race.viewOnly && race.uuid !== DEMO_RACE_UUID && !editMode && (
        <Suspense fallback={null}>
          <RaceServerButton raceUuid={race.uuid} raceName={race.name} />
        </Suspense>
      )}
      {finalized ? (
        <span className={styles.lockedNote} data-testid="info-locked-note">
          <Lock size={13} /> Race details are locked
        </span>
      ) : !editMode ? (
        <button className={styles.editBarBtn} onClick={openEdit}>
          <Edit2 size={14} />
          Edit Race Info
        </button>
      ) : (
        <>
          <button className={styles.cancelBarBtn} onClick={handleCancel}>
            <X size={14} /> Cancel
          </button>
          <button className={styles.saveBarBtn} onClick={handleSave}>
            <Check size={14} /> Save
          </button>
        </>
      )}
    </div>
  );

  return (
    <div className={styles.container} ref={containerRef} data-editing={editing || editingRules || undefined}>
      {editing && editBar}

      {editing ? (
        /* ── EDIT FORM ── */
        <>
          <div className={styles.section}>
            <div className={styles.sectionTitle}>Branding</div>
            <div className={styles.brandGrid}>
              {([
                ["image", "Banner"],
                ["logo", "Event logo"],
                ["federationLogo", "Federation / organizer logo"],
              ] as const).map(([field, label]) => (
                <div key={field} className={styles.brandItem}>
                  <span className={styles.brandLabel}>{label}</span>
                  <div className={field === "image" ? styles.brandBannerPreview : styles.brandLogoPreview}>
                    {field === "image" ? (
                      <img src={resolveRaceImage(form.image)} alt="" />
                    ) : form[field] ? (
                      <img src={form[field] as string} alt="" />
                    ) : (
                      <span className={styles.brandEmpty}>No logo</span>
                    )}
                  </div>
                  <div className={styles.brandActions}>
                    <label className={styles.brandBtn}>
                      <ImagePlus size={14} /> {field === "image" || form[field] ? "Replace" : "Upload"}
                      <input
                        type="file"
                        accept="image/*"
                        hidden
                        onChange={(e) => { void uploadImage(field, e.target.files?.[0]); e.target.value = ""; }}
                      />
                    </label>
                    {field !== "image" && form[field] && (
                      <button type="button" className={styles.brandBtn} onClick={() => set(field, null)} aria-label={`Remove ${label}`}>
                        <Trash2 size={14} />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className={styles.section}>
            <div className={styles.sectionTitle}>Race Details</div>
            <FormRow label="Name">
              <input className={styles.formInput} value={form.name} onChange={(e) => set("name", e.target.value)} />
            </FormRow>
            <FormRow label="Date">
              <input className={styles.formInput} type="date" value={form.date} onChange={(e) => set("date", e.target.value)} />
            </FormRow>
            <FormRow label="Start time">
              <input className={styles.formInput} type="time" value={form.time} onChange={(e) => set("time", e.target.value)} />
            </FormRow>
            <FormRow label="Location">
              <input className={styles.formInput} value={form.location} onChange={(e) => set("location", e.target.value)} />
            </FormRow>
            <FormRow label="Distance (km)">
              <input className={styles.formInput} type="number" min="0" value={form.distance} onChange={(e) => set("distance", parseFloat(e.target.value) || 0)} />
            </FormRow>
            <FormRow label="Type">
              <input className={styles.formInput} value={form.type} onChange={(e) => set("type", e.target.value)} />
            </FormRow>
            <FormRow label="Level">
              <input className={styles.formInput} value={form.level} onChange={(e) => set("level", e.target.value)} />
            </FormRow>
          </div>

          <div className={styles.section}>
            <div className={styles.sectionTitle}>Organisation</div>
            <FormRow label="Organiser">
              <input className={styles.formInput} value={form.orgenizer} onChange={(e) => set("orgenizer", e.target.value)} />
            </FormRow>
            <FormRow label="Manager">
              <input className={styles.formInput} value={form.manager} onChange={(e) => set("manager", e.target.value)} />
            </FormRow>
            <FormRow label="Phone">
              <input className={styles.formInput} type="tel" value={form.phone} onChange={(e) => set("phone", e.target.value)} />
            </FormRow>
            <FormRow label="Website">
              <input className={styles.formInput} type="url" placeholder="https://" value={form.site} onChange={(e) => set("site", e.target.value)} />
            </FormRow>
          </div>

          <div className={styles.section}>
            <div className={styles.sectionTitle}>Rules / תקנון</div>
            <FormRow label="URL">
              <input className={styles.formInput} type="url" placeholder="https://…" value={form.takanon} onChange={(e) => set("takanon", e.target.value)} />
            </FormRow>
          </div>
        </>
      ) : (
        /* ── VIEW MODE: event presentation ── */
        <>
          <section className={styles.poster} data-testid="info-poster">
            <div className={styles.posterImage} style={{ backgroundImage: `url("${resolveRaceImage(race.image)}")` }} role="img" aria-label="Event banner" />
            <div className={styles.posterText}>
              <span className={styles.posterStatus} data-status={badge.status} data-testid="info-status">{t(`main.status.${badge.status}`, badge.label)}</span>
              <h2 className={styles.posterName} dir="auto">{race.name}</h2>
              <div className={styles.posterKicker} dir="auto">{[...new Set([race.raceType ?? "MTB", race.type, race.level].filter(Boolean))].join(" · ")}</div>
              <div className={styles.posterWhen}>
                {day && <b className={styles.posterDay}>{day.getDate()}</b>}
                <span>
                  <span className={styles.posterLine}>{[day?.toLocaleDateString(i18n?.language, { month: "long", year: "numeric" }), race.time].filter(Boolean).join(", ")}</span>
                  {place && <span className={styles.posterLine} dir="auto">{place}</span>}
                </span>
              </div>
            </div>
          </section>
          <div className={styles.ribbon} aria-hidden="true" />
          {(race.logo || race.federationLogo) && (
            <div className={styles.posterLogos}>
              {race.logo && <img src={race.logo} alt="Event logo" />}
              {race.federationLogo && <img src={race.federationLogo} alt="Organizer logo" />}
            </div>
          )}

          <div className={styles.evGrid}>
            <section className={styles.evCard}>
              <h3 className={styles.evCardTitle}><Trophy size={15} /> {t("info.details", "Race details")}</h3>
              <InfoItem icon={<Calendar size={15} />} label={t("info.date", "Date")} value={formatEventDate(race.date)} />
              <InfoItem icon={<Clock size={15} />} label={t("info.start", "Start")} value={race.time} />
              <InfoItem icon={<Route size={15} />} label={t("info.distance", "Distance")} value={race.distance ? `${race.distance} km` : ""} />
              <InfoItem icon={<Bike size={15} />} label={t("info.discipline", "Discipline")} value={race.raceType ?? "MTB"} />
              <InfoItem icon={<Flag size={15} />} label={t("info.type", "Type")} value={race.type} />
              <InfoItem icon={<Trophy size={15} />} label={t("info.level", "Level")} value={race.level} />
            </section>

            <ElNinoLink race={race} canEdit={!race.viewOnly && !finalized} />

            <section className={styles.evCard}>
              <h3 className={styles.evCardTitle}><MapPin size={15} /> {t("info.venue", "Venue")}</h3>
              <InfoItem icon={<MapPin size={15} />} label={t("info.location", "Location")} value={locationLabel(race.location, t)} />
              {knownLocation(race.location) && (
                <a
                  className={styles.evLink}
                  href={`https://www.openstreetmap.org/search?query=${encodeURIComponent(race.location)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  <ExternalLink size={13} /> {t("info.openMap", "Open in map")}
                </a>
              )}
            </section>

            <section className={styles.evCard}>
              <h3 className={styles.evCardTitle}><Building2 size={15} /> {t("info.organisation", "Organisation")}</h3>
              <InfoItem icon={<Building2 size={15} />} label={t("info.organiser", "Organiser")} value={race.orgenizer} />
              <InfoItem icon={<UserRound size={15} />} label={t("info.manager", "Race manager")} value={race.manager} />
            </section>

            <section className={styles.evCard}>
              <h3 className={styles.evCardTitle}><Phone size={15} /> {t("info.contact", "Contact")}</h3>
              <InfoItem
                icon={<Phone size={15} />}
                label={t("info.phone", "Phone")}
                value={race.phone}
                href={race.phone ? `tel:${race.phone.replace(/[^\d+]/g, "")}` : undefined}
              />
              <InfoItem icon={<Globe size={15} />} label={t("info.website", "Website")} value={race.site} href={safeHttpUrl(race.site) ?? undefined} external />
            </section>

            <section className={styles.evCard}>
              <h3 className={styles.evCardTitle}><ScrollText size={15} /> {t("info.rules", "Rules / תקנון")}</h3>
              {editingRules ? (
                <form
                  className={styles.rulesForm}
                  onSubmit={(e) => {
                    e.preventDefault();
                    void saveRules();
                  }}
                >
                  <input
                    className={styles.takanonInput}
                    type="text"
                    inputMode="url"
                    dir="ltr"
                    autoFocus
                    placeholder="https://…"
                    aria-label="Link to the race rules"
                    aria-invalid={rulesError}
                    value={rulesDraft}
                    onChange={(e) => {
                      setRulesDraft(e.target.value);
                      setRulesError(false);
                    }}
                    data-testid="race-rules-input"
                  />
                  <button type="submit" className={styles.rulesBtn} aria-label="Save rules link" data-testid="race-rules-save">
                    <Check size={15} />
                  </button>
                  <button type="button" className={styles.rulesBtn} aria-label="Cancel" onClick={() => setEditingRules(false)}>
                    <X size={15} />
                  </button>
                  {rulesError && <div className={styles.rulesError} role="alert">Enter a valid web link.</div>}
                </form>
              ) : (
                <div className={styles.rulesRow}>
                  {safeHttpUrl(race.takanon) ? (
                    <a href={safeHttpUrl(race.takanon)!} target="_blank" rel="noopener noreferrer" className={styles.takanonLink} data-testid="race-rules-link">
                      <ExternalLink size={14} />
                      {t("info.viewRules", "View Rules Document")}
                    </a>
                  ) : (
                    <div className={styles.takanonEmpty}>{t("info.noRules", "No rules document yet.")}</div>
                  )}
                  {!race.viewOnly && !finalized && (
                    <button type="button" className={styles.rulesAction} onClick={startEditRules} data-testid="race-rules-edit">
                      {safeHttpUrl(race.takanon) ? <Edit2 size={13} aria-hidden="true" /> : <Plus size={13} aria-hidden="true" />}
                      {safeHttpUrl(race.takanon) ? t("info.editLink", "Edit link") : t("info.addLink", "Add link")}
                    </button>
                  )}
                </div>
              )}
            </section>
          </div>
        </>
      )}

      {/* Everything that acts on the race, kept apart from the presentation above. */}
      <div className={styles.manage} data-testid="race-management">
      {!editing && (
        <>
          <h3 className={styles.manageTitle}>{t("info.management", "Race management")}</h3>
          {editBar}
        </>
      )}

      {/* ── Export / Import ── */}
      <div className={styles.dataSection}>
        <div className={styles.dataSectionTitle}>Data Transfer</div>
        <div className={styles.dataBody}>
          <div className={styles.dataText}>
            <MoreText lead={finalized ? "Signed final results, in Excel." : "Move race data in and out of Excel."} testId="data-more">
              {finalized
                ? "Export the final results to Excel. The file carries the race's signature, so whoever receives it can verify nothing was changed."
                : "Export race data (riders, categories, lap results) to Excel — all of it, or only your categories so the main commissaire can merge everyone's results after the race."}
            </MoreText>
          </div>
          <div className={styles.dataButtons}>
            <button className={styles.exportBtn} onClick={() => setShowExportModal(true)}>
              <Download size={14} />
              Export to Excel
            </button>
            {/* Importing rewrites riders and categories — impossible once the
                race is finalized, so the button goes rather than failing. */}
            {!finalized && (
              <button
                className={styles.importBtn}
                onClick={() => importRef.current?.click()}
                disabled={importing}
              >
                <Upload size={14} />
                {importing ? "Importing…" : "Import from Excel"}
              </button>
            )}
            <button
              className={styles.importBtn}
              onClick={() => verifyRef.current?.click()}
              disabled={verifying}
            >
              <ShieldCheck size={14} />
              {verifying ? "Checking…" : "Verify signature"}
            </button>
          </div>

          {/* Signature check result (BUGS.md #28) */}
          {verification && (
            <div
              className={`${styles.verifyBox} ${styles[`verify_${verification.status}`] ?? ""}`}
              data-testid="verify-result"
              data-status={verification.status}
            >
              <div className={styles.verifyHeadline}>
                {verification.status === "valid" && "✓ Signature valid"}
                {verification.status === "results-modified" && "⚠ Results were changed"}
                {verification.status === "invalid" && "✕ Signature invalid"}
                {verification.status === "unsigned" && "• Not signed"}
              </div>
              <div className={styles.verifyMessage}>{verification.message}</div>
              {verification.exportedBy && (
                <div className={styles.verifyMeta}>
                  Exported by <strong>{verification.exportedBy}</strong>
                  {verification.exportedAt ? ` on ${verification.exportedAt}` : ""}
                </div>
              )}
              {verification.finalizedBy && (
                <div className={styles.verifyMeta}>
                  Final results — race closed by{" "}
                  <strong>{verification.finalizedBy}</strong>
                  {verification.finalizedAt
                    ? ` on ${new Date(verification.finalizedAt).toLocaleString()}`
                    : ""}
                </div>
              )}
            </div>
          )}
        </div>
        <input
          ref={importRef}
          type="file"
          accept=".xlsx,.xls"
          style={{ display: "none" }}
          onChange={handleImportFile}
        />
        <input
          ref={verifyRef}
          type="file"
          accept=".xlsx,.xls"
          style={{ display: "none" }}
          onChange={handleVerifyFile}
        />
      </div>

      {/* ── Audit Log — only for races run from here, not downloaded view-only copies ── */}
      {!race.viewOnly && (
        <div className={styles.dataSection}>
          <div className={styles.dataSectionTitle}>Audit</div>
          <div className={styles.dataBody}>
            <div className={styles.dataText}>
              <MoreText lead="Who did what on this race." testId="audit-more">
                A local, read-only record of who did what on this race — race edits,
                imports/exports, and more.
              </MoreText>
            </div>
            <div className={styles.dataButtons}>
              <button className={styles.importBtn} onClick={() => setShowAuditLog(true)}>
                <ScrollText size={14} />
                View Log
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Finish Race ──────────────────────────────────────────────────
          The footer action, deliberately placed after everything else: it is
          the last thing you do to a race. Hidden on a downloaded view-only
          copy — you can't close someone else's event. */}
      {!race.viewOnly && !finalized && mayFinish && (
        <div className={styles.finishZone}>
          <div className={styles.finishTitle}>
            <Flag size={15} /> Finish Race
          </div>
          <div className={styles.finishBody}>
            <div className={styles.finishText}>
              <MoreText lead="Closes the race. Can’t be undone." testId="finish-race-more">
                Publishes the final classification. Every rider gets their final placing
                and total time, all categories are closed, and the race becomes read-only
                and signed — no live timing, imports or edits afterwards.
              </MoreText>
            </div>
            <button
              className={styles.finishBtn}
              onClick={() => setShowFinishRace(true)}
              data-testid="finish-race-btn"
            >
              <CheckeredFlag /> Finish Race
            </button>
          </div>
        </div>
      )}

      {/* ── Finalization certificate ── */}
      {finalized && (
        <div
          className={styles.certificate}
          data-testid="race-certificate"
          data-check={finalCheck ?? "checking"}
        >
          <div className={styles.certTitle}>
            <Lock size={15} /> Final Results
          </div>
          <div className={styles.certBody}>
            <div className={styles.certRow}>
              <span className={styles.certLabel}>Closed by</span>
              <span className={styles.certValue}>{finalized.by}</span>
            </div>
            <div className={styles.certRow}>
              <span className={styles.certLabel}>Closed at</span>
              <span className={styles.certValue}>
                {new Date(finalized.at).toLocaleString()}
              </span>
            </div>
            <div className={styles.certRow}>
              <span className={styles.certLabel}>Results</span>
              <span className={styles.certValue}>
                {finalized.riderCount} riders · {finalized.categoryCount} categories
              </span>
            </div>
            <div className={styles.certRow}>
              <span className={styles.certLabel}>Signature</span>
              <span className={styles.certToken} title={finalized.token}>
                {finalized.algo} · {shortToken(finalized.token)}
              </span>
            </div>

            {/* Live re-check against the riders currently stored. */}
            {finalCheck === "valid" && (
              <div className={styles.certOk}>
                ✓ Verified — the stored results still match this signature.
              </div>
            )}
            {finalCheck === "results-modified" && (
              <div className={styles.certBad}>
                ⚠ The signature is authentic, but the results stored on this device no
                longer match it. Treat the exported file, not this copy, as the record.
              </div>
            )}
            {finalCheck === "invalid" && (
              <div className={styles.certBad}>
                ✕ This finalization record does not verify against itself. It was not
                produced by finishing the race here.
              </div>
            )}
          </div>
        </div>
      )}

      {onDeleteRace && (
        race.viewOnly ? (
          /* Downloaded, view-only race: light one-tap remove — it's a disposable
             read-only copy you can re-download, so no heavy confirm (BUGS.md #8). */
          <div className={styles.viewOnlyZone}>
            <div className={styles.viewOnlyText}>
              <MoreText lead="A downloaded copy, to view results." testId="view-only-more">
                This is a downloaded race, kept only to view results. Removing it
                deletes the local copy — you can download it again anytime.
              </MoreText>
            </div>
            <button
              className={styles.removeDownloadBtn}
              onClick={async () => {
                AuditLogService.log({
                  race,
                  action: "DELETE_RACE",
                  screen: "Info",
                  entityType: "race",
                  entityId: race.uuid,
                  before: { id: race.uuid, name: race.name, raceId: race.raceId },
                  details: { viewOnly: true },
                });
                await onDeleteRace();
              }}
            >
              <Trash2 size={14} aria-hidden="true" /> Remove downloaded race
            </button>
          </div>
        ) : (
          <div className={styles.dangerZone}>
            <div className={styles.dangerTitle}>Danger Zone</div>
            <div className={styles.dangerBody}>
              <div className={styles.dangerText}>
                {deletesAll ? (
                  <MoreText lead="Deletes the race. Can’t be undone." testId="delete-race-more">
                    Permanently delete this race, all its riders, and all categories. This cannot be undone.
                  </MoreText>
                ) : (
                  <MoreText lead="Removes the race from your list." testId="delete-race-more">
                    Removes this race from your list only; everyone else keeps it.
                  </MoreText>
                )}
              </div>
              <button className={styles.deleteRaceBtn} onClick={() => setShowDeleteRace(true)}>
                <Trash2 size={14} aria-hidden="true" /> {deletesAll ? "Delete Race" : "Remove Race"}
              </button>
            </div>
          </div>
        )
      )}
      </div>

      {showExportModal && (
        <ExportCategoriesModal
          categories={raceCats}
          riders={raceRiders}
          onConfirm={handleExportConfirm}
          onCancel={() => setShowExportModal(false)}
        />
      )}

      {pendingImport && (
        <MergeImportModal
          fileRaceName={pendingImport.raceName}
          fileFinalized={Boolean(pendingImport.finalized)}
          fileCategories={pendingImport.categories}
          fileRiders={pendingImport.riders}
          localCategories={raceCats}
          localRiders={raceRiders}
          onConfirm={handleImportConfirm}
          onCancel={() => { if (!importing) setPendingImport(null); }}
        />
      )}

      {showDeleteRace && onDeleteRace && (
        <DeleteConfirmModal
          title={deletesAll ? `Delete "${race.name}"` : `Remove "${race.name}"?`}
          description={deletesAll
            ? "This will permanently delete the race and all associated riders, categories, and data. This cannot be undone."
            : "Removes the race from your list."}
          {...(deletesAll ? {} : { requireTyping: false, confirmLabel: "Remove", busyLabel: "Removing…" })}
          onConfirm={async () => {
            AuditLogService.log({
              race,
              action: "DELETE_RACE",
              screen: "Info",
              entityType: "race",
              entityId: race.uuid,
              before: { id: race.uuid, name: race.name, raceId: race.raceId },
            });
            await onDeleteRace();
            setShowDeleteRace(false);
          }}
          onCancel={() => setShowDeleteRace(false)}
        />
      )}

      {showAuditLog && (
        <AuditLogViewer race={race} onClose={() => setShowAuditLog(false)} />
      )}

      {showFinishRace && (
        <FinishRaceModal
          raceName={race.name}
          riders={raceRiders}
          categories={raceCats}
          onConfirm={handleFinishRace}
          onCancel={() => setShowFinishRace(false)}
        />
      )}
    </div>
  );
};

const Row: React.FC<{ icon: string; label: string; value: string }> = ({ icon, label, value }) => (
  <div className={styles.row}>
    <img src={icon} alt="" width={16} height={16} className={styles.rowIcon} />
    <span className={styles.rowLabel}>{label}</span>
    <span className={styles.rowValue}>{value || "—"}</span>
  </div>
);

/** One labelled value in an Info card; empty shows "—" (never hidden). */
const InfoItem: React.FC<{ icon: React.ReactNode; label: string; value?: string | null; href?: string; external?: boolean }> = ({
  icon, label, value, href, external,
}) => (
  <div className={styles.evItem}>
    <span className={styles.evItemIcon}>{icon}</span>
    <span className={styles.evItemLabel}>{label}</span>
    {value ? (
      href ? (
        <a className={styles.evItemValue} href={href} dir="auto" {...(external ? { target: "_blank", rel: "noopener noreferrer" } : {})}>
          {value}
        </a>
      ) : (
        <span className={styles.evItemValue} dir="auto">{value}</span>
      )
    ) : (
      <span className={`${styles.evItemValue} ${styles.evItemEmpty}`}>—</span>
    )}
  </div>
);

const FormRow: React.FC<{ label: string; children: React.ReactNode }> = ({ label, children }) => (
  <div className={styles.formRow}>
    <span className={styles.formLabel}>{label}</span>
    <div className={styles.formField}>{children}</div>
  </div>
);

export default Info;

/** Chequered finish flag for the Finish Race button (lucide has no chequered one). */
function CheckeredFlag() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true" className={styles.checkered}>
      <path d="M4 22V3" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
      <rect x="5" y="3" width="16" height="11" rx="1" fill="#fff" />
      <g fill="#111">
        <rect x="5" y="3" width="4" height="3.67" /><rect x="13" y="3" width="4" height="3.67" />
        <rect x="9" y="6.67" width="4" height="3.67" /><rect x="17" y="6.67" width="4" height="3.67" />
        <rect x="5" y="10.33" width="4" height="3.67" /><rect x="13" y="10.33" width="4" height="3.67" />
      </g>
    </svg>
  );
}
