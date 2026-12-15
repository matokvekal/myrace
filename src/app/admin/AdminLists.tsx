/** Read-only admin lists: Customers (+ detail with usage), Users, Races. Paged, searchable, filterable. */
import { useEffect, useState } from "react";
import { api } from "@/services/live/liveClient";
import { Editor, type Ent } from "./AdminEditor";

const SIZE = 25;
const msg = (e: unknown) => (e instanceof Error ? e.message : "Failed");
const day = (v: unknown) => (v ? String(v).slice(0, 10) : "—");

interface Paged<T> { rows: T[]; total: number }

/** Search + filters + page → rows. `key` names the array in the answer. */
function usePaged<T>(path: string, key: string, filters: Record<string, string>) {
  const [q, setQ] = useState("");
  const [page, setPage] = useState(1);
  const [data, setData] = useState<Paged<T>>({ rows: [], total: 0 });
  const [error, setError] = useState("");
  const f = JSON.stringify(filters);
  useEffect(() => setPage(1), [q, f]);
  useEffect(() => {
    const qs = new URLSearchParams({ q, page: String(page), pageSize: String(SIZE), ...Object.fromEntries(Object.entries(filters).filter(([, v]) => v)) });
    let live = true;
    api<Record<string, unknown>>("GET", `${path}?${qs}`)
      .then((r) => live && (setError(""), setData({ rows: r[key] as T[], total: r.total as number })))
      .catch((e) => live && setError(msg(e)));
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path, key, q, page, f]);
  return { q, setQ, page, setPage, data, error };
}

function Bar({ p, children }: { p: ReturnType<typeof usePaged<never>>; children?: React.ReactNode }) {
  const pages = Math.max(1, Math.ceil(p.data.total / SIZE));
  return (
    <div>
      <input aria-label="Search" placeholder="Search" value={p.q} onChange={(e) => p.setQ(e.target.value)} /> {children}
      <span> {p.data.total} found · page {p.page}/{pages} </span>
      <button disabled={p.page <= 1} onClick={() => p.setPage(p.page - 1)}>Prev</button>{" "}
      <button disabled={p.page >= pages} onClick={() => p.setPage(p.page + 1)}>Next</button>
      {p.error && <p role="alert">{p.error}</p>}
    </div>
  );
}

const Select = ({ label, value, set, options }: { label: string; value: string; set: (v: string) => void; options: string[] }) => (
  <select aria-label={label} value={value} onChange={(e) => set(e.target.value)}>
    <option value="">{label}: all</option>
    {options.map((o) => <option key={o} value={o}>{o}</option>)}
  </select>
);

interface Customer { id: string; type: string; name: string; status: string; members: number; races: number }

export function Customers() {
  const [type, setType] = useState("");
  const [status, setStatus] = useState("");
  const p = usePaged<Customer>("/admin/customers", "customers", { type, status });
  const [open, setOpen] = useState<string | null>(null);
  if (open) return <CustomerDetail id={open} onClose={() => setOpen(null)} />;
  return (
    <section>
      <Bar p={p as never}>
        <Select label="Type" value={type} set={setType} options={["personal", "organization"]} />
        <Select label="Status" value={status} set={setStatus} options={["pending", "active", "suspended"]} />
      </Bar>
      <table>
        <thead><tr><th>Name</th><th>Type</th><th>Status</th><th>Members</th><th>Races</th><th /></tr></thead>
        <tbody>
          {p.data.rows.map((c) => (
            <tr key={c.id}><td>{c.name}</td><td>{c.type}</td><td>{c.status}</td><td>{c.members}</td><td>{c.races}</td>
              <td><button onClick={() => setOpen(c.id)}>Details</button></td></tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

interface Detail extends Ent {
  account: { id: string; name: string; type: string; status: string; slug: string | null; description: string; contact: string; createdAt: string };
  usage: Record<string, number | string | null>;
}

/** Usage next to the configured limit. Limits are recorded, not enforced yet. */
const USAGE_ROWS: [string, string, string | null][] = [
  ["Races", "races", "limit.races"],
  ["Largest race (riders)", "maxRidersPerRace", "limit.riders"],
  ["Storage (bytes)", "storageBytes", "limit.storageMb"],
];

function CustomerDetail({ id, onClose }: { id: string; onClose: () => void }) {
  const [d, setD] = useState<Detail | null>(null);
  const [error, setError] = useState("");
  const [edit, setEdit] = useState(false);
  useEffect(() => { api<Detail>("GET", `/admin/customers/${id}`).then(setD).catch((e) => setError(msg(e))); }, [id, edit]);
  if (!d) return <p role="status">{error || "Loading…"}</p>;
  const u = d.usage;
  return (
    <section>
      <button onClick={onClose}>← Customers</button>
      <h2>{d.account.name}</h2>
      <p>{d.account.type} · {d.account.status} · created {day(d.account.createdAt)} · last activity {day(u.lastActivity)}</p>
      <h3>Usage</h3>
      <ul>
        <li>Members: {u.members}</li>
        <li>Races: {u.races} ({u.racesRunning} running, {u.racesPublished} published)</li>
        <li>Riders in all races: {u.riders}</li>
      </ul>
      <table aria-label="Usage and limits">
        <thead><tr><th>Resource</th><th>Used</th><th>Limit (not enforced)</th></tr></thead>
        <tbody>
          {USAGE_ROWS.map(([label, field, key]) => (
            <tr key={field}><td>{label}</td><td>{u[field]}</td>
              <td>{key && d.values[key] != null ? (key === "limit.storageMb" ? `${d.values[key]} MB` : String(d.values[key])) : "unlimited"}</td></tr>
          ))}
        </tbody>
      </table>
      <h3>Entitlements</h3>
      <ul>
        {d.catalog.filter((e) => e.kind === "boolean").map((e) => (
          <li key={e.key}>{e.label}: {d.values[e.key] ? "on" : "off"}{d.effective[e.key] !== d.values[e.key] ? " (off globally)" : ""}</li>
        ))}
      </ul>
      {edit ? <Editor customer={{ id, name: d.account.name }} onClose={() => setEdit(false)} /> : <button onClick={() => setEdit(true)}>Edit entitlements</button>}
    </section>
  );
}

interface User { id: string; email: string | null; name: string; isActive: boolean; createdAt: string; organizations: number; racesOwned: number; platformAdmin: boolean }

export function Users() {
  const [active, setActive] = useState("");
  const p = usePaged<User>("/admin/users", "users", { active });
  return (
    <section>
      <Bar p={p as never}><Select label="Active" value={active} set={setActive} options={["true", "false"]} /></Bar>
      <table>
        <thead><tr><th>Name</th><th>Email</th><th>Active</th><th>Orgs</th><th>Races owned</th><th>Created</th><th>Platform admin</th></tr></thead>
        <tbody>
          {p.data.rows.map((x) => (
            <tr key={x.id}><td>{x.name}</td><td>{x.email ?? "—"}</td><td>{x.isActive ? "yes" : "no"}</td><td>{x.organizations}</td><td>{x.racesOwned}</td><td>{day(x.createdAt)}</td><td>{x.platformAdmin ? "yes" : ""}</td></tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

interface Race { uuid: string; name: string; date: string; status: string | null; raceType: string | null; createdAt: string; publishedAt: string | null; deletedAt: string | null; ownerEmail: string; accountName: string | null; riders: number }

export function Races() {
  const [status, setStatus] = useState("");
  const [published, setPublished] = useState("");
  const [deleted, setDeleted] = useState("");
  const p = usePaged<Race>("/admin/races", "races", { status, published, deleted });
  return (
    <section>
      <Bar p={p as never}>
        <Select label="Status" value={status} set={setStatus} options={["upcoming", "running", "finished"]} />
        <Select label="Published" value={published} set={setPublished} options={["true", "false"]} />
        <Select label="Deleted" value={deleted} set={setDeleted} options={["true"]} />
      </Bar>
      <table>
        <thead><tr><th>Name</th><th>Date</th><th>Status</th><th>Type</th><th>Riders</th><th>Owner</th><th>Customer</th><th>Published</th></tr></thead>
        <tbody>
          {p.data.rows.map((r) => (
            <tr key={r.uuid}><td>{r.name}</td><td>{r.date}</td><td>{r.status ?? "—"}</td><td>{r.raceType ?? "MTB"}</td><td>{r.riders}</td><td>{r.ownerEmail}</td><td>{r.accountName ?? "—"}</td><td>{day(r.publishedAt)}</td></tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
