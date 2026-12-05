/** Names shared by the simulator's shell and its sandboxed app. No imports: both load this first. */

/** Prefix of every storage name the simulator uses (localStorage, sessionStorage, IndexedDB). */
export const SIM_PREFIX = "sim:";

/** The simulator's private folder in the Origin Private File System. */
export const SIM_FILES_DIR = "simulator";

/** Session key (inside the sandbox prefix) with what the app frame should open. */
export const SIM_BOOT_KEY = `${SIM_PREFIX}boot`;

/**
 * Display preferences copied from the normal app when a simulator session starts, so training
 * looks like the judge's own app. Nothing else (no account, race or sync data) is ever read.
 */
export const PREFERENCE_KEYS = [
  "termsAcceptance",
  "commissaire.language",
  "commissaire.appearance.v1",
  "commissaire.liveCardsStyle.v1",
  "commissaire.checkinLayout.v1",
  "commissaire.startLayout.v1",
  "commissaire.checkinSort",
  "commissaire.keypadLayout",
  "commissaire.boardHold",
  "app-skin",
  "app-theme",
  "resultsVisibleFields",
  "boardVisibleFields",
] as const;
