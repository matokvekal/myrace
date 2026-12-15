/**
 * CLASSIC header and side menu (the original design). Behaviour: useSideMenu; preferences: MenuPreferences.
 */
import BrandLogo from "../../components/brand/BrandLogo";
import styles from "../components/headerMain/headerMain.module.css";
import Images from "@/constants/Images";
import Button from "@/components/ui/Button";
import Version from "@/components/Version/Version";
import { accountsEnabled } from "../../live/useLiveAccount";
import { useTranslation } from "react-i18next";
import {
  Bike, Download, FileSpreadsheet, GraduationCap, House, LifeBuoy, LogIn, LogOut, Tv,
  Mail, Menu, MessageCircle, Smartphone, X,
} from "lucide-react";
// Relative: tsconfig only aliases specific "@/…" prefixes, and config isn't one.
import { VERSION } from "../../config/index";
import MenuPreferences from "../components/headerMain/MenuPreferences";
import { FEEDBACK_EMAIL, MENU_BUTTON_ID, type SideMenu } from "../components/headerMain/useSideMenu";

export default function ClassicHeader({ menu }: { menu: SideMenu }) {
  const { drawerOpen, setDrawerOpen, closeBtnRef, closeDrawer, navigate, pathname, user, studioEntry, handleLogout, installed, handleInstall, openSimulator } = menu;
  const { t } = useTranslation();

  return (
    <>
      <div className={styles.main}>
        <Button
          id={MENU_BUTTON_ID}
          variant="icon"
          size="md"
          iconOnly
          aria-label="Open menu"
          aria-expanded={drawerOpen}
          aria-controls="main-side-menu"
          onClick={() => setDrawerOpen(true)}
          className={styles.navIconBtn}
        >
          <Menu className={styles.navIcon} aria-hidden="true" />
        </Button>
        <div className={styles.head}>
          <BrandLogo kind="wordmark" small height={22} />
          <span className={styles.headSub}>focus the race not the paper</span>
        </div>
        <div className={styles.right}>
          <Button
            variant="icon"
            size="md"
            iconOnly
            aria-label="Messages"
            className={styles.msgBtn}
          >
            <MessageCircle className={styles.msgIcon} aria-hidden="true" />
          </Button>
          <img
            src={Images.user}
            alt="user"
            width={40}
            height={40}
            className={styles.user}
          />
        </div>
      </div>

      {/* Overlay */}
      {drawerOpen && (
        <div className={styles.overlay} onClick={closeDrawer} />
      )}

      {/* Drawer */}
      <aside
        id="main-side-menu"
        className={`${styles.drawer} ${drawerOpen ? styles.drawerOpen : ""}`}
        role="dialog"
        aria-modal="true"
        aria-label={t("nav.menu", "Menu")}
      >
        {/* 1 · Header */}
        <div className={styles.drawerHeader}>
          <div className={styles.drawerTitleContainer}>
            <div className={styles.drawerTitle}><BrandLogo kind="wordmark" small height={22} /></div>
            <div className={styles.drawerSlogan}>focus the race not the paper</div>
          </div>
          <button
            ref={closeBtnRef}
            type="button"
            aria-label="Close menu"
            onClick={closeDrawer}
            className={styles.closeBtn}
          >
            <X className={styles.closeIcon} aria-hidden="true" />
          </button>
        </div>

        <div className={styles.drawerScroll}>
          {/* 2 · Account — exactly one action: sign in for guests, sign out otherwise */}
          <div className={`${styles.account} ${user ? "" : styles.accountGuest}`}>
            <img src={Images.user} alt="" className={styles.avatarImg} />
            <div className={styles.accountText}>
              <div className={styles.avatarName} dir="auto">
                {user ? user.name : t("nav.guest", "Guest")}
              </div>
              <div className={styles.avatarSub} dir="auto">
                {user?.trial
                  ? t("trial.badge", "Trial judge · until {{until}}", { until: new Date(user.trial.expiresAt).toLocaleString([], { weekday: "short", hour: "2-digit", minute: "2-digit" }) })
                  : user ? (user.email || t("nav.signedIn", "Signed in")) : t("nav.notSignedIn", "Not signed in")}
              </div>
            </div>
          </div>
          {/* Signed in: Logout stays with the account. Guests sign in from the footer. */}
          {user && (
            <div className={styles.accountActions}>
              <button type="button" className={styles.accountAction} data-testid="menu-logout" onClick={() => void handleLogout()}>
                <LogOut aria-hidden="true" />
                <span>{t("nav.logout", "Logout")}</span>
              </button>
            </div>
          )}

          {/* 3 · Main navigation */}
          <nav className={styles.drawerNav} aria-label={t("nav.mainNav", "Main")}>
            <button
              type="button"
              className={styles.navItem}
              aria-current={pathname === "/" ? "page" : undefined}
              onClick={() => {
                setDrawerOpen(false);
                navigate("/");
              }}
              data-testid="nav-home"
            >
              <House className={styles.navItemIcon} aria-hidden="true" />
              <span>{t("nav.home", "Home")}</span>
            </button>
            <button
              type="button"
              className={styles.navItem}
              aria-current={pathname.replace(/\/+$/, "") === "/main" ? "page" : undefined}
              onClick={() => {
                setDrawerOpen(false);
                navigate("/main");
              }}
            >
              <Bike className={styles.navItemIcon} aria-hidden="true" />
              <span>{t("nav.myRaces", "My Races")}</span>
            </button>
            <button type="button" className={styles.navItem} onClick={openSimulator} data-testid="nav-simulator">
              <GraduationCap className={styles.navItemIcon} aria-hidden="true" />
              <span>{t("nav.simulator", "Open Simulator")}</span>
            </button>
            {studioEntry && (
              <button
                type="button"
                className={styles.navItem}
                onClick={() => {
                  setDrawerOpen(false);
                  navigate("/studio");
                }}
                data-testid="nav-studio"
              >
                <Tv className={styles.navItemIcon} aria-hidden="true" />
                <span>{t("nav.studio", "Broadcast Studio")}</span>
              </button>
            )}
            {/* Downloadable Excel start-list template — fill in your riders, then
                import it. Served from public/ so it must go through BASE_URL. */}
            <a
              className={styles.navItem}
              href={`${import.meta.env.BASE_URL}start-list-template.xlsx`}
              download="start-list-template.xlsx"
              onClick={() => setDrawerOpen(false)}
            >
              <FileSpreadsheet className={styles.navItemIcon} aria-hidden="true" />
              <span>{t("nav.downloadTemplate", "Download start-list template")}</span>
            </a>
            <button
              type="button"
              className={styles.navItem}
              onClick={() => {
                setDrawerOpen(false);
                navigate("/contact");
              }}
            >
              <LifeBuoy className={styles.navItemIcon} aria-hidden="true" />
              <span>{t("nav.contactSupport", "Contact & Support")}</span>
            </button>
          </nav>


          {/* 4 · Preferences — collapsed by default, one open at a time */}
          <MenuPreferences menu={menu} styles={styles} />

          {/* 5 · Footer */}
          <div className={styles.drawerFooter}>
            {!installed && (
              <button type="button" className={styles.footerBtn} onClick={handleInstall}>
                <Smartphone aria-hidden="true" />
                <span>{t("nav.installApp", "Install app")}</span>
                <Download className={styles.footerBtnTrail} aria-hidden="true" />
              </button>
            )}
            {/* Sign in / register = the Commissaire server account (/account). No server, no accounts. */}
            {accountsEnabled && !user && (
              <button
                type="button"
                className={styles.footerBtn}
                data-testid="menu-login"
                onClick={() => {
                  setDrawerOpen(false);
                  navigate("/account");
                }}
              >
                <LogIn aria-hidden="true" />
                <span>{t("nav.registerLogin", "Register / Login")}</span>
              </button>
            )}
            <div className={styles.footerMeta}>
              {/* Direct line to the author — feedback goes to a person, not a form */}
              <a
                className={styles.feedbackLink}
                href={`mailto:${FEEDBACK_EMAIL}?subject=${encodeURIComponent(
                  `Commissaire ${VERSION} — feedback`
                )}`}
                title={t("nav.feedbackHint", "Comments? Bugs? Please write — every message is read.")}
              >
                <Mail aria-hidden="true" />
                <span>{FEEDBACK_EMAIL}</span>
              </a>
              <span className={styles.footerVersion}>
                <Version />
              </span>
            </div>
          </div>
        </div>
      </aside>
    </>
  );
}
