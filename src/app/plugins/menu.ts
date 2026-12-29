/**
 * Entries added by drop-in plugins (plugins/<name>/menu.ts) to the LIVE plugin menu and Schedule → Manage.
 * Each exports `useEntry(localRaceUuid)`: null when this user may not see it in this race. A future input source
 * (RFID and others) adds a folder here without changing those screens.
 */
export interface PluginEntry { id: string; name: string; description: string; path: string; private?: boolean }

const found = import.meta.glob<{ useEntry(localRaceUuid: string): PluginEntry | null }>("../../../plugins/*/menu.ts", { eager: true });
const hooks = Object.values(found).map((m) => m.useEntry);

export function usePluginEntries(localRaceUuid: string): PluginEntry[] {
  // The list is fixed at build time, so the hooks run in the same order on every render.
  // eslint-disable-next-line react-hooks/rules-of-hooks
  return hooks.map((useEntry) => useEntry(localRaceUuid)).filter((e): e is PluginEntry => !!e);
}
