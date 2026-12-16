import React from "react";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import styles from "./legal.module.css";

/** "I have read and accept the Terms and the Privacy Policy" — never pre-selected. */
export default function LegalAcceptanceCheckbox({ checked, onChange }: { checked: boolean; onChange: (v: boolean) => void }) {
  const { t } = useTranslation();
  return (
    <label className={styles.check}>
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} data-testid="legal-accept" />
      <span dir="auto">
        {t("legal.accept", "I have read and accept the")}{" "}
        <Link to="/terms" target="_blank">{t("legal.terms", "Terms of Use")}</Link>
        {" · "}
        <Link to="/privacy" target="_blank">{t("legal.privacy", "Privacy Policy")}</Link>
      </span>
    </label>
  );
}
