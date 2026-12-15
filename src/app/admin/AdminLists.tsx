/** Read-only admin lists: Customers (+ detail with usage), Users, Races. */
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import Button from "@/components/ui/Button";
import { api } from "@/services/live/liveClient";
import { Editor, type Ent } from "./AdminEditor";
import { Bar, Results, Select, bytes, day, errText, usePaged } from "./adminUi";
import styles from "../studio/studio.module.css";

interface Customer { id: string; type: string; name: string; status: string; members: number; races: number }

export function Customers({ openId, onOpen }: { openId: string | null; onOpen: (id: string | null) => void }) {
  const { t } = useTranslation();
  const [type, setType] = useState("");
  const [status, setStatus] = useState("");
  const p = usePaged<Customer>("/admin/customers", "customers", { type, status });
  if (openId) return <CustomerDetail id={openId} onClose={() => onOpen(null)} />;
  return (
    <section>
      <Bar p={p}>
        <Select label={t("admin.type", "Type")} value={type} set={setType} options={["personal", "organization"]} />
        <Select label={t("admin.status", "Status")} value={status} set={setStatus} options={["pending", "active", "suspended"]} />
      </Bar>
      <Results p={p} empty={t("admin.empty.customers", "No customers match.")}>
        <table className={styles.table}>
          <thead><tr><th>{t("admin.name", "Name")}</th><th>{t("admin.type", "Type")}</th><th>{t("admin.status", "Status")}</th><th>{t("admin.members", "Members")}</th><th>{t("admin.races", "Races")}</th><th /></tr></thead>
          <tbody>
            {p.rows.map((c) => (
              <tr key={c.id}>
                <td dir="auto">{c.name}</td><td>{c.type}</td>
                <td><span className={styles.tag} data-tone={c.status === "active" ? "ok" : "warn"}>{c.status}</span></td>
                <td>{c.members}</td><td>{c.races}</td>
                <td><Button variant="secondary" size="sm" onClick={() => onOpen(c.id)}>{t("admin.details", "Details")}</Button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </Results>
    </section>
  );
}

interface Detail extends Ent {
  account: { id: string; name: string; type: string; status: string; createdAt: string };
  usage: Record<string, number | string | null>;
}

function CustomerDetail({ id, onClose }: { id: string; onClose: () => void }) {
  const { t } = useTranslation();
  const [d, setD] = useState<Detail | null>(null);
  const [error, setError] = useState("");
  const [edit, setEdit] = useState(false);
  useEffect(() => {
    setError("");
    api<Detail>("GET", `/admin/customers/${id}`).then(setD).catch((e) => setError(errText(e)));
  }, [id, edit]);
  const back = <Button variant="secondary" size="sm" onClick={onClose}>{t("admin.backToCustomers", "← Customers")}</Button>;
  if (error) return <div>{back}<div className={styles.banner} role="alert">{error}</div></div>;
  if (!d) return <p className={styles.muted} role="status">{t("admin.loading", "Loading…")}</p>;
  const u = d.usage;
  const limit = (key: string, unit = "") => (d.values[key] != null ? `${d.values[key]}${unit}` : t("admin.unlimited", "unlimited"));
  return (
    <section>
      {back}
      <div className={styles.card} style={{ marginTop: 12 }}>
        <h2 dir="auto">{d.account.name}</h2>
        <p className={styles.muted}>{d.account.type} · {d.account.status} · {t("admin.created", "created")} {day(d.account.createdAt)} · {t("admin.lastActivity", "last activity")} {day(u.lastActivity)}</p>
      </div>
      <div className={styles.card}>
        <h2>{t("admin.usage", "Usage and limits")}</h2>
        <p className={styles.muted}>{t("admin.limitsNote", "Limits are recorded only. They are not enforced yet.")}</p>
        <div className={styles.scroll}>
          <table className={styles.table} aria-label={t("admin.usage", "Usage and limits")}>
            <thead><tr><th>{t("admin.resource", "Resource")}</th><th>{t("admin.used", "Used")}</th><th>{t("admin.limit", "Limit")}</th></tr></thead>
            <tbody>
              <tr><td>{t("admin.members", "Members")}</td><td>{u.members}</td><td>—</td></tr>
              <tr><td>{t("admin.races", "Races")} ({u.racesRunning} {t("admin.running", "running")}, {u.racesPublished} {t("admin.published", "published")})</td><td>{u.races}</td><td>{limit("limit.races")}</td></tr>
              <tr><td>{t("admin.riders", "Riders")}</td><td>{u.riders}</td><td>—</td></tr>
              <tr><td>{t("admin.largestRace", "Largest race (riders)")}</td><td>{u.maxRidersPerRace}</td><td>{limit("limit.riders")}</td></tr>
              <tr><td>{t("admin.storage", "Storage")} ({t("admin.partial", "partial: Studio files only")})</td><td>{bytes(Number(u.storageBytes))}</td><td>{limit("limit.storageMb", " MB")}</td></tr>
            </tbody>
          </table>
        </div>
      </div>
      <div className={styles.card}>
        <h2>{t("admin.entitlements", "Entitlements")}</h2>
        <div className={styles.seg}>
          {d.catalog.filter((e) => e.kind === "boolean").map((e) => (
            <span key={e.key} className={styles.tag} data-tone={d.effective[e.key] ? "ok" : "off"}>
              {e.label}: {d.effective[e.key] ? t("admin.on", "on") : t("admin.off", "off")}{d.effective[e.key] !== d.values[e.key] ? ` (${t("admin.offGlobally", "off globally")})` : ""}
            </span>
          ))}
        </div>
        <div style={{ marginTop: 12 }}>
          {edit ? <Editor customer={{ id, name: d.account.name }} onClose={() => setEdit(false)} /> : <Button variant="primary" size="sm" onClick={() => setEdit(true)}>{t("admin.editEntitlements", "Edit entitlements")}</Button>}
        </div>
      </div>
    </section>
  );
}

interface User { id: string; email: string | null; name: string; isActive: boolean; createdAt: string; organizations: number; racesOwned: number; platformAdmin: boolean }

export function Users() {
  const { t } = useTranslation();
  const [active, setActive] = useState("");
  const p = usePaged<User>("/admin/users", "users", { active });
  return (
    <section>
      <Bar p={p}>
        <Select label={t("admin.active", "Active")} value={active} set={setActive} options={["true", "false"]} labels={{ true: t("admin.yes", "yes"), false: t("admin.no", "no") }} />
      </Bar>
      <Results p={p} empty={t("admin.empty.users", "No users match.")}>
        <table className={styles.table}>
          <thead><tr><th>{t("admin.name", "Name")}</th><th>{t("admin.email", "Email")}</th><th>{t("admin.active", "Active")}</th><th>{t("admin.orgs", "Organizations")}</th><th>{t("admin.racesOwned", "Races owned")}</th><th>{t("admin.createdCol", "Created")}</th><th>{t("admin.platformAdmin", "Platform admin")}</th></tr></thead>
          <tbody>
            {p.rows.map((x) => (
              <tr key={x.id}>
                <td dir="auto">{x.name}</td><td dir="ltr">{x.email ?? "—"}</td>
                <td>{x.isActive ? t("admin.yes", "yes") : t("admin.no", "no")}</td>
                <td>{x.organizations}</td><td>{x.racesOwned}</td><td>{day(x.createdAt)}</td>
                <td>{x.platformAdmin ? <span className={styles.tag} data-tone="ok">{t("admin.yes", "yes")}</span> : ""}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Results>
    </section>
  );
}

interface Race { uuid: string; name: string; date: string; status: string | null; raceType: string | null; publishedAt: string | null; ownerEmail: string; accountName: string | null; riders: number }

export function Races() {
  const { t } = useTranslation();
  const [status, setStatus] = useState("");
  const [published, setPublished] = useState("");
  const [deleted, setDeleted] = useState("");
  const p = usePaged<Race>("/admin/races", "races", { status, published, deleted });
  return (
    <section>
      <Bar p={p}>
        <Select label={t("admin.status", "Status")} value={status} set={setStatus} options={["upcoming", "running", "finished"]} />
        <Select label={t("admin.published", "Published")} value={published} set={setPublished} options={["true", "false"]} labels={{ true: t("admin.yes", "yes"), false: t("admin.no", "no") }} />
        <Select label={t("admin.deleted", "Deleted")} value={deleted} set={setDeleted} options={["true"]} labels={{ true: t("admin.yes", "yes") }} />
      </Bar>
      <Results p={p} empty={t("admin.empty.races", "No races match.")}>
        <table className={styles.table}>
          <thead><tr><th>{t("admin.name", "Name")}</th><th>{t("admin.date", "Date")}</th><th>{t("admin.status", "Status")}</th><th>{t("admin.type", "Type")}</th><th>{t("admin.riders", "Riders")}</th><th>{t("admin.owner", "Owner")}</th><th>{t("admin.customer", "Customer")}</th><th>{t("admin.published", "Published")}</th></tr></thead>
          <tbody>
            {p.rows.map((r) => (
              <tr key={r.uuid}>
                <td dir="auto">{r.name}</td><td>{r.date}</td><td>{r.status ?? "—"}</td><td>{r.raceType ?? "MTB"}</td><td>{r.riders}</td>
                <td dir="ltr">{r.ownerEmail}</td><td dir="auto">{r.accountName ?? "—"}</td><td>{day(r.publishedAt)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Results>
    </section>
  );
}
