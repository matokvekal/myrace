/**
 * RaceSidebar — the single mode navigation inside a race: Create · Race · Live ·
 * Results, then All Races. Same visual language as the main-page side menu.
 * A finished race has no Race or Live left, so those rows drop out.
 */
import React, { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { CalendarDays, ChevronDown, House, Flag, Radio, Timer, Trophy, X, LayoutDashboard, Users, FileText, Camera } from "lucide-react";
import RaceSetupSettings, { useRaceSetupSummary } from "@/components/raceSetup/RaceSetupSettings";
import LiveCardsStylePicker from "@/components/raceSetup/LiveCardsStylePicker";
import StartLayoutPicker from "@/components/raceSetup/StartLayoutPicker";
import { useAppearance } from "@/stores/appearanceStore";
import { useRaceModeNav, type RaceMode } from "./useRaceModeNav";
import { isJudgeOnly, readLiveAccess } from "@/services/live/liveBridge";
import PrivateTag, { privateClass } from "../../../components/private/PrivateTag";
import { useVisionAccess } from "../../../vision/useVisionAccess";
import { HEALTH_TEXT } from "../../../vision/health";
import styles from "./raceSidebar.module.css";

// Team (share the race, members, invitations) needs the Commissaire server.
const serverConfigured = !!import.meta.env.VITE_SERVER_URL;

const isViewerOnly = (raceUuid: string): boolean => {
  const a = readLiveAccess(raceUuid) as { isOwner: boolean; roles?: string[] } | null;
  return !!a && !a.isOwner && !!a.roles && a.roles.every((r) => r === "viewer");
};

export function useModeItems() {
  const { t } = useTranslation();
  const { finalized, mode, raceUuid } = useRaceModeNav();
  // VISION (private beta): only when the server says this user may use it in this race. Otherwise there is no entry at all.
  const vision = useVisionAccess(raceUuid);
  const all: { key: RaceMode; label: string; icon: React.ReactNode; badge?: React.ReactNode }[] = [
    { key: "setup", label: t("phase.setup", "Race"), icon: <Flag aria-hidden="true" /> },
    { key: "race", label: t("phase.race", "Schedule"), icon: <CalendarDays aria-hidden="true" /> },
    { key: "live", label: t("phase.live", "Live"), icon: <Radio aria-hidden="true" /> },
    { key: "results", label: t("phase.results", "Results"), icon: <Trophy aria-hidden="true" /> },
    { key: "board", label: t("phase.board", "Board"), icon: <LayoutDashboard aria-hidden="true" /> },
    ...(serverConfigured ? [{ key: "team" as const, label: t("live.teamTitle", "Team"), icon: <Users aria-hidden="true" /> }] : []),
    ...(vision.enabled ? [{ key: "vision" as const, label: "VISION", icon: <Camera aria-hidden="true" />, badge: <span data-testid="vision-health" data-health={vision.health} role="img" aria-label={HEALTH_TEXT[vision.health].label} title={HEALTH_TEXT[vision.health].label} style={{ marginInlineStart: 8, fontWeight: 700, color: vision.health === "green" ? "#16a34a" : vision.health === "amber" ? "#d97706" : "#dc2626" }}>{HEALTH_TEXT[vision.health].symbol}</span> }] : []),
    // Officials' reports; a viewer of a shared race has nothing to write there.
    ...(isViewerOnly(raceUuid) ? [] : [{ key: "report" as const, label: t("raceReport.menu", "Report"), icon: <FileText aria-hidden="true" /> }]),
  ];
  // A judge (member without Team access) works in Race / Live and sees Results / Board.
  // Judges keep Team: it shows their own role there, nothing to manage.
  if (isJudgeOnly(raceUuid)) return all.filter((i) => i.key !== "setup");
  if (finalized) return all.filter((i) => i.key === "setup" || i.key === "results" || i.key === "board" || i.key === "team" || i.key === "report");
  // Create has no results to show yet; Results stays reachable from Race / Live.
  return mode === "setup" ? all.filter((i) => i.key !== "results") : all;
}

const RaceSidebar: React.FC<{
  open: boolean;
  onClose: () => void;
  raceName?: string;
  raceDate?: string;
}> = ({ open, onClose, raceName, raceDate }) => {
  const { t } = useTranslation();
  const { mode, go, goAllRaces } = useRaceModeNav();
  const items = useModeItems();
  const closeRef = useRef<HTMLButtonElement>(null);
  const [setupOpen, setSetupOpen] = useState(false);
  const setupSummary = useRaceSetupSummary();
  const modern = useAppearance((s) => s.appearance) === "modern";

  // Keyboard: focus moves into the drawer on open, Escape closes it.
  useEffect(() => {
    if (!open) return;
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  return (
    <>
      {open && <div className={styles.overlay} onClick={onClose} />}
      <aside
        id="race-side-menu"
        className={`${styles.drawer} ${open ? styles.drawerOpen : ""}`}
        role="dialog"
        aria-modal="true"
        aria-label={t("raceNav.menu", "Race menu")}
      >
        <div className={styles.drawerHeader}>
          <div className={styles.drawerTitleBlock}>
            <div className={styles.drawerKicker}>{t("raceNav.kicker", "Race")}</div>
            <div className={styles.drawerTitle} dir="auto">{raceName || t("heat.defaultRaceName", "Race")}</div>
            {raceDate && <div className={styles.drawerSub} dir="auto">{raceDate}</div>}
          </div>
          <button
            ref={closeRef}
            type="button"
            className={styles.closeBtn}
            aria-label={t("raceNav.close", "Close race menu")}
            onClick={onClose}
          >
            <X aria-hidden="true" />
          </button>
        </div>

        <div className={styles.drawerScroll}>
        <nav className={styles.nav} aria-label={t("raceNav.modes", "Race modes")}>
          {/* Home: back to the main race list. Always first, on every race screen. */}
          <button
            type="button"
            className={styles.navItem}
            data-testid="race-nav-all"
            onClick={() => {
              onClose();
              goAllRaces();
            }}
          >
            <span className={styles.navIcon}><House aria-hidden="true" /></span>
            <span>{t("nav.myRaces", "My Races")}</span>
          </button>
          <div className={styles.navDivider} role="separator" />
          {items.map((it) => {
            const active = mode === it.key;
            return (
              <button
                key={it.key}
                type="button"
                className={`${styles.navItem} ${active ? styles.navItemActive : ""} ${it.key === "vision" ? privateClass : ""}`}
                aria-current={active ? "page" : undefined}
                data-testid={`race-nav-${it.key}`}
                onClick={() => {
                  go[it.key]();
                  onClose();
                }}
              >
                <span className={`${styles.navIcon} ${styles[`icon_${it.key}`]}`}>{it.icon}</span>
                <span>{it.label}</span>{(it as { badge?: React.ReactNode }).badge}
                {it.key === "vision" && <PrivateTag />}
              </button>
            );
          })}
        </nav>

        {/* Race Setup — the same panel as the main side menu's, so Live and
            every other race screen can retune it without leaving the race. */}
        <div className={styles.setup}>
          <button
            type="button"
            className={styles.setupHeader}
            aria-expanded={setupOpen}
            aria-controls="race-setup-body"
            onClick={() => setSetupOpen((o) => !o)}
            data-testid="race-nav-setup-settings"
          >
            <span className={styles.navIcon}><Timer aria-hidden="true" /></span>
            <span className={styles.setupTitle}>{t("prefs.timing", "Race Setup")}</span>
            {!setupOpen && <span className={styles.setupSummary}>{setupSummary}</span>}
            <ChevronDown className={`${styles.setupChevron} ${setupOpen ? styles.setupChevronOpen : ""}`} aria-hidden="true" />
          </button>
          {setupOpen && (
            <div id="race-setup-body" className={styles.setupBody} role="group" aria-label={t("prefs.timing", "Race Setup")}>
              <div className={styles.cardsStyle}>
                <span>{t("prefs.liveCardsStyle", "LIVE Cards Style")}</span>
                <LiveCardsStylePicker classes={{ group: styles.cardsStyleGroup, option: styles.cardsStyleOption }} />
              </div>
              {modern && (
                <div className={styles.cardsStyle}>
                  <span>{t("prefs.startLayout", "START Layout")}</span>
                  <StartLayoutPicker classes={{ group: styles.cardsStyleGroup, option: styles.cardsStyleOption }} />
                </div>
              )}
              <RaceSetupSettings />
            </div>
          )}
        </div>
        </div>
      </aside>
    </>
  );
};

export default RaceSidebar;
