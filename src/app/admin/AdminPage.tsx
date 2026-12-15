/** Platform administration, slice 1: Customers + entitlement editor. The server decides who may open it. */
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "@/services/live/liveClient";
import type { EntitlementDef, EntitlementValue } from "../../shared/entitlements";

interface Customer { id: string; type: string; name: string; status: string; members: number; races: number }
interface Ent { catalog: EntitlementDef[]; values: Record<string, EntitlementValue>; effective: Record<string, EntitlementValue> }

const msg = (e: unknown) => (e instanceof Error ? e.message : "Failed");

function Editor({ customer, onClose }: { customer: Customer; onClose: () => void }) {
  const [ent, setEnt] = useState<Ent | null>(null);
  const [draft, setDraft] = useState<Record<string, EntitlementValue>>({});
  const [status, setStatus] = useState("");
  useEffect(() => {
    api<Ent>("GET", `/admin/customers/${customer.id}/entitlements`).then((e) => { setEnt(e); setDraft(e.values); }).catch((e) => setStatus(msg(e)));
  }, [customer.id]);
  if (!ent) return <p role="status">{status || "Loading…"}</p>;
  const save = async () => {
    const changed = Object.fromEntries(ent.catalog.filter((d) => draft[d.key] !== ent.values[d.key]).map((d) => [d.key, draft[d.key] ?? null]));
    if (!Object.keys(changed).length) return setStatus("No changes");
    try {
      const next = await api<Ent>("PUT", `/admin/customers/${customer.id}/entitlements`, { values: changed });
      setEnt(next); setDraft(next.values); setStatus("Saved");
    } catch (e) { setStatus(msg(e)); }
  };
  return (
    <section aria-label={`Entitlements for ${customer.name}`}>
      <h2>{customer.name}</h2>
      {ent.catalog.map((d) => (
        <label key={d.key} style={{ display: "block", margin: "8px 0" }}>
          {d.kind === "boolean" ? (
            <input type="checkbox" checked={draft[d.key] === true} onChange={(e) => setDraft({ ...draft, [d.key]: e.target.checked })} />
          ) : (
            <input type="number" min={d.min} max={d.max} value={typeof draft[d.key] === "number" ? (draft[d.key] as number) : ""} style={{ width: 110 }}
              onChange={(e) => setDraft({ ...draft, [d.key]: e.target.value === "" ? null : Number(e.target.value) })} />
          )}{" "}
          {d.label}
          {ent.effective[d.key] !== draft[d.key] && ent.values[d.key] === draft[d.key] && <em> (off globally)</em>}
          {!d.enforced && d.kind === "integer" && <em> (not enforced yet)</em>}
        </label>
      ))}
      <button onClick={save}>Save</button> <button onClick={onClose}>Close</button> <span role="status">{status}</span>
    </section>
  );
}

export default function AdminPage() {
  const [allowed, setAllowed] = useState<boolean | null>(null);
  const [list, setList] = useState<Customer[]>([]);
  const [q, setQ] = useState("");
  const [open, setOpen] = useState<Customer | null>(null);
  const [error, setError] = useState("");
  useEffect(() => { api<{ platformAdmin: boolean }>("GET", "/admin/me").then((r) => setAllowed(r.platformAdmin)).catch(() => setAllowed(false)); }, []);
  useEffect(() => {
    if (!allowed) return;
    api<{ customers: Customer[] }>("GET", `/admin/customers?q=${encodeURIComponent(q)}`).then((r) => setList(r.customers)).catch((e) => setError(msg(e)));
  }, [allowed, q]);
  if (allowed === null) return <p role="status">Loading…</p>;
  if (!allowed) return <p>Not found. <Link to="/main">Back</Link></p>;
  return (
    <main style={{ padding: 16, maxWidth: 900, margin: "0 auto" }}>
      <h1>Administration · Customers</h1>
      <input aria-label="Search customers" placeholder="Search" value={q} onChange={(e) => setQ(e.target.value)} />
      {error && <p role="alert">{error}</p>}
      <table>
        <thead><tr><th>Name</th><th>Type</th><th>Status</th><th>Members</th><th>Races</th><th /></tr></thead>
        <tbody>
          {list.map((c) => (
            <tr key={c.id}><td>{c.name}</td><td>{c.type}</td><td>{c.status}</td><td>{c.members}</td><td>{c.races}</td>
              <td><button onClick={() => setOpen(c)}>Entitlements</button></td></tr>
          ))}
        </tbody>
      </table>
      {open && <Editor customer={open} onClose={() => setOpen(null)} />}
    </main>
  );
}
