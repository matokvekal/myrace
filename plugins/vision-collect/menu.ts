/** VISION COLLECT in the LIVE plugin menu and Schedule's Manage menu. Only for the authorised account and a synchronised race. */
import type { PluginEntry } from "../../src/app/plugins/menu";
import { readLinks } from "../../src/app/services/live/liveBridge";
import { useCollectAccess } from "./client/access";

export function useEntry(localRaceUuid: string): PluginEntry | null {
  const allowed = useCollectAccess();
  if (!allowed || !localRaceUuid || !readLinks()[localRaceUuid]) return null;
  return {
    id: "vision-collect",
    private: true,
    name: "VISION COLLECT",
    description: "Collect training pictures of rider crossings",
    path: `/race/${localRaceUuid}/vision-collect`,
  };
}
