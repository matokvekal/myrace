/** Platform administration: Customers · Users · Races (read-only lists; entitlements editable). The server decides who may open it. */
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "@/services/live/liveClient";
import { Customers, Races, Users } from "./AdminLists";

const TABS = { Customers, Users, Races } as const;

export default function AdminPage() {
  const [allowed, setAllowed] = useState<boolean | null>(null);
  const [tab, setTab] = useState<keyof typeof TABS>("Customers");
  useEffect(() => { api<{ platformAdmin: boolean }>("GET", "/admin/me").then((r) => setAllowed(r.platformAdmin)).catch(() => setAllowed(false)); }, []);
  if (allowed === null) return <p role="status">Loading…</p>;
  if (!allowed) return <p>Not found. <Link to="/main">Back</Link></p>;
  const View = TABS[tab];
  return (
    <main style={{ padding: 16, maxWidth: 1000, margin: "0 auto" }}>
      <h1>Administration</h1>
      <div role="tablist">
        {(Object.keys(TABS) as (keyof typeof TABS)[]).map((k) => (
          <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)} style={{ fontWeight: tab === k ? 700 : 400 }}>{k}</button>
        ))}
      </div>
      <View />
    </main>
  );
}
