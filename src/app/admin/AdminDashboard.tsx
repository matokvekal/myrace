/** Dashboard: platform totals, customers per module, storage (partial). */
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import Button from "@/components/ui/Button";
import { api } from "@/services/live/liveClient";
import { bytes, errText } from "./adminUi";
import styles from "../studio/studio.module.css";

interface Data {
  customers: number; activeCustomers: number; users: number; activeUsers: number;
  races: number; activeRaces: number; publishedRaces: number; deletedRaces: number;
  modules: { key: string; label: string; customers: number }[];
  storage: { bytes: number; partial: boolean };
}

const Stat = ({ label, value, sub }: { label: string; value: number | string; sub?: string }) => (
  <div className={styles.card} style={{ marginBottom: 0 }}>
    <div className={styles.muted}>{label}</div>
    <div style={{ fontSize: 28, fontWeight: 800 }}>{value}</div>
    {sub && <div className={styles.muted}>{sub}</div>}
  </div>
);

export function Dashboard() {
  const { t } = useTranslation();
  const [d, setD] = useState<Data | null>(null);
  const [error, setError] = useState("");
  const [turn, setTurn] = useState(0);
  useEffect(() => {
    setError("");
    api<Data>("GET", "/admin/dashboard").then(setD).catch((e) => setError(errText(e)));
  }, [turn]);
  if (error) return <div className={styles.banner} role="alert">{error} <Button variant="secondary" size="sm" onClick={() => setTurn(turn + 1)}>{t("admin.retry", "Try again")}</Button></div>;
  if (!d) return <p className={styles.muted} role="status">{t("admin.loading", "Loading…")}</p>;
  return (
    <section>
      <div className={styles.grid}>
        <Stat label={t("admin.dash.customers", "Customers")} value={d.customers} sub={`${d.activeCustomers} ${t("admin.dash.active", "active")}`} />
        <Stat label={t("admin.dash.users", "Users")} value={d.users} sub={`${d.activeUsers} ${t("admin.dash.active", "active")}`} />
        <Stat label={t("admin.dash.races", "Races")} value={d.races} sub={`${d.deletedRaces} ${t("admin.dash.deleted", "deleted")}`} />
        <Stat label={t("admin.dash.activeRaces", "Running races")} value={d.activeRaces} />
        <Stat label={t("admin.dash.publishedRaces", "Published races")} value={d.publishedRaces} />
        <Stat label={t("admin.dash.storage", "Storage")} value={bytes(d.storage.bytes)} sub={t("admin.dash.partial", "Partial: Studio ad files only")} />
      </div>
      <div className={styles.card} style={{ marginTop: 16 }}>
        <h2>{t("admin.dash.modules", "Customers by enabled module")}</h2>
        <table className={styles.table}>
          <tbody>{d.modules.map((m) => <tr key={m.key}><td>{m.label}</td><td>{m.customers}</td></tr>)}</tbody>
        </table>
      </div>
    </section>
  );
}
