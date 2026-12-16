/** The "Connect to TV" window: title, race name, content. Used by officials and spectators. */
import React, { useEffect } from "react";
import { useTranslation } from "react-i18next";
import { ScanQrCode, X } from "lucide-react";
import modal from "./shareRace.module.css";
import styles from "./connectTv.module.css";

export default function TvDialog({ raceName, onClose, children }: { raceName: string; onClose: () => void; children: React.ReactNode }) {
  const { t } = useTranslation();
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div className={modal.overlay} onClick={onClose}>
      <div className={modal.modal} role="dialog" aria-modal="true" aria-labelledby="tv-connect-title" onClick={(e) => e.stopPropagation()} data-testid="tv-connect">
        <button type="button" className={modal.close} onClick={onClose} aria-label={t("tvConnect.cancel", "Cancel")}>
          <X size={18} />
        </button>
        <h3 id="tv-connect-title" className={modal.title}>
          <ScanQrCode size={18} aria-hidden="true" /> {t("tvConnect.title", "Connect to TV")}
        </h3>
        <p className={styles.race} dir="auto">{raceName}</p>
        {children}
      </div>
    </div>
  );
}
