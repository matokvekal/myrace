/** Connect a TV to one public race: scan its QR code (read on this phone) or type its code. */
import React, { useState } from "react";
import { useTranslation } from "react-i18next";
import { CheckCircle2, ScanQrCode } from "lucide-react";
import { pairTv } from "./tvConnect";
import TvQrScanner from "./TvQrScanner";
import styles from "./connectTv.module.css";

export default function TvPairForm({ raceId, onClose }: { raceId: string; onClose: () => void }) {
  const { t } = useTranslation();
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [scanning, setScanning] = useState(false);
  const [done, setDone] = useState(false);
  const canScan = typeof navigator !== "undefined" && !!navigator.mediaDevices?.getUserMedia;

  const connect = async (by: { code: string } | { qr: string }) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await pairTv(raceId, by);
      setDone(true);
      setCode("");
    } catch (e) {
      setError(e instanceof TypeError ? t("tvConnect.offline", "No connection to the server.") : e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  if (done) {
    return (
      <>
        <p className={styles.success} role="status" data-testid="tv-connect-success">
          <CheckCircle2 size={20} aria-hidden="true" /> {t("tvConnect.success", "TV connected successfully.")}
        </p>
        <div className={styles.actions}>
          <button type="button" className={styles.secondary} onClick={() => setDone(false)}>{t("tvConnect.another", "Connect another TV")}</button>
          <button type="button" className={styles.primary} onClick={onClose}>{t("tvConnect.close", "Done")}</button>
        </div>
      </>
    );
  }
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (code.length === 6) void connect({ code });
      }}
      className={styles.form}
    >
      <p className={styles.hint}>{t("tvConnect.open", "On the TV, open commissaire.us/tv")}</p>
      {canScan && !scanning && (
        <button type="button" className={styles.secondary} onClick={() => { setError(null); setScanning(true); }} data-testid="tv-scan">
          <ScanQrCode size={18} aria-hidden="true" /> {t("tvConnect.scan", "Scan QR Code")}
        </button>
      )}
      {scanning && (
        <TvQrScanner
          onToken={(qr) => { setScanning(false); void connect({ qr }); }}
          onError={() => { setScanning(false); setError(t("tvConnect.noCamera", "The camera could not be opened. Type the code instead.")); }}
        />
      )}
      <label className={styles.label}>
        {t("tvConnect.code", "Code shown on the TV")}
        <input
          className={styles.input}
          value={code}
          onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
          inputMode="numeric"
          autoComplete="off"
          placeholder="000000"
          data-testid="tv-code-input"
        />
      </label>
      {error && <p className={styles.error} role="alert" dir="auto">{error}</p>}
      <div className={styles.actions}>
        <button type="button" className={styles.secondary} onClick={onClose}>{t("tvConnect.cancel", "Cancel")}</button>
        <button type="submit" className={styles.primary} disabled={code.length !== 6 || busy} data-testid="tv-connect-submit">
          {t("tvConnect.connect", "Connect TV")}
        </button>
      </div>
    </form>
  );
}
