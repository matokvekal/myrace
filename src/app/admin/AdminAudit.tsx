/** Audit log: search, filter by action and dates, paged. Read-only. */
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Bar, Results, Select, dateTime, usePaged } from "./adminUi";
import styles from "../studio/studio.module.css";

interface Entry { id: string; createdAt: string; action: string; entityType: string; accountName: string | null; actorEmail: string | null; data: unknown }

export function Audit() {
  const { t } = useTranslation();
  const [action, setAction] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const p = usePaged<Entry>("/admin/audit", "entries", { action, from, to });
  const actions = (p.extra.actions as string[] | undefined) ?? [];
  return (
    <section>
      <Bar p={p}>
        <Select label={t("admin.action", "Action")} value={action} set={setAction} options={actions} />
        <label className={styles.field}>{t("admin.from", "From")}<input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></label>
        <label className={styles.field}>{t("admin.to", "To")}<input type="date" value={to} onChange={(e) => setTo(e.target.value)} /></label>
      </Bar>
      <Results p={p} empty={t("admin.empty.audit", "No audit entries match.")}>
        <table className={styles.table}>
          <thead><tr><th>{t("admin.when", "When")}</th><th>{t("admin.action", "Action")}</th><th>{t("admin.by", "By")}</th><th>{t("admin.customer", "Customer")}</th><th>{t("admin.details", "Details")}</th></tr></thead>
          <tbody>
            {p.rows.map((e) => (
              <tr key={e.id}>
                <td>{dateTime(e.createdAt)}</td><td>{e.action}</td><td dir="ltr">{e.actorEmail ?? "—"}</td><td dir="auto">{e.accountName ?? "—"}</td>
                <td dir="ltr"><code>{JSON.stringify(e.data)}</code></td>
              </tr>
            ))}
          </tbody>
        </table>
      </Results>
    </section>
  );
}
