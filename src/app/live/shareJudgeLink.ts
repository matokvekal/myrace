/** Shares the race's judge link (same link, text and WhatsApp fallback as JudgeInvite) for one pending judge. */
import { team } from "@/services/live/liveClient";

const cache = new Map<string, string>();

export async function shareJudgeLink(raceUuid: string, raceName: string, text: string): Promise<"shared" | "cancelled"> {
  let url = cache.get(raceUuid);
  if (!url) {
    const r = await team.invite(raceUuid, { link: true, maxUses: 50, roles: ["viewer"], expiresInDays: 7, sendEmail: false });
    url = r.invitations[0]?.url;
    if (!url) throw new Error("The server did not return a link");
    cache.set(raceUuid, url);
  }
  if (navigator.share) {
    try {
      await navigator.share({ title: raceName, text, url });
      return "shared";
    } catch (e) {
      if ((e as Error)?.name === "AbortError") return "cancelled";
    }
  }
  window.open(`https://wa.me/?text=${encodeURIComponent(`${text} ${url}`)}`, "_blank", "noopener");
  return "shared";
}
