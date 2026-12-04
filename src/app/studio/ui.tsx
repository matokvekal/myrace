import React, { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "react-toastify";
import type { Status } from "./api";
import styles from "./studio.module.css";

/** Loads once and on `reload()`. `key` change = another thing: the old data is dropped. */
export function useLoad<T>(load: () => Promise<T>, key: string) {
  const [state, setState] = useState<{ key: string; data: T | null; error: string | null }>({ key, data: null, error: null });
  const [turn, setTurn] = useState(0);
  const loader = useRef(load);
  loader.current = load;
  useEffect(() => {
    let alive = true;
    loader.current()
      .then((data) => alive && setState({ key, data, error: null }))
      .catch((e: Error) => alive && setState({ key, data: null, error: e.message }));
    return () => {
      alive = false;
    };
  }, [key, turn]);
  const reload = useCallback(() => setTurn((n) => n + 1), []);
  const current = state.key === key;
  return { data: current ? state.data : null, error: current ? state.error : null, reload };
}

/** One action at a time; a refusal is shown, never swallowed. Returns true when it worked. */
export function useAction() {
  const [busy, setBusy] = useState(false);
  const running = useRef(false);
  const run = useCallback(async (action: () => Promise<unknown>, done?: string): Promise<boolean> => {
    if (running.current) return false;
    running.current = true;
    setBusy(true);
    try {
      await action();
      if (done) toast.success(done);
      return true;
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
      return false;
    } finally {
      running.current = false;
      setBusy(false);
    }
  }, []);
  return { busy, run };
}

export function StatusTag({ status }: { status: Status }) {
  const { t } = useTranslation();
  const label =
    status === "published" ? t("studio.status.published", "Published") : status === "changed" ? t("studio.status.changed", "Changes not published") : t("studio.status.draft", "Draft");
  return <span className={styles.tag} data-tone={status === "published" ? "ok" : status === "changed" ? "warn" : "off"}>{label}</span>;
}

export function Check({ label, checked, onChange, disabled }: { label: React.ReactNode; checked: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  return (
    <label className={styles.check}>
      <input type="checkbox" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      <span>{label}</span>
    </label>
  );
}

export function Field({ label, children }: { label: React.ReactNode; children: React.ReactNode }) {
  return (
    <label className={styles.field}>
      {label}
      {children}
    </label>
  );
}

export function Loading({ error }: { error: string | null }) {
  const { t } = useTranslation();
  return error ? <div className={styles.banner} data-tone="bad" role="alert" dir="auto">{error}</div> : <p className={styles.muted}>{t("studio.loading", "Loading…")}</p>;
}
