/**
 * MODERN header and side menu (Side Menu A). The menu offers exactly the app's existing entries; behaviour is
 * useSideMenu and the preferences are MenuPreferences, shared with Classic.
 */
import BrandLogo from "../../components/brand/BrandLogo";
import { useTranslation } from "react-i18next";
import { Bike, Download, FileSpreadsheet, GraduationCap, House, LifeBuoy, LogIn, LogOut, Mail, Menu, Plus, Smartphone, Tv, X } from "lucide-react";
import Images from "@/constants/Images";
import Version from "@/components/Version/Version";
import { accountsEnabled } from "../../live/useLiveAccount";
// Relative: tsconfig only aliases specific "@/…" prefixes, and config isn't one.
import { VERSION } from "../../config/index";
import MenuPreferences from "../components/headerMain/MenuPreferences";
import { FEEDBACK_EMAIL, MENU_BUTTON_ID, type SideMenu } from "../components/headerMain/useSideMenu";
import styles from "./menu.module.css";
import "./fonts";

const initials = (name: string) =>
  name.trim().split(/\s+/).slice(0, 2).map((w) => w[0]?.toUpperCase() ?? "").join("");

export default function ModernHeader({ menu, raceCount, onCreateRace }: { menu: SideMenu; raceCount: number; onCreateRace?: () => void }) {
  const { drawerOpen, setDrawerOpen, closeBtnRef, closeDrawer, navigate, pathname, user, studioEntry, handleLogout, installed, handleInstall, openSimulator } = menu;
  const { t } = useTranslation();
  const go = (to: string) => {
    setDrawerOpen(false);
    navigate(to);
  };
  const avatar = user ? (
    <span className={styles.initials} aria-hidden="true">{initials(user.name)}</span>
  ) : (
    <img className={styles.initials} src={Images.user} alt="" />
  );
  const subtitle = user?.trial
    ? t("trial.badge", "Trial judge · until {{until}}", { until: new Date(user.trial.expiresAt).toLocaleString([], { weekday: "short", hour: "2-digit", minute: "2-digit" }) })
    : user
      ? user.email || t("nav.signedIn", "Signed in")
      : t("nav.notSignedIn", "Not signed in");

  return (
    <>
      <header className={styles.header} data-testid="modern-header">
        <button id={MENU_BUTTON_ID} type="button" className={styles.round} aria-label="Open menu" aria-expanded={drawerOpen} aria-controls="main-side-menu" onClick={() => setDrawerOpen(true)}>
          <Menu aria-hidden="true" />
        </button>
        <div className={styles.brand}>
          <BrandLogo kind="wordmark" small height={20} />
          <span className={styles.sub}>{t("main.portalEvents", "Race Portal · {{count}} events", { count: raceCount })}</span>
        </div>
        {/* A trial judge can't create races (the server refuses too). */}
        {onCreateRace && !user?.trial && (
          <button type="button" className={styles.round} onClick={onCreateRace} aria-label={t("main.createNew", "Create new race")} data-testid="modern-add">
            <Plus aria-hidden="true" />
          </button>
        )}
        {avatar}
      </header>

      {drawerOpen && <div className={styles.overlay} onClick={closeDrawer} />}

      <aside id="main-side-menu" className={`${styles.drawer} ${drawerOpen ? styles.drawerOpen : ""}`} role="dialog" aria-modal="true" aria-label={t("nav.menu", "Menu")}>
        <div className={styles.drawerHeader}>
          {avatar}
          <div className={styles.who}>
            <div className={styles.name} dir="auto">{user ? user.name : t("nav.guest", "Guest")}</div>
            <div className={styles.mail} dir="auto">{subtitle}</div>
            <div className={styles.slogan}>focus the race not the paper</div>
          </div>
          <button ref={closeBtnRef} type="button" className={styles.round} aria-label="Close menu" onClick={closeDrawer}>
            <X aria-hidden="true" />
          </button>
        </div>

        <div className={styles.scroll}>
          <nav className={styles.nav} aria-label={t("nav.mainNav", "Main")}>
            <button type="button" className={styles.item} aria-current={pathname.replace(/\/+$/, "") === "/main" ? "page" : undefined} onClick={() => go("/main")}>
              <Bike aria-hidden="true" />
              <span>{t("nav.myRaces", "My Races")}</span>
            </button>
            <button type="button" className={styles.item} onClick={openSimulator} data-testid="nav-simulator">
              <GraduationCap aria-hidden="true" />
              <span>{t("nav.simulator", "Open Simulator")}</span>
            </button>
            {studioEntry && (
              <button type="button" className={styles.item} onClick={() => go("/studio")} data-testid="nav-studio">
                <Tv aria-hidden="true" />
                <span>{t("nav.studio", "Broadcast Studio")}</span>
              </button>
            )}
            <button type="button" className={styles.item} onClick={() => go("/")} data-testid="nav-home">
              <House aria-hidden="true" />
              <span>{t("nav.home", "Home")}</span>
            </button>
            <a className={styles.item} href={`${import.meta.env.BASE_URL}start-list-template.xlsx`} download="start-list-template.xlsx" onClick={() => setDrawerOpen(false)}>
              <FileSpreadsheet aria-hidden="true" />
              <span>{t("nav.downloadTemplate", "Download start-list template")}</span>
            </a>
            <button type="button" className={styles.item} onClick={() => go("/contact")}>
              <LifeBuoy aria-hidden="true" />
              <span>{t("nav.contactSupport", "Contact & Support")}</span>
            </button>
          </nav>

          <MenuPreferences menu={menu} styles={styles} />

          <div className={styles.footer}>
            {user && (
              <button type="button" className={styles.metal} data-testid="menu-logout" onClick={() => void handleLogout()}>
                <LogOut aria-hidden="true" />
                <span>{t("nav.logout", "Logout")}</span>
              </button>
            )}
            {!installed && (
              <button type="button" className={styles.metal} onClick={handleInstall}>
                <Smartphone aria-hidden="true" />
                <span>{t("nav.installApp", "Install app")}</span>
                <Download aria-hidden="true" />
              </button>
            )}
            {accountsEnabled && !user && (
              <button type="button" className={styles.metal} data-testid="menu-login" onClick={() => go("/account")}>
                <LogIn aria-hidden="true" />
                <span>{t("nav.registerLogin", "Register / Login")}</span>
              </button>
            )}
            <a className={styles.feedback} href={`mailto:${FEEDBACK_EMAIL}?subject=${encodeURIComponent(`Commissaire ${VERSION} — feedback`)}`} title={t("nav.feedbackHint", "Comments? Bugs? Please write — every message is read.")}>
              <Mail aria-hidden="true" />
              <span>{FEEDBACK_EMAIL}</span>
            </a>
            <span className={styles.version}><Version /></span>
          </div>
        </div>
      </aside>
    </>
  );
}
