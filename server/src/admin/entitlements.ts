/** Resolver: catalog defaults overlaid with the customer's stored overrides. Env flags stay master switches. */
import { entitlementDefaults, entitlementDef, type EntitlementValue } from "../../../src/shared/entitlements.js";
import { env } from "../config/env.js";
import type { Db } from "../db/pool.js";

/** A feature whose global environment flag is off is off for everyone, whatever the customer's value. */
const MASTER: Record<string, () => boolean> = { tvConnect: () => env.TV_CONNECT_ENABLED, "vision.enabled": () => env.VISION_ENABLED };

export async function resolveEntitlements(d: Db, accountId: string) {
  const values = entitlementDefaults();
  const rows = await d.query<{ key: string; value: EntitlementValue }>(`SELECT key, value FROM account_entitlements WHERE "accountId" = $1`, [accountId]);
  for (const r of rows) if (entitlementDef(r.key)) values[r.key] = r.value;
  const effective = { ...values };
  for (const [k, on] of Object.entries(MASTER)) if (!on()) effective[k] = false;
  return { values, effective };
}

/** Is a boolean feature available to this customer? */
export async function hasEntitlement(d: Db, accountId: string, key: string): Promise<boolean> {
  return (await resolveEntitlements(d, accountId)).effective[key] === true;
}
