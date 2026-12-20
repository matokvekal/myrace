/**
 * Side menu behaviour shared by both appearances: open/close (focus, Escape), account, logout and install.
 * The state lives above the presentation, so switching appearance keeps the menu open.
 */
import { useState, useEffect, useRef } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { toast } from "react-toastify";
import { accountsEnabled, useLiveAccount } from "../../../live/useLiveAccount";
import { useStudioEntry } from "../../../studio/useStudioEntry";
import { usePwaInstall, isIos } from "@/components/pwa/usePwaInstall";
import { keepSimulatorOffline, openSimulator } from "../../../simulator/menuEntry";
import versionInfo from "../../../version.json";

export const MENU_BUTTON_ID = "main-menu-button";
/** Where side-menu feedback lands. */
export const FEEDBACK_EMAIL = "info@commissaire.us";

export type PrefSection = 'appearance' | 'liveCards' | 'startLayout' | 'language' | 'timing';

export function useSideMenu() {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [openSection, setOpenSection] = useState<PrefSection | null>(null);
  const closeBtnRef = useRef<HTMLButtonElement>(null);
  const navigate = useNavigate();
  const { pathname } = useLocation();
  // The Commissaire server account (/account) is the only sign-in.
  const { user, logout } = useLiveAccount();
  // Broadcast Studio: only for an account the server says has a Studio permission.
  const studioEntry = useStudioEntry(accountsEnabled && user && !user.trial ? user.id : null, drawerOpen);
  const { t } = useTranslation();
  const { hasNativePrompt, installed, promptInstall } = usePwaInstall();

  // The Training Simulator must also open with no signal.
  useEffect(() => {
    const timer = setTimeout(() => void keepSimulatorOffline(versionInfo.version), 4000);
    return () => clearTimeout(timer);
  }, []);

  const closeDrawer = () => {
    setDrawerOpen(false);
    document.getElementById(MENU_BUTTON_ID)?.focus();
  };

  // Keyboard: focus moves into the drawer on open, Escape closes it.
  useEffect(() => {
    if (!drawerOpen) return;
    closeBtnRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeDrawer();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [drawerOpen]);

  const handleLogout = async () => {
    setDrawerOpen(false);
    await logout();
    toast.info(t("nav.signedOut", "Signed out. Your races stay on this device."), { toastId: "signed-out" });
  };

  const handleInstall = async () => {
    if (hasNativePrompt) {
      await promptInstall();
    } else {
      // No native prompt (iOS, or the browser hasn't offered one):
      // tell the user where the browser keeps the install action.
      toast.info(
        isIos()
          ? "Tap the Share button, then “Add to Home Screen”."
          : "Open the browser menu (⋮) and choose “Install app” / “Add to Home screen”.",
        { autoClose: 8000 }
      );
    }
    setDrawerOpen(false);
  };

  const toggleSection = (s: PrefSection) =>
    setOpenSection(cur => (cur === s ? null : s));
  return {
    drawerOpen, setDrawerOpen, openSection, toggleSection, closeBtnRef, closeDrawer,
    navigate, pathname, user, studioEntry, handleLogout, installed, handleInstall, openSimulator,
  };
}

export type SideMenu = ReturnType<typeof useSideMenu>;
