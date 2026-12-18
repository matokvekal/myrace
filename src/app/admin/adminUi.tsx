/** Shared bits of the admin screens: paged loading, search/filter bar, loading / error / empty states. Styles are the Studio's. */
import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import Button from "@/components/ui/Button";
import { api } from "@/services/live/liveClient";
import styles from "../studio/studio.module.css";

export const PAGE_SIZE = 25;
export const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));
export const day = (v: unknown) => (v ? String(v).slice(0, 10) : "—");
export const dateTime = (v: unknown) => (v ? String(v).replace("T", " ").slice(0, 16) : "—");

export function bytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

export function usePaged<T>(path: string, key: string, filters: Record<string, string>) {
  const [q, setQ] = useState("");
  const [page, setPage] = useState(1);
  const [rows, setRows] = useState<T[]>([]);
  const [extra, setExtra] = useState<Record<string, unknown>>({});
  const [total, setTotal] = useState(0);
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");
  const [error, setError] = useState("");
  const [turn, setTurn] = useState(0);
  const f = JSON.stringify(filters);
  useEffect(() => setPage(1), [q, f]);
  useEffect(() => {
    const qs = new URLSearchParams({ q, page: String(page), pageSize: String(PAGE_SIZE), ...Object.fromEntries(Object.entries(filters).filter(([, v]) => v)) });
    let live = true;
    setState("loading");
    api<Record<string, unknown>>("GET", `${path}?${qs}`)
      .then((r) => { if (live) { setRows(r[key] as T[]); setTotal(r.total as number); setExtra(r); setState("ready"); } })
      .catch((e) => { if (live) { setError(errText(e)); setState("error"); } });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path, key, q, page, f, turn]);
  const retry = useCallback(() => setTurn((n) => n + 1), []);
  return { q, setQ, page, setPage, rows, total, extra, state, error, retry };
}

type Paged = Pick<ReturnType<typeof usePaged>, "q" | "setQ" | "page" | "setPage" | "total" | "state" | "error" | "retry">;

export function Bar({ p, children }: { p: Paged; children?: React.ReactNode }) {
  const { t } = useTranslation();
  const pages = Math.max(1, Math.ceil(p.total / PAGE_SIZE));
  return (
    <div className={styles.card}>
      <div className={styles.row}>
        <div className={styles.grow}>
          <input aria-label={t("admin.search", "Search")} placeholder={t("admin.search", "Search")} value={p.q} onChange={(e) => p.setQ(e.target.value)} />
        </div>
        {children}
      </div>
      <div className={styles.between} style={{ marginTop: 10 }}>
        <span className={styles.muted} role="status">
          {p.state === "loading" ? t("admin.loading", "Loading…") : t("admin.count", "{{n}} found · page {{page}} of {{pages}}", { n: p.total, page: p.page, pages })}
        </span>
        <span className={styles.row}>
          <Button variant="secondary" size="sm" disabled={p.page <= 1} onClick={() => p.setPage(p.page - 1)}>{t("admin.prev", "Previous")}</Button>
          <Button variant="secondary" size="sm" disabled={p.page >= pages} onClick={() => p.setPage(p.page + 1)}>{t("admin.next", "Next")}</Button>
        </span>
      </div>
    </div>
  );
}

export function Select({ label, value, set, options, labels }: { label: string; value: string; set: (v: string) => void; options: string[]; labels?: Record<string, string> }) {
  const { t } = useTranslation();
  return (
    <div style={{ minWidth: 150 }}>
      <select aria-label={label} value={value} onChange={(e) => set(e.target.value)}>
        <option value="">{label}: {t("admin.all", "all")}</option>
        {options.map((o) => <option key={o} value={o}>{labels?.[o] ?? o}</option>)}
      </select>
    </div>
  );
}

/** Loading / error (with retry) / empty, else the table. */
export function Results({ p, empty, children }: { p: Paged; empty: string; children: React.ReactNode }) {
  const { t } = useTranslation();
  if (p.state === "error")
    return (
      <div className={styles.banner} role="alert" dir="auto">
        {p.error} <Button variant="secondary" size="sm" onClick={p.retry}>{t("admin.retry", "Try again")}</Button>
      </div>
    );
  if (p.state === "ready" && p.total === 0) return <div className={styles.card}><p className={styles.muted}>{empty}</p></div>;
  return <div className={`${styles.card} ${styles.scroll}`} aria-busy={p.state === "loading"}>{children}</div>;
}
