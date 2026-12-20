import React, { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import type { CategoryProps, RaceProps, RiderProps } from "@/types/types";
import { shareLink, team, useLiveStore } from "@/services/live/liveClient";
import { isLiveRace } from "@/services/live/liveBridge";
import { raceReadiness } from "./raceReadiness";
import styles from "./scheduleManage.module.css";

const MARK = { ok: "✓", warn: "!", info: "i" } as const;

/** Compact modal: the list from `raceReadiness`, plus the two facts that need the server (judges, published). */
export default function ReadinessCheck({ raceUuid, race, categories, riders, onClose }: { raceUuid: string; race: RaceProps | undefined; categories: CategoryProps[]; riders: RiderProps[]; onClose: () => void }) {
  const { t } = useTranslation();
  const shared = isLiveRace(raceUuid);
  const sync = useLiveStore((s) => s.sync[raceUuid]);
  const online = useLiveStore((s) => s.online && s.socketConnected);
  const [judges, setJudges] = useState<number | null>(null);
  const [published, setPublished] = useState<boolean | null>(null);
  useEffect(() => {
    if (!shared) return;
    // Unknown (offline, no right to see) just leaves the item out.
    team.members(raceUuid).then((m) => setJudges(Math.max(0, m.members.length - 1))).catch(() => undefined);
    shareLink(raceUuid).then((i) => setPublished(i.published)).catch(() => undefined);
  }, [raceUuid, shared]);
  const items = raceReadiness({ race, categories, riders, raceUuid, shared, judges, published, online, pending: sync?.pending ?? 0, notApplied: sync?.notApplied.length ?? 0 });
  return createPortal(
    <div className={styles.readyBackdrop} onClick={onClose}>
      <div className={styles.ready} role="dialog" aria-label={t("scheduleManage.readiness", "Race Readiness")} data-testid="readiness" onClick={(e) => e.stopPropagation()}>
        <div className={styles.readyHead}>
          <strong>{t("scheduleManage.readiness", "Race Readiness")}</strong>
          <button type="button" className={styles.readyClose} onClick={onClose} aria-label={t("live.close", "Close")}>×</button>
        </div>
        <ul className={styles.readyList}>
          {items.map((i) => (
            <li key={i.key} data-level={i.level} data-testid={`readiness-${i.key}`}>
              <span className={styles.readyMark} aria-hidden="true">{MARK[i.level]}</span>
              <span dir="auto">{i.text}</span>
            </li>
          ))}
        </ul>
      </div>
    </div>,
    document.body,
  );
}
