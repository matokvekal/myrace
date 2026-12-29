/**
 * Schedule's one entry to race management: a single header button, so the timeline stays clean.
 * It only links to screens that exist, and lists what this user may open. Approve Results stays on
 * Results: it applies after Finish Race, when there is no Schedule screen.
 */
import React, { Suspense, lazy, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { ClipboardList, FileText, QrCode, ListChecks, Settings2, Trophy, ScanQrCode, UserRound, Users, Plug } from "lucide-react";
import type { CategoryProps } from "@/types/types";
import { useDataStore } from "@/stores/appStore";
import useUIStore from "@/stores/uiStore";
import useRiderStore from "@/stores/ridersStore";
import useCategoryStore from "@/stores/categoryStore";
import useRaceStore from "@/stores/racesStore";
import { useCheckInChanges, type CheckInChange } from "@/stores/checkInChangesStore";
import { canViewScreen, isJudgeOnly, isLiveRace, readLiveAccess } from "@/services/live/liveBridge";
import { canForRace } from "@/services/cloud/permissions";
import { withoutIgnoredRiders } from "@/utils/ignoredWaves";
import { useModeItems } from "../../components/raceSidebar/RaceSidebar";
import { useRaceModeNav } from "../../components/raceSidebar/useRaceModeNav";
import { buildSchedule, DEFAULT_WAVE_GAP_MINUTES } from "../schedule/Schedule";
import CheckInChanges from "./CheckInChanges";
import PrivateTag, { privateClass } from "../../../components/private/PrivateTag";
import { usePluginEntries } from "../../../plugins/menu";
import { Link } from "react-router-dom";
import ReadinessCheck from "./ReadinessCheck";
import { useTvEnabled } from "../../../live/tvConnect";
import { printRaceQr } from "../../../live/printRaceQr";
import styles from "./scheduleManage.module.css";

const ConnectTv = lazy(() => import("../../../live/ConnectTv"));

const NO_CHANGES: CheckInChange[] = [];

const ScheduleManage: React.FC<{ raceUuid: string; categories: CategoryProps[] }> = ({ raceUuid, categories }) => {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [report, setReport] = useState(false);
  const [tv, setTv] = useState(false);
  const [ready, setReady] = useState(false);
  const [qrError, setQrError] = useState("");
  const tvEnabled = useTvEnabled();
  // Drop-in plugins (LIVE's plugin menu has the same entries; here they are reachable before the start).
  const pluginEntries = usePluginEntries(raceUuid);
  const { go } = useRaceModeNav();
  // The race menu's own list decides what exists for this user (Team, Results, Report).
  const modes = useModeItems();
  const setActiveTab = useDataStore((s) => s.setActiveTab);
  const setRaceModeRace = useUIStore((s) => s.setRaceModeRace);
  const selectedWave = useUIStore((s) => s.selectedWave);
  const race = useRaceStore((s) => s.races.find((r) => r.uuid === raceUuid));
  const changes = useCheckInChanges((s) => (s.raceUuid === raceUuid ? s.changes : NO_CHANGES));
  const storeRiders = useRiderStore((s) => s.riders);
  const storeCategories = useCategoryStore((s) => s.categories);
  const riders = useMemo(
    () => withoutIgnoredRiders(storeRiders, storeCategories).filter((r) => r.raceUuid === raceUuid),
    [storeRiders, storeCategories, raceUuid],
  );
  const schedule = useMemo(() => buildSchedule(categories, DEFAULT_WAVE_GAP_MINUTES), [categories]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  const mayReview = isLiveRace(raceUuid) ? !!readLiveAccess(raceUuid)?.screens.checkin?.view : canForRace(raceUuid, "EDIT_RACE");
  // Connect to TV shows the public page: any member of a shared race; a local race's organizer uploads it first.
  const mayShowOnTv = isLiveRace(raceUuid) || (!race?.viewOnly && canForRace(raceUuid, "EDIT_RACE"));
  const mode = (key: "team" | "results" | "report", icon: React.ReactNode) =>
    modes.filter((m) => m.key === key).map((m) => ({ key, label: m.label, icon, run: () => go[key]() }));
  const items = [
    ...(!isJudgeOnly(raceUuid) && canViewScreen(raceUuid, "riders")
      ? [{ key: "riders", label: t("scheduleManage.riders", "Riders"), icon: <UserRound aria-hidden="true" />, run: () => { setActiveTab("riders"); setRaceModeRace(null); } }]
      : []),
    ...mode("team", <Users aria-hidden="true" />),
    // Create's race menu leaves Results out, but from Schedule it is always reachable.
    { key: "results", label: t("phase.results", "Results"), icon: <Trophy aria-hidden="true" />, run: () => go.results() },
    ...(mayReview && schedule.size > 0
      ? [{ key: "organizer", label: t("scheduleManage.organizer", "Organizer report"), icon: <ClipboardList aria-hidden="true" />, run: () => setReport(true) }]
      : []),
    ...mode("report", <FileText aria-hidden="true" />),
    { key: "readiness", label: t("scheduleManage.readiness", "Race Readiness"), icon: <ListChecks aria-hidden="true" />, run: () => setReady(true) },
    ...(isLiveRace(raceUuid) && !isJudgeOnly(raceUuid) && race
      ? [{
          key: "qr",
          label: t("scheduleManage.printQr", "Print Race QR"),
          icon: <QrCode aria-hidden="true" />,
          run: () => {
            setQrError("");
            printRaceQr(raceUuid, race.name, race.date).catch((e: Error) =>
              setQrError(e.message === "not_published" ? t("scheduleManage.qrNotPublished", "Publish the race first to print its QR.") : t("scheduleManage.qrFailed", "Could not create the QR. Check the connection.")),
            );
          },
        }]
      : []),
    ...(tvEnabled && mayShowOnTv
      ? [{ key: "tv", label: t("tvConnect.title", "Connect to TV"), icon: <ScanQrCode aria-hidden="true" />, run: () => setTv(true) }]
      : []),
  ];

  return (
    <div className={styles.wrap}>
      <button type="button" className={styles.button} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((v) => !v)} data-testid="schedule-manage">
        <Settings2 size={18} aria-hidden="true" />
        <span>{t("scheduleManage.button", "Manage")}</span>
      </button>
      {open && (
        <>
          <div className={styles.backdrop} onClick={() => setOpen(false)} />
          <div className={styles.menu} role="menu">
            {items.map((i) => (
              <button key={i.key} type="button" role="menuitem" className={styles.item} onClick={() => { setOpen(false); i.run(); }} data-testid={`schedule-manage-${i.key}`}>
                {i.icon}
                {i.label}
              </button>
            ))}
            {pluginEntries.map((e) => (
              <Link key={e.id} to={e.path} role="menuitem" className={`${styles.item} ${e.private ? privateClass : ""}`} data-testid={`schedule-manage-${e.id}`}>
                <Plug aria-hidden="true" />
                {e.name}
                {e.private && <PrivateTag />}
              </Link>
            ))}
          </div>
        </>
      )}
      {ready && <ReadinessCheck raceUuid={raceUuid} race={race} categories={categories} riders={riders} onClose={() => setReady(false)} />}
      {qrError && (
        <div role="alert" className={styles.item} onClick={() => setQrError("")} data-testid="schedule-manage-qr-error">
          {qrError}
        </div>
      )}
      {tv && race && (
        <Suspense fallback={null}>
          <ConnectTv raceUuid={raceUuid} raceName={race.name} onClose={() => setTv(false)} />
        </Suspense>
      )}
      {report && (
        <CheckInChanges
          wave={schedule.has(selectedWave) ? selectedWave : [...schedule.keys()][0]}
          startAllWaves
          raceName={race?.name ?? ""}
          changes={changes}
          schedule={schedule}
          riders={riders}
          onClose={() => setReport(false)}
        />
      )}
    </div>
  );
};

export default ScheduleManage;
