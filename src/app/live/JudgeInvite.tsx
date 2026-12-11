/**
 * Team → Invite judges: one secret, expiring, revocable link (/invite/<secret>). Opening it needs
 * sign-in and an explicit Accept; the judge joins THIS race as a viewer (the server enforces it)
 * and appears in the table, where the creator or an admin gives them roles.
 * Kept apart from the public results link (PublicShareButton): this one adds a member.
 */
import React, { useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "react-toastify";
import { Copy, Link2, Loader2, Share2 } from "lucide-react";
import { team } from "@/services/live/liveClient";
import useRaceStore from "@/stores/racesStore";
import styles from "./live.module.css";

const LINK_DAYS = 7;
const LINK_USES = 50;

export default function JudgeInvite({ raceUuid }: { raceUuid: string }) {
  const { t } = useTranslation();
  const raceName = useRaceStore((s) => s.races.find((r) => r.uuid === raceUuid)?.name) ?? "";
  const [link, setLink] = useState<{ id: string; url: string; qrSvg: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fail = (e: unknown) => setError(e instanceof Error ? e.message : String(e));

  const create = async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await team.invite(raceUuid, { link: true, maxUses: LINK_USES, roles: ["viewer"], expiresInDays: LINK_DAYS, sendEmail: false });
      const inv = r.invitations[0];
      if (!inv) throw new Error("The server did not return a link");
      setLink({ id: inv.id, url: inv.url, qrSvg: inv.qrSvg });
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  };

  const text = t("teamUi.shareText", 'Judge "{{race}}" with me on Commissaire:', { race: raceName });
  const share = async () => {
    if (!link) return;
    if (navigator.share) {
      try {
        await navigator.share({ title: raceName, text, url: link.url });
        return;
      } catch (e) {
        if ((e as Error)?.name === "AbortError") return;
      }
    }
    window.open(`https://wa.me/?text=${encodeURIComponent(`${text} ${link.url}`)}`, "_blank", "noopener");
  };
  const copy = async () => {
    if (!link) return;
    try {
      await navigator.clipboard.writeText(link.url);
      toast.success(t("teamUi.copied", "Link copied"));
    } catch {
      (document.getElementById("judge-link-url") as HTMLInputElement | null)?.select();
    }
  };
  const stop = async () => {
    if (!link) return;
    try {
      await team.revokeInvitation(raceUuid, link.id);
      setLink(null);
      toast.success(t("teamUi.stopped", "Link stopped"));
    } catch (e) {
      fail(e);
    }
  };

  return (
    <div className={styles.card}>
      <h2 className={styles.subtitle}>{t("teamUi.invite", "Invite judges")}</h2>
      <p className={styles.muted}>{t("teamUi.inviteHelp", "Send this link (e.g. on WhatsApp). Judges sign in, join as viewers and appear below; then tick their roles.")}</p>
      {error && <p className={styles.error} role="alert" dir="auto">{error}</p>}
      {!link ? (
        <button type="button" className={styles.button} onClick={() => void create()} disabled={busy} data-testid="judge-link-create">
          {busy ? <Loader2 size={16} aria-hidden="true" /> : <Link2 size={16} aria-hidden="true" />} {t("teamUi.createLink", "Create judge link")}
        </button>
      ) : (
        <>
          <input id="judge-link-url" className={styles.input} dir="ltr" readOnly value={link.url} onFocus={(e) => e.currentTarget.select()} data-testid="judge-link-url" />
          <div className={styles.row}>
            <button type="button" className={styles.button} onClick={() => void share()} data-testid="judge-link-share">
              <Share2 size={16} aria-hidden="true" /> {t("teamUi.share", "Share")}
            </button>
            <button type="button" className={styles.secondary} onClick={() => void copy()} data-testid="judge-link-copy">
              <Copy size={16} aria-hidden="true" /> {t("teamUi.copy", "Copy link")}
            </button>
            <button type="button" className={styles.secondary} onClick={() => void stop()} data-testid="judge-link-stop">
              {t("teamUi.stop", "Stop this link")}
            </button>
          </div>
          <div className={styles.qr} dangerouslySetInnerHTML={{ __html: link.qrSvg }} />
        </>
      )}
    </div>
  );
}
