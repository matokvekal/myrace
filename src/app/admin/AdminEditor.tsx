/** Entitlement editor for one customer (the only admin write). Values are validated again by the server. */
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import Button from "@/components/ui/Button";
import { api } from "@/services/live/liveClient";
import type { EntitlementDef, EntitlementValue } from "../../shared/entitlements";
import { errText } from "./adminUi";
import styles from "../studio/studio.module.css";

export interface Ent { catalog: EntitlementDef[]; values: Record<string, EntitlementValue>; effective: Record<string, EntitlementValue> }

export function Editor({ customer, onClose }: { customer: { id: string; name: string }; onClose: () => void }) {
  const { t } = useTranslation();
  const [ent, setEnt] = useState<Ent | null>(null);
  const [draft, setDraft] = useState<Record<string, EntitlementValue>>({});
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    api<Ent>("GET", `/admin/customers/${customer.id}/entitlements`).then((e) => { setEnt(e); setDraft(e.values); }).catch((e) => setStatus(errText(e)));
  }, [customer.id]);
  if (!ent) return <p className={styles.muted} role="status">{status || t("admin.loading", "Loading…")}</p>;
  const save = async () => {
    const changed = Object.fromEntries(ent.catalog.filter((d) => draft[d.key] !== ent.values[d.key]).map((d) => [d.key, draft[d.key] ?? null]));
    if (!Object.keys(changed).length) return setStatus(t("admin.noChanges", "No changes"));
    setBusy(true);
    try {
      const next = await api<Ent>("PUT", `/admin/customers/${customer.id}/entitlements`, { values: changed });
      setEnt(next); setDraft(next.values); setStatus(t("admin.saved", "Saved"));
    } catch (e) { setStatus(errText(e)); } finally { setBusy(false); }
  };
  return (
    <section aria-label={t("admin.entitlementsFor", "Entitlements for {{name}}", { name: customer.name })}>
      {ent.catalog.map((d) => {
        const label = t(`admin.ent.${d.key}`, d.label);
        return d.kind === "boolean" ? (
          <label key={d.key} className={styles.check}>
            <input type="checkbox" checked={draft[d.key] === true} onChange={(e) => setDraft({ ...draft, [d.key]: e.target.checked })} />
            {label}
          </label>
        ) : (
          <label key={d.key} className={styles.field} style={{ maxWidth: 360 }}>
            {label}{!d.enforced && <em> ({t("admin.notEnforced", "not enforced yet")})</em>}
            <input type="number" min={d.min} max={d.max} value={typeof draft[d.key] === "number" ? (draft[d.key] as number) : ""}
              onChange={(e) => setDraft({ ...draft, [d.key]: e.target.value === "" ? null : Number(e.target.value) })} />
          </label>
        );
      })}
      <div className={styles.row} style={{ marginTop: 10 }}>
        <Button variant="primary" size="sm" disabled={busy} onClick={save}>{t("admin.save", "Save")}</Button>
        <Button variant="secondary" size="sm" onClick={onClose}>{t("admin.close", "Close")}</Button>
        <span role="status" className={styles.muted} dir="auto">{status}</span>
      </div>
    </section>
  );
}
