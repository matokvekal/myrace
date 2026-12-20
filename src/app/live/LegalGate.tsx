/**
 * Renewed acceptance after a material change (and first acceptance after Google sign-up).
 * Mounted on My Races only, so it never appears on a race screen; "Later" closes it until the
 * app is opened again. Shows nothing unless the server has LEGAL_ACCEPTANCE_ENABLED.
 */
import React, { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { auth, useLiveStore } from "@/services/live/liveClient";
import { acceptLegal, legalLanguage, legalRequired } from "@/services/live/legal";
import type { LegalDocument } from "../../shared/legal/versions";
import LegalAcceptanceCheckbox from "./LegalAcceptanceCheckbox";
import modal from "./shareRace.module.css";
import live from "./live.module.css";
import styles from "./legal.module.css";

const LATER_KEY = "commissaire.legal.later";

export default function LegalGate() {
  const { t, i18n } = useTranslation();
  const user = useLiveStore((s) => s.user);
  const userId = user && !("trial" in user && user.trial) ? user.id : null;
  const [required, setRequired] = useState<LegalDocument[]>([]);
  const [checked, setChecked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);

  useEffect(() => {
    setRequired([]);
    setChecked(false);
    if (!userId || sessionStorage.getItem(LATER_KEY) === userId) return;
    let current = true;
    void legalRequired().then((r) => current && setRequired(r));
    return () => {
      current = false;
    };
  }, [userId]);

  if (!userId || !required.length) return null;

  const accept = async () => {
    setBusy(true);
    setError(false);
    try {
      await acceptLegal("renewal", legalLanguage(i18n?.language), required);
      setRequired([]);
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  };
  const later = () => {
    sessionStorage.setItem(LATER_KEY, userId);
    setRequired([]);
  };

  return (
    <div className={modal.overlay}>
      <div className={modal.modal} role="dialog" aria-modal="true" aria-labelledby="legal-gate-title" data-testid="legal-gate">
        <h3 id="legal-gate-title" className={modal.title}>{t("legal.title", "Terms and privacy")}</h3>
        <p dir="auto">{t("legal.intro", "Please read the current documents and accept them to continue.")}</p>
        <LegalAcceptanceCheckbox checked={checked} onChange={setChecked} />
        {error && <p className={styles.error} role="alert">{t("legal.failed", "Could not save. Check the connection and try again.")}</p>}
        <div className={styles.actions}>
          <button type="button" className={live.button} disabled={!checked || busy} onClick={() => void accept()} data-testid="legal-gate-accept">
            {t("legal.continue", "Accept and continue")}
          </button>
          <button type="button" className={live.link} onClick={later}>{t("legal.later", "Later")}</button>
          <button type="button" className={live.link} onClick={() => void auth.logout()}>{t("legal.signOut", "Sign out")}</button>
        </div>
      </div>
    </div>
  );
}
