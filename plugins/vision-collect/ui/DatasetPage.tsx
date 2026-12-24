/** Private administration of the collected datasets: what was gathered, what is missing, export and delete. */
import React, { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../../../src/app/services/live/liveClient";
import styles from "./collect.module.css";

export interface DatasetSummary {
  raceUuid: string;
  name: string;
  date: string | null;
  cameras: { cameraId: string; name: string; position: string; connected: boolean; pendingUploads: number; lastSeenAt: string }[];
  crossings: number;
  images: number;
  bytes: number;
  missedCrossings: number;
  partialCrossings: number;
  gaps: number;
  ambiguous: number;
  rejected: number;
}

export interface StorageInfo { dir: string; usedMb: number; quotaMb: number; freeDiskMb: number | null; minFreeMb: number }

const SERVER = String(import.meta.env.VITE_SERVER_URL ?? "").replace(/\/$/, "");
const mb = (b: number) => (b >= 1024 ** 3 ? `${(b / 1024 ** 3).toFixed(2)} GB` : `${(b / 1024 ** 2).toFixed(1)} MB`);

export default function DatasetPage() {
  const [list, setList] = useState<DatasetSummary[] | null>(null);
  const [error, setError] = useState("");
  const [storage, setStorage] = useState<StorageInfo | null>(null);
  const load = useCallback(() => {
    api<{ datasets: DatasetSummary[]; storage?: StorageInfo }>("GET", "/collect/races").then((r) => { setList(r.datasets); setStorage(r.storage ?? null); setError(""); }, (e: Error & { status?: number }) => setError(e.status === 404 ? "Not available." : e.message));
  }, []);
  useEffect(load, [load]);

  const download = async (raceUuid: string) => {
    try {
      const { path } = await api<{ path: string }>("POST", `/collect/races/${raceUuid}/export-ticket`);
      window.location.assign(`${SERVER}${path}`);
    } catch (e) { setError((e as Error).message); }
  };
  const remove = async (d: DatasetSummary) => {
    if (window.prompt(`Delete every picture and annotation of "${d.name}"? This cannot be undone. Type DELETE.`) !== "DELETE") return;
    try { await api("DELETE", `/collect/races/${d.raceUuid}`); load(); } catch (e) { setError((e as Error).message); }
  };

  return (
    <div className={styles.datasets} dir="ltr">
      <header><h1>VISION COLLECT datasets</h1><button type="button" onClick={load}>Refresh</button><Link to="/main">My Races</Link></header>
      {error && <p className={styles.error} role="alert">{error}</p>}
      {storage && (
        <p data-testid="dataset-storage">
          Server folder <code>{storage.dir}</code> · {mb(storage.usedMb * 1024 ** 2)} of {mb(storage.quotaMb * 1024 ** 2)} used
          {storage.freeDiskMb !== null && <> · {mb(storage.freeDiskMb * 1024 ** 2)} free on disk (uploads stop below {mb(storage.minFreeMb * 1024 ** 2)})</>}
        </p>
      )}
      {list?.length === 0 && <p>Nothing collected yet.</p>}
      {list?.map((d) => (
        <section key={d.raceUuid} data-testid="dataset">
          <h2 dir="auto">{d.name} <small>{d.date}</small></h2>
          <dl>
            <div><dt>Devices</dt><dd>{d.cameras.filter((c) => c.connected).length} connected / {d.cameras.length}</dd></div>
            <div><dt>Crossings</dt><dd>{d.crossings}</dd></div>
            <div><dt>Images</dt><dd>{d.images}</dd></div>
            <div><dt>Size</dt><dd>{mb(d.bytes)}</dd></div>
            <div><dt>Waiting on phones</dt><dd>{d.cameras.reduce((n, c) => n + c.pendingUploads, 0)}</dd></div>
            <div><dt>Crossings without pictures</dt><dd>{d.missedCrossings} (+{d.partialCrossings} partial)</dd></div>
            <div><dt>Capture gaps</dt><dd>{d.gaps}</dd></div>
            <div><dt>Ambiguous / rejected</dt><dd>{d.ambiguous} / {d.rejected}</dd></div>
          </dl>
          <ul>
            {d.cameras.map((c) => <li key={c.cameraId}>{c.name} · {c.connected ? "connected" : `last seen ${new Date(c.lastSeenAt).toLocaleString()}`} · {c.pendingUploads} waiting</li>)}
          </ul>
          <button type="button" onClick={() => void download(d.raceUuid)}>Export (.tar)</button>
          <button type="button" className={styles.danger} onClick={() => void remove(d)}>Delete dataset</button>
        </section>
      ))}
    </div>
  );
}
