/**
 * /tv/pair?t=… — where the phone's own camera app lands after scanning a TV's QR code. It needs a
 * race context: the races the signed-in account manages, or the public race last opened in this
 * browser. With neither, it goes to the homepage.
 */
import React, { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, Navigate, useSearchParams } from "react-router-dom";
import { CheckCircle2, ScanQrCode } from "lucide-react";
import { myRaces } from "@/services/live/liveClient";
import { useHasSession } from "./sessionPresence";
import { pairTv, tvRaceContext } from "./tvConnect";
import styles from "./connectTv.module.css";

interface Choice {
  id: string;
  name: string;
  date?: string | null;
  published: boolean;
}

export default function TvPairPage() {
  const { t } = useTranslation();
  const token = useSearchParams()[0].get("t") ?? "";
  const signedIn = useHasSession();
  const [context] = useState(() => tvRaceContext());
  const [mine, setMine] = useState<Choice[] | null>(signedIn ? null : []);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);

  useEffect(() => {
    if (!signedIn) return;
    myRaces()
      // `published` is only sent for races this account may manage.
      .then((list) => setMine(list.filter((r) => r.published !== undefined).map((r) => ({ id: r.race.uuid!, name: r.race.name ?? "", date: r.race.date, published: !!r.published }))))
      .catch((e) => {
        setMine([]);
        setError(e instanceof Error ? e.message : String(e));
      });
  }, [signedIn]);

  if (!signedIn && !context) return <Navigate to="/" replace />;

  const viewed = context && !mine?.some((r) => r.id === context.raceUuid) ? [{ id: context.raceUuid, name: context.name, published: true }] : [];
  const races: Choice[] = [...viewed, ...(mine ?? [])];

  const connect = async (raceId: string) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await pairTv(raceId, { qr: token });
      setDone(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className={styles.page} data-testid="tv-pair-page">
      <h2>
        <ScanQrCode size={22} aria-hidden="true" /> {t("tvConnect.title", "Connect to TV")}
      </h2>
      {done ? (
        <p className={styles.success} role="status" data-testid="tv-connect-success">
          <CheckCircle2 size={20} aria-hidden="true" /> {t("tvConnect.success", "TV connected successfully.")}
        </p>
      ) : !token ? (
        <p className={styles.error} role="alert">{t("tvConnect.badLink", "This TV link is not complete. Scan the QR code again.")}</p>
      ) : (
        <>
          <p className={styles.hint}>{t("tvConnect.pick", "Choose the race to show on the TV.")}</p>
          {error && <p className={styles.error} role="alert" dir="auto">{error}</p>}
          {mine && !races.length && <p className={styles.hint}>{t("tvConnect.noRaces", "You have no race you can show on a TV.")}</p>}
          {races.map((r) => (
            <div key={r.id} className={styles.row}>
              <div className={styles.rowText} dir="auto">
                <strong>{r.name}</strong>
                <div className={styles.hint}>{r.published ? r.date : t("tvConnect.notPublished", "Not published")}</div>
              </div>
              <button type="button" className={styles.primary} disabled={!r.published || busy} onClick={() => void connect(r.id)} data-testid="tv-pick-race">
                {t("tvConnect.connect", "Connect TV")}
              </button>
            </div>
          ))}
        </>
      )}
      <Link to="/">{t("tvConnect.back", "COMMISSAIRE home")}</Link>
    </main>
  );
}
