/** Platform administration: Dashboard · Customers · Users · Races · Audit. The server decides who may open it. */
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { api } from "@/services/live/liveClient";
import { Audit } from "./AdminAudit";
import { Dashboard } from "./AdminDashboard";
import { Customers, Races, Users } from "./AdminLists";
import styles from "../studio/studio.module.css";

const TABS = ["dashboard", "customers", "users", "races", "audit"] as const;
type Tab = (typeof TABS)[number];

export default function AdminPage() {
  const { t } = useTranslation();
  const [allowed, setAllowed] = useState<boolean | null>(null);
  const [tab, setTab] = useState<Tab>("dashboard");
  const [customer, setCustomer] = useState<string | null>(null);
  useEffect(() => { api<{ platformAdmin: boolean }>("GET", "/admin/me").then((r) => setAllowed(r.platformAdmin)).catch(() => setAllowed(false)); }, []);
  const labels: Record<Tab, string> = {
    dashboard: t("admin.tab.dashboard", "Dashboard"), customers: t("admin.tab.customers", "Customers"), users: t("admin.tab.users", "Users"),
    races: t("admin.tab.races", "Races"), audit: t("admin.tab.audit", "Audit log"),
  };
  if (allowed === null) return <div className={styles.root}><p className={styles.muted} role="status">{t("admin.loading", "Loading…")}</p></div>;
  if (!allowed) return <div className={styles.root}><main className={styles.main}><p>{t("admin.notFound", "Not found.")} <Link to="/main">{t("admin.back", "My Races")}</Link></p></main></div>;
  return (
    <div className={styles.root} data-testid="admin">
      <header className={styles.header}>
        <div className={styles.bar}>
          <span className={styles.brand}>{t("admin.title", "Administration")}</span>
          <nav className={styles.nav} role="tablist">
            {TABS.map((k) => (
              <a key={k} role="tab" href="#" aria-selected={tab === k} aria-current={tab === k ? "page" : undefined}
                onClick={(e) => { e.preventDefault(); setTab(k); setCustomer(null); }}>{labels[k]}</a>
            ))}
          </nav>
          <Link to="/main">{t("admin.back", "My Races")}</Link>
        </div>
      </header>
      <main className={styles.main}>
        {tab === "dashboard" && <Dashboard />}
        {tab === "customers" && <Customers openId={customer} onOpen={setCustomer} />}
        {tab === "users" && <Users />}
        {tab === "races" && <Races />}
        {tab === "audit" && <Audit />}
      </main>
    </div>
  );
}
