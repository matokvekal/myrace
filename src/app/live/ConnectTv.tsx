/**
 * "Connect to TV" from the race screen. A race only on this device must be uploaded first; its
 * owner / admin is offered Publish (the same controls as the Info tab). Nothing happens by itself.
 */
import React, { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { shareLink, useLiveStore, type ShareInfo } from "@/services/live/liveClient";
import { isLiveRace, LIVE_ACCESS_EVENT, readLinks } from "@/services/live/liveBridge";
import { canManageSummary } from "../../shared/race/access";
import { PublicLink } from "./PublicLink";
import { UploadPrompt } from "./RaceServerAction";
import TvDialog from "./TvDialog";
import TvPairForm from "./TvPairForm";
import styles from "./connectTv.module.css";

export default function ConnectTv({ raceUuid, raceName, onClose }: { raceUuid: string; raceName: string; onClose: () => void }) {
  const { t } = useTranslation();
  const [info, setInfo] = useState<ShareInfo | null>(null);
  const [needsPublish, setNeedsPublish] = useState(false);
  const [, tick] = useState(0);
  const canManage = useLiveStore((s) => canManageSummary(s.access[raceUuid]));
  const linked = isLiveRace(raceUuid);
  const serverRaceUuid = linked ? readLinks()[raceUuid]?.serverRaceUuid : undefined;

  // Uploading from here links the race: draw the next step.
  useEffect(() => {
    const on = () => tick((n) => n + 1);
    window.addEventListener(LIVE_ACCESS_EVENT, on);
    return () => window.removeEventListener(LIVE_ACCESS_EVENT, on);
  }, []);
  useEffect(() => {
    if (!linked || !canManage) return;
    // Unreadable: show the form, the server has the last word.
    shareLink(raceUuid)
      .then((i) => {
        setInfo(i);
        setNeedsPublish(!i.published);
      })
      .catch(() => undefined);
  }, [linked, canManage, raceUuid]);

  return (
    <TvDialog raceName={raceName} onClose={onClose}>
      {!serverRaceUuid ? (
        <UploadPrompt raceUuid={raceUuid} onUploaded={() => tick((n) => n + 1)} />
      ) : needsPublish && info ? (
        <>
          <p className={styles.hint}>{t("tvConnect.publishFirst", "The TV shows the race's public page. Publish the race first.")}</p>
          <PublicLink raceUuid={raceUuid} raceName={raceName} embedded initial={info} onChange={(i) => { setInfo(i); setNeedsPublish(!i.published); }} />
        </>
      ) : (
        <TvPairForm raceId={serverRaceUuid} onClose={onClose} />
      )}
    </TvDialog>
  );
}
