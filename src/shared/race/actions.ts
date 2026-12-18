/**
 * Action types — the closed enum of shared race changes (Architecture AD-3,
 * revised by the Event Coverage audit). Adding a type is an architecture change.
 *
 * Pure TypeScript: no React, IndexedDB, DOM or Node APIs.
 */
import type {
  ActionId,
  CategoryUuid,
  RaceInfoField,
  RaceSettings,
  RaceUuid,
  RiderIdentityField,
  RiderUuid,
  SharedCategory,
  SharedRace,
  SharedRider,
  UserId,
} from "./state";
import type { MemberRole } from "./roles";
import type { RemovalRule } from "./classification/types";
import type { MemberPermissions } from "./access";

/** Bumped on any incompatible change to an Action's shape (AD-17). */
export const PROTOCOL_VERSION = 1;

export const ACTION_TYPES = [
  "AddLap",
  "Undo",
  "RiderFinished",
  "LapCountCorrection",
  "StatusCorrection",
  /** UCI 80% / LAPPED: the commissaire removes a rider under a rule, or reinstates them (rule null). */
  "RiderRemoved",
  "WaveStarted",
  "WaveFinished",
  "CategoryFinished",
  "CategoryAdded",
  "CategoryEdited",
  "CategoryDeleted",
  "RiderAdded",
  "RiderEdited",
  /** 0.3.5: audited name correction of a rider whose wave already started (reason required). */
  "RiderNameCorrected",
  "RiderDeleted",
  "RidersImported",
  "RiderCheckedIn",
  "CommentSet",
  "RaceEdited",
  "SettingChanged",
  "MemberChanged",
  "Finalized",
  "Amended",
  "RaceAdmin",
] as const;
export type ActionType = (typeof ACTION_TYPES)[number];

const ACTION_TYPE_SET: ReadonlySet<string> = new Set(ACTION_TYPES);
export const isActionType = (value: unknown): value is ActionType =>
  typeof value === "string" && ACTION_TYPE_SET.has(value);

/**
 * The only Action types an `Undo` may target (AD-19). Status reversal is a StatusCorrection.
 * 0.2: a LapCountCorrection can be undone too — by a new, audited Undo event (the correction
 * stays in the log; the rider is re-derived from the marks without it).
 */
export const UNDOABLE_ACTION_TYPES = ["AddLap", "RiderFinished", "LapCountCorrection"] as const satisfies readonly ActionType[];

/**
 * 0.3: a recorded lap (AddLap / RiderFinished) can be undone by a live Undo only within this
 * window, measured on the SERVER between receiving the recording and receiving the Undo
 * (a lap and its Undo sent in the same batch always pass). Later → refused as "locked";
 * older records are fixed through the audited Results correction instead.
 */
export const LAP_UNDO_WINDOW_MS = 30_000;
export const WINDOWED_UNDO_TYPES: readonly string[] = ["AddLap", "RiderFinished"];

/** Fields a `RiderNameCorrected` may change. */
export const RIDER_NAME_FIELDS = ["firstName", "middleName", "lastName"] as const;
export type RiderNameField = (typeof RIDER_NAME_FIELDS)[number];

/** Values a `StatusCorrection` can set. "running" = clear back to racing. */
export type StatusCorrectionValue = "standing" | "running" | "DNF" | "DSQ" | "DNS";

/** Category fields a `CategoryEdited` may change. */
export type CategoryEditableField = "name" | "laps" | "heat" | "startTime" | "color" | "linkGroup" | "linkedFinish" | "isConnected" | "ignored" | "bibColor" | "bibTextColor" | "rule80" | "ruleLapped" | "childrenCategory" | "showFullNamePublicly";
/** Fields of a category a Start commissaire may change (start times, wave assignment). */
export const START_EDITABLE_CATEGORY_FIELDS = ["startTime", "heat"] as const satisfies readonly CategoryEditableField[];

/** A category as created by `CategoryAdded` / `RidersImported` (uuid made on the Device). */
export type NewCategory = Pick<SharedCategory, "uuid" | "name" | "subCategory" | "laps" | "heat" | "startTime" | "color" | "linkGroup" | "importOrder"> &
  Partial<Pick<SharedCategory, "bibColor" | "bibTextColor" | "rule80" | "ruleLapped">>;
/**
 * Phase 2 (Smart Rider Import): a bib the organizer changed at import because it was a
 * duplicate. Audit only — the rider in `riders` already carries `correctedBib`; the
 * Action's author and time (race_events) say who and when.
 */
export interface ImportBibCorrection { riderUuid: RiderUuid; originalBib: number; correctedBib: number; reason: string }

/** A rider as created by `RiderAdded` / `RidersImported`: identity and start-list fields only. */
export type NewRider = Pick<SharedRider, "uuid" | Exclude<RiderIdentityField, "bibColor" | "bibTextColor"> | "standing" | "flag" | "uciPoints" | "uciNumber" | "image" | "comment"> &
  Partial<Pick<SharedRider, "bibColor" | "bibTextColor">>;


export interface ActionPayloads {
  /** recovered: a missed passage entered afterwards (RECAP), at its estimated time; enteredAt = when it was entered. */
  AddLap: { riderUuid: RiderUuid; recovered?: true; enteredAt?: string; /** VISION: registered by a camera; the server checks the race's mode. Absent = a judge. */ source?: "camera" };
  Undo: { targetActionId: ActionId };
  RiderFinished: { riderUuid: RiderUuid };
  LapCountCorrection: { riderUuid: RiderUuid; laps: number };
  StatusCorrection: { riderUuid: RiderUuid; status: StatusCorrectionValue };
  RiderRemoved: { riderUuid: RiderUuid; rule: RemovalRule | null };
  /** Start a wave, or only some of its categories (a start group). */
  /** overlap: the commissaire explicitly confirmed starting this wave while another is still on course. Absent = one wave at a time. */
  WaveStarted: { heat: number; categoryUuids?: CategoryUuid[]; overlap?: true };
  WaveFinished: { heat: number };
  CategoryFinished: { categoryUuid: CategoryUuid };
  CategoryAdded: { category: NewCategory };
  CategoryEdited: { categoryUuid: CategoryUuid; changes: Partial<Pick<SharedCategory, CategoryEditableField>> };
  CategoryDeleted: { categoryUuid: CategoryUuid };
  RiderAdded: { rider: NewRider };
  RiderEdited: { riderUuid: RiderUuid; changes: Partial<Pick<SharedRider, RiderIdentityField>> };
  /** 0.3.5: after GO a normal RiderEdited is "locked"; a name fix goes through this audited Action. */
  RiderNameCorrected: { riderUuid: RiderUuid; changes: Partial<Pick<SharedRider, RiderNameField>>; reason: string };
  RiderDeleted: { riderUuid: RiderUuid };
  /** Riders plus only the categories that don't exist yet. Never ID/passport fields. */
  RidersImported: { riders: NewRider[]; categories: NewCategory[]; bibCorrections?: ImportBibCorrection[] };
  RiderCheckedIn: { riderUuid: RiderUuid; checked: boolean };
  CommentSet: { riderUuid: RiderUuid; comment: string | null };
  RaceEdited: { changes: Partial<Pick<SharedRace, RaceInfoField>> };
  SettingChanged: { changes: Partial<RaceSettings> };
  /** Server-side membership change; `roles: null` = revoked. */
  MemberChanged: { userId: UserId; roles: MemberRole[] | null; permissions: MemberPermissions };
  /** Server-computed official result (AD-13). */
  Finalized: { version: number; token: string };
  /** `includeActionIds` = not-applied Actions this version accepts. */
  Amended: { version: number; prevToken: string; reason: string; includeActionIds: ActionId[] };
  /** Server-written audit of an owner/admin operation; changes no race data. Never secrets. */
  RaceAdmin: RaceAdminPayload;
}

/** What a `RaceAdmin` audit entry records. Tokens, link secrets and join codes are never stored. */
export type RaceAdminPayload =
  | { op: "ownerTransferred"; from: UserId; to: UserId }
  | { op: "published" | "unpublished" | "deleted" | "hidden" | "joinCodeRotated" }
  | { op: "invitationCreated"; invitationId: string; email: string | null; userId: UserId | null; link: boolean; roles: MemberRole[]; waves: number[] | null; assignment?: boolean }
  /** TASK-029: roles of a judge who has not joined yet were changed. */
  | { op: "assignmentChanged"; invitationId: string; roles: MemberRole[] }
  | { op: "invitationRevoked" | "invitationDeclined"; invitationId: string }
  | { op: "memberWritesChanged"; enabled: boolean }
  /** 0.3.5 official podium approval per category (typed APPROVED), and its automatic invalidation. */
  | { op: "categoryApproved"; categoryUuid: CategoryUuid; categoryName: string }
  | { op: "approvalInvalidated"; categoryUuid: CategoryUuid; categoryName: string; cause: string }
  /** 1.2.1 race-wide APPROVE RESULTS (owner/admin, after Finish Race), and its automatic invalidation. */
  | { op: "resultsApproved" }
  | { op: "resultsApprovalInvalidated"; cause: string }
  /** Quick Trial Access (014): a link created / revoked by the owner, a trial user created by opening it. */
  | { op: "trialLinkCreated"; linkId: string; roles: MemberRole[]; maxUses: number; expiresAt: string; accessUntil: string }
  | { op: "trialLinkRevoked"; linkId: string; endedUsers: number }
  | { op: "trialUserStarted"; linkId: string; userId: UserId; accessUntil: string }
  /** Phase 2: duplicate bibs renumbered in the start list a race was created (published) with. */
  | { op: "bibsCorrectedAtImport"; bibCorrections: ImportBibCorrection[] };

/** Stable codes for an Action stored as not applied (same strings as API errors). */
export const NOT_APPLIED_REASONS = [
  "not_member",
  "forbidden",
  "out_of_scope",
  "race_official",
  "locked",
  "invalid",
  "upgrade_required",
  /** 0.2: an Undo of a lap correction that a newer correction of the same rider replaced. */
  "stale",
  /** 0.2: first write wins per rider + lap — a later report of a lap already recorded (kept for audit). */
  "duplicate",
] as const;
export type NotAppliedReason = (typeof NOT_APPLIED_REASONS)[number];

/** Fields the Server sets; a Device never sends them. */
export interface ServerActionFields {
  /** The signed-in account that sent it. */
  userId: UserId | null;
  /** ISO 8601. */
  receivedAt: string;
  seq: number;
  applied: boolean;
  reason: NotAppliedReason | null;
}

/** The Action envelope (AD-3). All Device fields are required. */
export interface ActionEnvelope<T extends ActionType = ActionType> {
  /** UUID v4 created on the Device at tap time. */
  actionId: ActionId;
  raceUuid: RaceUuid;
  type: T;
  payload: ActionPayloads[T];
  /** ISO 8601 device clock at tap time. */
  deviceTime: string;
  clockOffsetMs: number;
  deviceId: string;
  protocolVersion: number;
}

/** Any Action, discriminated on `type`. */
export type RaceAction = { [T in ActionType]: ActionEnvelope<T> }[ActionType];

/** An Action as stored and broadcast by the Server. */
export type SequencedAction = RaceAction & ServerActionFields;
