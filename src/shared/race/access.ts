/**
 * Per-race access: who may see and change what (PRD FR-10/FR-11, AD-10, AD-20).
 *
 * Three independent dimensions, all per race:
 *  - Roles (`race_members.roles`): owner (the race's `ownerUserId`), admin,
 *    start, counter, checkin, results, approve, viewer. Several per member; they give defaults.
 *  - Screen permissions: view / create / update / delete per screen. The owner
 *    or an admin may override the role defaults per member.
 *  - Data scope: which waves (and, for counters, which categories) the member
 *    may see and act on.
 * Overrides and scope are stored in `race_members.permissions` (JSONB) as
 * `MemberPermissions`. The owner always has full access; it cannot be overridden.
 *
 * The Server enforces all of this on every request, Action and broadcast; the
 * app uses the same functions only to hide controls. Pure TypeScript.
 */
import { publicRiderName } from "./publicNames";
import type { RaceAction } from "./actions";
import { MEMBER_ROLES, type MemberRole } from "./roles";
import {
  type CategoryUuid,
  type RaceState,
  type SharedCategory,
  type SharedRace,
  type SharedRider,
} from "./state";

/** The race's screens, named after the app's tabs and screens. */
export const SCREENS = [
  "info", // race info, Finish Race
  "map", // course maps
  "schedule", // start times, waves
  "categories", // categories, laps, colours
  "riders", // rider list and details
  "results", // results and corrections
  "start", // Race → Grid: start / finish waves
  "checkin", // Race → Check-In
  "board", // Race → Board, standings
  "status", // Race → Status
  "live", // live lap screen: laps, undo, finish, DNF/DSQ, Jokers
  "team", // members, invitations, audit history
  "settings", // race settings
] as const;
export type Screen = (typeof SCREENS)[number];

export const OPERATIONS = ["view", "create", "update", "delete"] as const;
export type Operation = (typeof OPERATIONS)[number];
export type WriteOperation = Exclude<Operation, "view">;

export type ScreenAccess = Record<Operation, boolean>;
export type ScreenAccessOverride = Partial<ScreenAccess>;

/** Stored in `race_members.permissions` and `invitations.permissions`. */
export interface MemberPermissions {
  /** Per-screen overrides of the role defaults; unset operations keep the default. */
  screens?: Partial<Record<Screen, ScreenAccessOverride>>;
  /** Waves (heat numbers) the member may see and act on; unset = all waves. */
  waves?: number[];
  /** Categories a member may act on and see (FR-11); unset = all categories. */
  categories?: CategoryUuid[];
  /**
   * Set by migration 019 on judges who could already approve a category (counter / results): they keep
   * exactly that, never the race-wide approval. Gone as soon as their roles are saved from TEAM.
   */
  approveCategories?: boolean;
}

export interface EffectiveAccess {
  isOwner: boolean;
  screens: Record<Screen, ScreenAccess>;
  /** null = every wave. */
  waves: number[] | null;
  /** null = every category. */
  categories: CategoryUuid[] | null;
  /** 019: owner or admin — publish, Finish Race (a full wave/category scope is also needed). */
  manage?: boolean;
  /** 019: may approve a category's results (podium), in scope. */
  approveCategories?: boolean;
  /** 019: may give the race-wide APPROVE RESULTS (a full wave/category scope is also needed). */
  approveResults?: boolean;
  /** 020: may write race report entries: any working role, never a viewer. */
  report?: boolean;
}

const NONE: ScreenAccess = { view: false, create: false, update: false, delete: false };
const VIEW: ScreenAccess = { view: true, create: false, update: false, delete: false };
const FULL: ScreenAccess = { view: true, create: true, update: true, delete: true };
const ALL_SCREENS_EXCEPT_TEAM = SCREENS.filter((s) => s !== "team");

const screensWith = (base: ScreenAccess, list: readonly Screen[]): Partial<Record<Screen, ScreenAccess>> =>
  Object.fromEntries(list.map((s) => [s, base]));

/**
 * Role defaults (FR-10). Everyone sees the live race, boards and results; each
 * commissaire role adds write access to its own screens.
 */
export const ROLE_DEFAULTS: Readonly<Record<MemberRole, Partial<Record<Screen, ScreenAccess>>>> = {
  admin: screensWith(FULL, SCREENS),
  // 0.3.6: start runs waves only — start times / wave numbers (schedule) and race settings are
  // configuration (owner/admin). Exception: freezing a derived wave at Start (authorizeAction).
  start: {
    ...screensWith(VIEW, ALL_SCREENS_EXCEPT_TEAM),
    start: { view: true, create: false, update: true, delete: false },
  },
  // The finish judge: crossings, laps, finish (and Finish Wave, see authorizeAction). Results
  // corrections and approval are their own roles since 019.
  counter: {
    ...screensWith(VIEW, ALL_SCREENS_EXCEPT_TEAM),
    live: FULL,
  },
  // 0.3.6: rider management includes delete; the engine still refuses it after GO / with laps.
  checkin: {
    ...screensWith(VIEW, ALL_SCREENS_EXCEPT_TEAM),
    checkin: { view: true, create: false, update: true, delete: false },
    riders: { view: true, create: true, update: true, delete: true },
  },
  // Results judge (0.2): corrects lap counts and rider statuses (LapCountCorrection,
  // StatusCorrection accept results.update). No laps, starts, riders or finalize.
  results: {
    ...screensWith(VIEW, ALL_SCREENS_EXCEPT_TEAM),
    results: { view: true, create: false, update: true, delete: false },
  },
  // Approves results; changes nothing else (019).
  approve: screensWith(VIEW, ALL_SCREENS_EXCEPT_TEAM),
  viewer: screensWith(VIEW, ["live", "board", "status", "results", "map", "info"]),
};

export interface MemberAccessInput {
  isOwner: boolean;
  roles: readonly MemberRole[];
  permissions?: MemberPermissions | null;
}

/** A member's effective access: role defaults, then overrides, then scope. */
export function effectiveAccess({ isOwner, roles, permissions }: MemberAccessInput): EffectiveAccess {
  if (isOwner) {
    return { isOwner: true, screens: Object.fromEntries(SCREENS.map((s) => [s, { ...FULL }])) as Record<Screen, ScreenAccess>, waves: null, categories: null, manage: true, approveCategories: true, approveResults: true, report: true };
  }
  const screens = Object.fromEntries(SCREENS.map((s) => [s, { ...NONE }])) as Record<Screen, ScreenAccess>;
  for (const role of roles) {
    for (const [screen, access] of Object.entries(ROLE_DEFAULTS[role] ?? {}) as [Screen, ScreenAccess][]) {
      for (const op of OPERATIONS) screens[screen][op] ||= access[op];
    }
  }
  for (const [screen, override] of Object.entries(permissions?.screens ?? {}) as [Screen, ScreenAccessOverride][]) {
    if (!screens[screen]) continue;
    for (const op of OPERATIONS) if (typeof override[op] === "boolean") screens[screen][op] = override[op]!;
  }
  // No write without view: a screen you cannot see cannot be changed.
  for (const screen of SCREENS) if (!screens[screen].view) screens[screen] = { ...NONE };
  const admin = roles.includes("admin");
  const approver = roles.includes("approve");
  const corrects = screens.live.update || screens.results.update;
  return {
    isOwner: false,
    screens,
    waves: permissions?.waves ? [...permissions.waves] : null,
    categories: permissions?.categories ? [...permissions.categories] : null,
    manage: admin && screens.info.update,
    approveCategories: approver || ((admin || !!permissions?.approveCategories) && corrects),
    approveResults: approver || (admin && screens.results.update),
    report: roles.some((r) => r !== "viewer"),
  };
}

/** Full read-only access to every screen (no writes), scoped to `waves` when given. */
export const readOnlyPermissions = (waves?: number[]): MemberPermissions => ({
  screens: Object.fromEntries(SCREENS.map((s) => [s, { view: true, create: false, update: false, delete: false }])),
  ...(waves ? { waves } : {}),
});

/** Checks a stored permissions object. Returns an error message, or null when valid. */
export function validatePermissions(value: unknown): string | null {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return "permissions must be an object";
  const p = value as Record<string, unknown>;
  for (const key of Object.keys(p)) if (!["screens", "waves", "categories", "approveCategories"].includes(key)) return `unknown key "${key}"`;
  if (p.approveCategories !== undefined && typeof p.approveCategories !== "boolean") return "approveCategories must be true or false";
  if (p.screens !== undefined) {
    if (p.screens === null || typeof p.screens !== "object" || Array.isArray(p.screens)) return "screens must be an object";
    for (const [screen, ops] of Object.entries(p.screens as Record<string, unknown>)) {
      if (!(SCREENS as readonly string[]).includes(screen)) return `unknown screen "${screen}"`;
      if (ops === null || typeof ops !== "object" || Array.isArray(ops)) return `screen "${screen}" must be an object`;
      for (const [op, v] of Object.entries(ops as Record<string, unknown>)) {
        if (!(OPERATIONS as readonly string[]).includes(op)) return `unknown operation "${op}" on "${screen}"`;
        if (typeof v !== "boolean") return `"${screen}.${op}" must be true or false`;
      }
    }
  }
  if (p.waves !== undefined) {
    if (!Array.isArray(p.waves) || p.waves.length === 0) return "waves must be a non-empty list (leave it out for all waves)";
    if (!p.waves.every((w) => Number.isInteger(w) && (w as number) >= 0)) return "waves must be wave numbers";
    if (new Set(p.waves).size !== p.waves.length) return "waves must not repeat";
  }
  if (p.categories !== undefined) {
    if (!Array.isArray(p.categories) || p.categories.length === 0) return "categories must be a non-empty list (leave it out for all categories)";
    if (!p.categories.every((c) => typeof c === "string" && c.length > 0)) return "categories must be category ids";
  }
  return null;
}

/** Normalizes a roles list: known member roles only, no duplicates. */
export const validateRoles = (value: unknown): string | null =>
  !Array.isArray(value)
    ? "roles must be a list"
    : value.every((r) => (MEMBER_ROLES as readonly string[]).includes(r as string)) && new Set(value).size === value.length
      ? null
      : `roles must be some of ${MEMBER_ROLES.join(", ")}`;

export const can = (access: EffectiveAccess, screen: Screen, op: Operation): boolean => access.screens[screen][op];

/**
 * Admin delegation (0.2): only the race's current owner may make someone an admin, change or
 * remove an admin, or give anyone write access to the Team screen (which would make them an
 * admin in all but name). `before` = the member's current access (null for an invitation),
 * `after` = the new access (null = removing the member). Returns an error message, or null.
 */
export function delegationError(
  actorIsOwner: boolean,
  before: { roles: readonly MemberRole[]; permissions?: MemberPermissions | null } | null,
  after: { roles: readonly MemberRole[]; permissions?: MemberPermissions | null } | null,
): string | null {
  if (actorIsOwner) return null;
  if (before && isAdminLike(before)) return "Only the race owner can change or remove an admin";
  if (after?.roles.includes("admin")) return "Only the race owner can make someone an admin";
  if (after && isAdminLike(after)) return "Only the race owner can let someone manage the team";
  return null;
}

/** The admin role, or a Team write override (which lets them manage members like an admin). */
export const isAdminLike = (m: { roles: readonly MemberRole[]; permissions?: MemberPermissions | null }): boolean => {
  const team = m.permissions?.screens?.team;
  return m.roles.includes("admin") || !!(team && (team.create || team.update || team.delete));
};

// ---------------------------------------------------------------------------
// Data scope

const categoryKey = (name: string, sub: string | null | undefined): string => `${name}::${sub ?? ""}`;

/** The category a rider belongs to (name::subCategory match, as in the app). */
export const riderCategory = (state: RaceState, rider: Pick<SharedRider, "category" | "subCategory">): SharedCategory | undefined =>
  Object.values(state.categories).find((c) => categoryKey(c.name, c.subCategory) === categoryKey(rider.category, rider.subCategory));

/** A rider's wave: their category's heat, else their own. */
export const riderWave = (state: RaceState, rider: SharedRider): number | null => riderCategory(state, rider)?.heat ?? rider.heat ?? null;

export const waveInScope = (access: EffectiveAccess, wave: number | null): boolean =>
  access.waves === null || (wave !== null && access.waves.includes(wave));

export const categoryInScope = (access: EffectiveAccess, category: SharedCategory | undefined): boolean =>
  !!category &&
  waveInScope(access, category.heat) &&
  (access.categories === null || access.categories.includes(category.uuid));

export const riderInScope = (access: EffectiveAccess, state: RaceState, rider: SharedRider): boolean => {
  if (access.waves === null && access.categories === null) return true;
  const category = riderCategory(state, rider);
  if (access.categories !== null && (!category || !access.categories.includes(category.uuid))) return false;
  return waveInScope(access, category?.heat ?? rider.heat ?? null);
};

// ---------------------------------------------------------------------------
// Reading: what a member may receive (API responses, snapshots, socket events)

/** Screens that show riders' names and bibs. */
const RIDER_LIST_SCREENS: readonly Screen[] = ["riders", "results", "start", "checkin", "board", "status", "live", "schedule", "categories"];
/** Screens that show laps, times, positions and status. */
const RESULT_SCREENS: readonly Screen[] = ["results", "board", "status", "live", "start"];
/** Screens that show private participant details. */
const DETAIL_SCREENS: readonly Screen[] = ["riders", "checkin"];

const anyView = (access: EffectiveAccess, screens: readonly Screen[]): boolean => screens.some((s) => access.screens[s].view);

const RIDER_PUBLIC_FIELDS = [
  "uuid", "raceUuid", "bibNumber", "category", "subCategory", "firstName", "middleName", "lastName",
  "flag", "team", "heat", "viewOrder", "color", "createdAt", "updatedAt",
] as const satisfies readonly (keyof SharedRider)[];
const RIDER_RESULT_FIELDS = [
  "status", "raceStatus", "timeStartRace", "timeArrive", "lapsCounter", "lapsDetails", "totalLaps",
  "elapsedLastLap", "elapsedTimeFromStart", "distance", "position_start", "position_category", "position_race",
  "removedRule", "removedAt", "removedLaps",
] as const satisfies readonly (keyof SharedRider)[];
const RIDER_DETAIL_FIELDS = [
  "checked", "standing", "comment", "image", "chipNumber", "points", "uciPoints", "federation", "uciNumber",
] as const satisfies readonly (keyof SharedRider)[];

/** The part of a rider this member may receive, or null if the rider is hidden. */
export function projectRider(access: EffectiveAccess, state: RaceState, rider: SharedRider): Partial<SharedRider> | null {
  if (!anyView(access, RIDER_LIST_SCREENS) || !riderInScope(access, state, rider)) return null;
  const out: Partial<SharedRider> = {};
  const copy = (fields: readonly (keyof SharedRider)[]) => {
    for (const f of fields) (out as Record<string, unknown>)[f] = rider[f];
  };
  copy(RIDER_PUBLIC_FIELDS);
  if (anyView(access, RESULT_SCREENS)) copy(RIDER_RESULT_FIELDS);
  if (anyView(access, DETAIL_SCREENS)) copy(RIDER_DETAIL_FIELDS);
  return out;
}

export const projectCategory = (access: EffectiveAccess, category: SharedCategory): SharedCategory | null =>
  categoryInScope(access, category) ? category : null;

const RACE_BASIC_FIELDS = [
  "uuid", "raceId", "name", "date", "location", "raceType", "status", "isActive", "lastSeq", "createdAt", "lastUpdateAt",
  "autoColor", "leaderFinishAll", "minLapSeconds",
] as const satisfies readonly (keyof SharedRace)[];
const RACE_INFO_DETAIL_FIELDS = [
  "owner", "time", "image", "heat", "type", "level", "orgenizer", "manager", "phone", "takanon", "site", "distance",
] as const satisfies readonly (keyof SharedRace)[];
const RACE_MAP_FIELDS = ["map", "mapCenter", "mapZoom", "trackPoints", "mapMarkers", "tracks"] as const satisfies readonly (keyof SharedRace)[];

/** The part of the race record this member may receive. */
export function projectRace(access: EffectiveAccess, race: SharedRace): Partial<SharedRace> {
  const out: Partial<SharedRace> = {};
  const copy = (fields: readonly (keyof SharedRace)[]) => {
    for (const f of fields) (out as Record<string, unknown>)[f] = race[f];
  };
  copy(RACE_BASIC_FIELDS);
  if (access.screens.info.view) copy(RACE_INFO_DETAIL_FIELDS);
  if (access.screens.map.view) copy(RACE_MAP_FIELDS);
  if (access.screens.team.view) {
    out.ownerUserId = race.ownerUserId;
    out.joinCode = race.joinCode;
  }
  if (race.waveColors) {
    out.waveColors = Object.fromEntries(Object.entries(race.waveColors).filter(([w]) => waveInScope(access, Number(w))));
  } else {
    out.waveColors = null;
  }
  return out;
}

/** Everything this member may receive of a race state (snapshots, catch-up). */
export function projectState(access: EffectiveAccess, state: RaceState): {
  race: Partial<SharedRace>;
  categories: SharedCategory[];
  riders: Partial<SharedRider>[];
} {
  return {
    race: projectRace(access, state.race),
    categories: Object.values(state.categories).filter((c) => projectCategory(access, c) !== null),
    riders: Object.values(state.riders)
      .map((r) => projectRider(access, state, r))
      .filter((r): r is Partial<SharedRider> => r !== null),
  };
}

// ---------------------------------------------------------------------------
// Writing: may this member send this Action?

export type AuthResult = { ok: true } | { ok: false; reason: "forbidden" | "out_of_scope" | "invalid" };
const OK: AuthResult = { ok: true };
const forbidden: AuthResult = { ok: false, reason: "forbidden" };
const outOfScope: AuthResult = { ok: false, reason: "out_of_scope" };
const invalid: AuthResult = { ok: false, reason: "invalid" };

type Need = [Screen, WriteOperation];
const anyOf = (access: EffectiveAccess, needs: Need[]): boolean => needs.some(([s, op]) => access.screens[s][op]);

/** The same rule for the app, from the access summary the server sends (UI only). */
export const canManageSummary = (a: {
  isOwner: boolean;
  roles?: readonly string[];
  screens?: Partial<Record<Screen, { update?: boolean }>> | Record<string, { update?: boolean } | undefined>;
  waves?: number[] | null;
  categories?: string[] | null;
  trialUntil?: string;
} | null | undefined): boolean =>
  !!a && (a.isOwner || (!a.trialUntil && !!a.roles?.includes("admin") && !!a.screens?.info?.update && !a.waves && !a.categories));

/**
 * Who may approve a category's official results (podium): owner, admin, the APPROVE role (and
 * judges who had the right before 019), with the category in scope. Server-enforced; the app only
 * uses it to show the button. Members' writes off (per race) strips this too, like every write.
 */
export const canApproveCategory = (access: EffectiveAccess, category: SharedCategory | undefined): boolean =>
  !!category && !!access.approveCategories && categoryInScope(access, category);

const wholeRace = (access: Pick<EffectiveAccess, "waves" | "categories">): boolean => access.waves === null && access.categories === null;

/**
 * Race-wide APPROVE RESULTS: the owner, an admin or the APPROVE role, with writes on (access
 * already stripped otherwise) and the whole race in scope. Never a trial user.
 */
export const canApproveRaceResults = (m: { isOwner: boolean; roles?: readonly MemberRole[]; access: EffectiveAccess; trial?: boolean }): boolean =>
  m.isOwner || (!m.trial && !!m.access.approveResults && wholeRace(m.access));

/** Publish / unpublish, Finish Race, Amend: the owner, or an admin with the whole race in scope. */
export const canManageRace = (m: { isOwner: boolean; access: EffectiveAccess; trial?: boolean }): boolean =>
  m.isOwner || (!m.trial && !!m.access.manage && wholeRace(m.access));

const SCHEDULE_FIELDS = new Set(["startTime", "heat"]);
const MAP_FIELDS = new Set<string>(RACE_MAP_FIELDS);

/** Wave not yet started: the rider's category is still upcoming. */
const preStart = (state: RaceState, rider: SharedRider): boolean => {
  const category = riderCategory(state, rider);
  return (category?.status ?? "upcoming") === "upcoming" && rider.raceStatus === "upcoming";
};

/**
 * Whether a member may send an Action, checked against the Server's current
 * state (never against what the Device claims). The specific operation is
 * checked, not only whether the screen is visible.
 */
export function authorizeAction(access: EffectiveAccess, action: RaceAction, state: RaceState, targets?: Record<string, RaceAction>): AuthResult {
  if (action.raceUuid !== state.race.uuid) return invalid;
  const rider = (uuid: string) => state.riders[uuid];
  const onRider = (uuid: string, needs: Need[]): AuthResult => {
    const r = rider(uuid);
    if (!r) return invalid;
    if (!anyOf(access, needs)) return forbidden;
    return riderInScope(access, state, r) ? OK : outOfScope;
  };
  const onCategory = (uuid: string, needs: Need[]): AuthResult => {
    const c = state.categories[uuid];
    if (!c) return invalid;
    if (!anyOf(access, needs)) return forbidden;
    return categoryInScope(access, c) ? OK : outOfScope;
  };
  const onWave = (heat: number, needs: Need[]): AuthResult => {
    if (!anyOf(access, needs)) return forbidden;
    return waveInScope(access, heat) ? OK : outOfScope;
  };
  const newRidersInScope = (riders: { heat: number | null; category: string; subCategory: string | null }[]) =>
    riders.every((r) => {
      const category = riderCategory(state, r);
      if (access.categories !== null && (!category || !access.categories.includes(category.uuid))) return false;
      return waveInScope(access, category?.heat ?? r.heat);
    });

  switch (action.type) {
    case "AddLap":
      return onRider(action.payload.riderUuid, [["live", "create"]]);
    case "RiderFinished":
      return onRider(action.payload.riderUuid, [["live", "update"]]);
    case "Undo": {
      const target = targets?.[action.payload.targetActionId];
      // A missing or non-undoable target is a recorded no-op for the reducer, but
      // the sender still needs lap-delete permission.
      if (!target || !("riderUuid" in target.payload)) return anyOf(access, [["live", "delete"]]) ? OK : forbidden;
      // Undoing a lap-count correction needs the right to correct (results judge, counter in scope…).
      const undoNeeds: Need[] = target.type === "LapCountCorrection" ? [["live", "update"], ["results", "update"]] : [["live", "delete"]];
      return onRider((target.payload as { riderUuid: string }).riderUuid, undoNeeds);
    }
    case "LapCountCorrection":
      return onRider(action.payload.riderUuid, [["live", "update"], ["results", "update"]]);
    case "StatusCorrection": {
      const r = rider(action.payload.riderUuid);
      if (!r) return invalid;
      const preStartStatus = (action.payload.status === "DNS" || action.payload.status === "standing") && preStart(state, r);
      const needs: Need[] = preStartStatus
        ? [["checkin", "update"], ["live", "update"], ["results", "update"]]
        : [["live", "update"], ["results", "update"]];
      return onRider(r.uuid, needs);
    }
    case "RiderRemoved":
      // Same people as a status change: they run Live or correct Results.
      return onRider(action.payload.riderUuid, [["live", "update"], ["results", "update"]]);
    case "WaveStarted":
      return onWave(action.payload.heat, [["start", "update"]]);
    // 019: the finish judge (live.update) closes what they are finishing.
    case "WaveFinished":
      return onWave(action.payload.heat, [["start", "update"], ["live", "update"]]);
    case "CategoryFinished":
      return onCategory(action.payload.categoryUuid, [["start", "update"], ["live", "update"]]);
    case "CategoryAdded":
      if (!anyOf(access, [["categories", "create"]])) return forbidden;
      return waveInScope(access, action.payload.category.heat) && access.categories === null ? OK : outOfScope;
    case "CategoryEdited": {
      const fields = Object.keys(action.payload.changes);
      const scheduleOnly = fields.length > 0 && fields.every((f) => SCHEDULE_FIELDS.has(f));
      // 0.3.6: Start may only FREEZE a derived wave (a not-started category without a wave gets
      // its number when its wave is started) — never move a category or change start times.
      const cat = state.categories[action.payload.categoryUuid];
      const freezesWave = fields.length === 1 && fields[0] === "heat" && !!cat && !(Number(cat.heat) > 0) && cat.status === "upcoming" && cat.startedAt == null;
      // Children's privacy settings are owner/admin configuration (schedule.update), like start times.
      const privacy = fields.some((f) => f === "childrenCategory" || f === "showFullNamePublicly");
      const res = onCategory(
        action.payload.categoryUuid,
        privacy ? [["schedule", "update"]] : freezesWave ? [["schedule", "update"], ["categories", "update"], ["start", "update"]] : scheduleOnly ? [["schedule", "update"], ["categories", "update"]] : [["categories", "update"]],
      );
      if (!res.ok) return res;
      const newHeat = action.payload.changes.heat;
      return newHeat === undefined || waveInScope(access, newHeat) ? OK : outOfScope;
    }
    case "CategoryDeleted":
      return onCategory(action.payload.categoryUuid, [["categories", "delete"]]);
    case "RiderAdded":
      if (!anyOf(access, [["riders", "create"]])) return forbidden;
      return newRidersInScope([action.payload.rider]) ? OK : outOfScope;
    case "RiderEdited": {
      const hideOnly = Object.keys(action.payload.changes).length > 0 && Object.keys(action.payload.changes).every((f) => f === "hideNamePublicly");
      const res = onRider(action.payload.riderUuid, hideOnly ? [["schedule", "update"]] : [["riders", "update"]]);
      if (!res.ok) return res;
      const r = rider(action.payload.riderUuid)!;
      const moved = { ...r, ...action.payload.changes };
      return newRidersInScope([moved]) ? OK : outOfScope;
    }
    case "RiderNameCorrected":
      // 0.3.5: audited correction (organizer / admin / results judge) — not the Check-In rider edit.
      return onRider(action.payload.riderUuid, [["results", "update"]]);
    case "RiderDeleted":
      return onRider(action.payload.riderUuid, [["riders", "delete"]]);
    case "RidersImported":
      // Bulk import may add categories too, so it needs both (FR-10 matrix: owner/admin).
      if (!access.screens.riders.create || !access.screens.categories.create) return forbidden;
      return newRidersInScope(action.payload.riders) && action.payload.categories.every((c) => waveInScope(access, c.heat))
        ? OK
        : outOfScope;
    case "RiderCheckedIn":
      return onRider(action.payload.riderUuid, [["checkin", "update"]]);
    case "CommentSet":
      return onRider(action.payload.riderUuid, [["live", "update"], ["checkin", "update"], ["riders", "update"]]);
    case "RaceEdited": {
      const fields = Object.keys(action.payload.changes);
      const mapOnly = fields.length > 0 && fields.every((f) => MAP_FIELDS.has(f));
      return anyOf(access, mapOnly ? [["map", "update"], ["info", "update"]] : [["info", "update"]]) ? OK : forbidden;
    }
    case "SettingChanged":
      // 0.3.6: race settings (incl. first-finish-all-finish) are configuration: owner/admin only.
      return anyOf(access, [["settings", "update"]]) ? OK : forbidden;
    case "MemberChanged":
      if (!access.screens.team.update) return forbidden;
      // The owner's access is protected: nobody changes it through membership.
      return action.payload.userId === state.race.ownerUserId ? forbidden : OK;
    case "Finalized":
    case "Amended":
      return access.isOwner || (!!access.manage && wholeRace(access)) ? OK : forbidden;
    case "RaceAdmin":
      // Written by the Server only (audit of owner/admin operations); never from a Device.
      return forbidden;
  }
}

// ---------------------------------------------------------------------------
// Guests (no account, opened through a race's share link): read-only, public data only.

/** Race fields a guest may read: race information, never the join code, owner id or contact phone. */
const RACE_PUBLIC_FIELDS = [
  ...RACE_BASIC_FIELDS,
  "owner", "time", "image", "heat", "type", "level", "orgenizer", "site", "distance", "takanon", "waveColors",
  ...RACE_MAP_FIELDS,
] as const satisfies readonly (keyof SharedRace)[];

const pick = <T extends object>(src: T, fields: readonly (keyof T)[]): Partial<T> => {
  const out: Partial<T> = {};
  for (const f of fields) out[f] = src[f];
  return out;
};

/**
 * What a guest receives of a race: race information, categories (with schedule and
 * start times) and riders' names, bibs and results. Never participant details
 * (check-in, comments, IDs, points), never members or management data. Ignored
 * waves stay hidden.
 */
export function projectPublicState(state: RaceState): {
  race: Partial<SharedRace>;
  categories: SharedCategory[];
  riders: Partial<SharedRider>[];
} {
  const categories = Object.values(state.categories).filter((c) => !c.ignored);
  const byKey = new Map(categories.map((c) => [`${c.name}::${c.subCategory ?? ""}`, c]));
  const visible = new Set(byKey.keys());
  return {
    race: pick(state.race, RACE_PUBLIC_FIELDS),
    categories,
    riders: Object.values(state.riders)
      .filter((r) => visible.has(`${r.category}::${r.subCategory ?? ""}`))
      .map((r) => {
        const p = pick(r, [...RIDER_PUBLIC_FIELDS, ...RIDER_RESULT_FIELDS]);
        // Children's privacy: names are masked HERE, so every public endpoint (race, changes, studio) is covered.
        const masked = publicRiderName({ ...p, hideNamePublicly: r.hideNamePublicly }, byKey.get(`${r.category}::${r.subCategory ?? ""}`)) as Partial<SharedRider>;
        delete masked.hideNamePublicly; // the flag itself is not public
        return masked;
      }),
  };
}
