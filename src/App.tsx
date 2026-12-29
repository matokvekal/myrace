import React, { useEffect, Suspense, lazy } from "react";
import { Routes, Route, Navigate } from "react-router-dom";
import "./app/i18n/i18n";
import LandingPage from "./app/page";
import Loader from "./app/components/Loader";
import { InstallPrompt } from "./app/components/pwa/InstallPrompt";
import { UpdatePrompt } from "./app/components/pwa/UpdatePrompt";
import { isCloudConfigured } from "./app/services/cloud/cloudConfig";
import { initAnalytics } from "./app/services/analytics/analyticsClient";
import AccountOnly from "./app/live/AccountOnly";
import DesignLayer from "./app/components/design/DesignLayer";
import { pluginRoutes } from "./app/plugins/routes";

// Route-level code splitting (BUGS.md #1). The landing page (`/`) stays eager as
// the first paint; every other screen — especially the heavy Race/Heat views that
// pull in the map, OCR and Excel paths — loads on demand so the initial chunk is
// small on a phone at the start line.
const LandingV2Page = lazy(() => import("./app/landingV2/page"));
const LoginPage = lazy(() => import("./app/login/page"));
const OtpPage = lazy(() => import("./app/otp/page"));
const LoginErrorPage = lazy(() => import("./app/loginerror/page"));
const MainPage = lazy(() => import("./app/main/page"));
const ContactPage = lazy(() => import("./app/contact/page"));
const TermsPage = lazy(() => import("./app/terms/page"));
const PrivacyPage = lazy(() => import("./app/privacy/page"));
const RacePage = lazy(() => import("./app/race/[id]/page"));
const HeatPage = lazy(() => import("./app/race/[id]/heat/[heatId]/page"));
const StandingPage = lazy(() => import("./app/race/[id]/standing/[heatId]/page"));
const ResultsPage = lazy(() => import("./app/race/[id]/results/ResultsPage"));
const BoardPage = lazy(() => import("./app/race/[id]/board/BoardPage"));
const TeamPage = lazy(() => import("./app/race/[id]/team/TeamPage"));
const ReportPage = lazy(() => import("./app/race/[id]/report/ReportPage"));
const VisionPage = lazy(() => import("./app/vision/VisionPage")); // VISION beta: judge-only; the server answers "not available" to everyone else
// Loaded on demand like the routes, so the IndexedDB helper stays out of the
// eager bundle. It reads the shared DB-health flag set by initIndexedDB().
const DbUpdateNotice = lazy(() =>
  import("./app/components/pwa/DbUpdateNotice").then((m) => ({ default: m.DbUpdateNotice }))
);
// The one toast host (Story 1.4). Loaded on demand so react-toastify and its CSS
// stay out of the eager bundle; toasts are only raised from lazily loaded screens.
const AppToasts = lazy(() => import("./app/components/toast/AppToasts"));
// Multi-user screens: only reachable when a Commissaire server is configured.
const LiveAccountPage = lazy(() => import("./app/live/AccountPage"));
const LiveInvitePage = lazy(() => import("./app/live/InvitePage"));
const TrialPage = lazy(() => import("./app/live/TrialPage"));
// Guests: one race, read-only, through its share link (Race Access Rules).
const SharePage = lazy(() => import("./app/share/SharePage"));
// TV Connect: the phone's camera lands here from a TV's QR code.
const TvPairPage = lazy(() => import("./app/live/TvPairPage"));
// Broadcast Studio (organizers): the server decides who gets in; off unless the API enables it.
const StudioPage = lazy(() => import("./app/studio/StudioPage"));
const AdminPage = lazy(() => import("./app/admin/AdminPage"));
const StudioPreviewFrame = lazy(() => import("./app/studio/PreviewFrame"));
const serverConfigured = !!import.meta.env.VITE_SERVER_URL;
const LegalGate = lazy(() => import("./app/live/LegalGate"));

function TvRedirect() {
  useEffect(() => window.location.replace(`${import.meta.env.BASE_URL}tv/index.html`), []);
  return null;
}

export default function App() {
  // Shared races (multi-user): the live client loads only when VITE_SERVER_URL is
  // set, so local-only use downloads none of it (AD-2).
  useEffect(() => {
    if (!serverConfigured) return;
    void import("./app/services/live/liveClient").then((m) => m.startLive());
  }, []);

  // Restore Supabase session + start the offline->online flush listener. Both
  // are no-ops when cloud is not configured, and the whole cloud module (incl.
  // the Supabase SDK) is dynamically imported so it stays out of the initial
  // bundle for the local-first path (BUGS.md #1).
  useEffect(() => {
    if (!isCloudConfigured()) return;
    let cancelled = false;
    (async () => {
      const [{ useCloudStore }, { attachOnlineListener }] = await Promise.all([
        import("./app/stores/cloudStore"),
        import("./app/services/cloud/cloudSync"),
      ]);
      if (cancelled) return;
      useCloudStore.getState().init();
      attachOnlineListener();
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // No-op when VITE_FIREBASE_* env vars aren't set; the Firebase SDK itself is
  // dynamically imported so it never lands in the eager bundle either way.
  useEffect(() => {
    initAnalytics();
  }, []);

  return (
    <>
      <DesignLayer />
      <Suspense fallback={<Loader logo />}>
        <Routes>
          <Route path="/" element={<LandingPage />} />
          <Route path="/landing2" element={<LandingV2Page />} />
          {/* One sign-in: the server account. Old /login links land there. */}
          <Route path="/login" element={serverConfigured ? <Navigate to="/account" replace /> : <LoginPage />} />
          <Route path="/otp" element={<OtpPage />} />
          <Route path="/loginerror" element={<LoginErrorPage />} />
          <Route path="/main" element={<AccountOnly><><MainPage />{serverConfigured && <LegalGate />}</></AccountOnly>} />
          <Route path="/admin" element={<AccountOnly><AdminPage /></AccountOnly>} />
          <Route path="/contact" element={<ContactPage />} />
          <Route path="/terms" element={<TermsPage />} />
          <Route path="/privacy" element={<PrivacyPage />} />
          <Route path="/race" element={<Navigate to="/main" replace />} />
          <Route path="/race/:id" element={<AccountOnly><RacePage /></AccountOnly>} />
          <Route path="/race/:id/heat/:heatId" element={<AccountOnly><HeatPage /></AccountOnly>} />
          <Route path="/race/:id/standing/:heatId" element={<AccountOnly><StandingPage /></AccountOnly>} />
          <Route path="/race/:id/results" element={<AccountOnly><ResultsPage /></AccountOnly>} />
          <Route path="/race/:id/board" element={<AccountOnly><BoardPage /></AccountOnly>} />
          {serverConfigured && <Route path="/race/:id/team" element={<AccountOnly><TeamPage /></AccountOnly>} />}
          <Route path="/race/:id/report" element={<AccountOnly><ReportPage /></AccountOnly>} />
          {serverConfigured && <Route path="/race/:id/vision" element={<AccountOnly><VisionPage /></AccountOnly>} />}
          {/* Drop-in plugins (plugins/*). Each screen checks its own permission; the server enforces it. */}
          {serverConfigured && pluginRoutes().map((r) => <Route key={r.path} path={r.path} element={<AccountOnly>{r.element}</AccountOnly>} />)}
          {serverConfigured && <Route path="/account" element={<LiveAccountPage />} />}
          {serverConfigured && <Route path="/invite/:token" element={<LiveInvitePage />} />}
          {/* Quick Trial Access: a new judge opens the race with no account (no AccountOnly on purpose). */}
          {serverConfigured && <Route path="/trial/:token" element={<TrialPage />} />}
          {serverConfigured && <Route path="/share/:token" element={<SharePage />} />}
          {/* commissaire.us/tv is the standalone public/tv/index.html; this catches /TV and hosts that
              answer /tv with the app. */}
          <Route path="/tv" element={<TvRedirect />} />
          {serverConfigured && <Route path="/tv/pair" element={<TvPairPage />} />}
          {serverConfigured && <Route path="/studio/*" element={<AccountOnly><StudioPage /></AccountOnly>} />}
          {/* The planner's TV preview (an iframe): it only draws what the planner posts to it. */}
          {serverConfigured && <Route path="/studio-preview" element={<StudioPreviewFrame />} />}
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </Suspense>
      <InstallPrompt />
      <UpdatePrompt />
      <Suspense fallback={null}>
        <DbUpdateNotice />
        <AppToasts />
      </Suspense>
    </>
  );
}
