/** Why a rider was removed from the race by the commissaire (UCI MTB 4.2.063 / 4.2.064). */
export type RemovalRule = "pct80" | "lapped";
export const REMOVAL_RULES = ["pct80", "lapped"] as const satisfies readonly RemovalRule[];
export const isRemovalRule = (v: unknown): v is RemovalRule => v === "pct80" || v === "lapped";

/** The five fields that record a removal (all null/undefined = not removed). */
export interface RemovalFields {
  removedRule?: RemovalRule | null;
  removedAt?: number | null;
  removedLaps?: number | null;
  removedSeq?: number | null;
  removedPolicy?: string | null;
}
