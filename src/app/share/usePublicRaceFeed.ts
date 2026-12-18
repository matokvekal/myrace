/**
 * The spectator page's data (0.3.4): the public race + its refresh loop.
 * Plain GETs of the public endpoints only (no session, no socket, no IndexedDB).
 *
 *  - Refresh delay from publicRefresh.ts (≈30 s while a wave runs, 5 min between
 *    waves, none once guest polling has closed).
 *  - Never two requests at once: a refresh asked while one is in flight joins it.
 *  - Paused while the tab is hidden; returning revalidates if the data is older
 *    than 15 s. Manual Refresh is throttled (10 s).
 *  - 410 from /changes (window closed): load the race one last time, then stop.
 *  - 2.0: `liveTab` (LIVE tab open) refreshes every 10 s while a wave runs; switching to it
 *    revalidates at once when the data is older than that. `clockOffsetMs` = server clock −
 *    device clock (from each answer's `serverTime`), for the race clock.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { fetchPublicChanges, fetchPublicRace, fetchPublicSeq, PublicApiError, type PublicPolling } from "@/services/live/publicRace";
import type { SharedCategory, SharedRace, SharedRider } from "../../shared/race/state";
import type { CategoryApprovalView, ResultsApprovalView } from "../../shared/race/approval";
import type { BroadcastStamp } from "../../shared/broadcast/studio";
import { scheduledStartMs } from "../../shared/race/guestPolling";
import { PUBLIC_FOCUS_REVALIDATE_MIN_MS, PUBLIC_MANUAL_REFRESH_MIN_MS, PUBLIC_RATE_LIMITED_MS, PUBLIC_RESULTS_STATUS_MS, publicRefreshDelay } from "./publicRefresh";

export type PublicRider = Partial<SharedRider>;

/** Ignore clock-offset changes smaller than this (no re-render for network jitter). */
const CLOCK_OFFSET_JITTER_MS = 250;

/** Status a running category shows once the LIVE window has expired (the data keeps "running"). */
export const LIVE_ENDED_STATUS = "unfinished";

/** TV (no hands on it): lastSeq check interval once the live window is closed. */
export const TV_SEQ_CHECK_MS = 30_000;

/** A connected TV starts refreshing this long before the scheduled start (TV Connect). */
export const CONNECTED_WAKE_MS = 60 * 60 * 1000;

/**
 * `connected` = a TV paired through TV Connect, left on for days: it sends NOTHING once the race is
 * finished, deleted or unpublished, or while its start is more than an hour away.
 */
export function usePublicRaceFeed(token: string, opts: { liveTab?: boolean; resultsTab?: boolean; tv?: boolean; connected?: boolean } = {}) {
  const connected = !!opts.connected;
  const [gone, setGone] = useState(false);
  const [tvConnect, setTvConnect] = useState(false);
  const [, setWoken] = useState(0);
  const seqCheckMs = opts.tv ? TV_SEQ_CHECK_MS : PUBLIC_RESULTS_STATUS_MS;
  const liveTab = !!opts.liveTab;
  const resultsTab = !!opts.resultsTab;
  const [race, setRace] = useState<Partial<SharedRace> | null>(null);
  const [categories, setCategories] = useState<Map<string, SharedCategory>>(new Map());
  const [riders, setRiders] = useState<Map<string, PublicRider>>(new Map());
  const [polling, setPolling] = useState<PublicPolling | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [offline, setOffline] = useState(false);
  const [updatedAt, setUpdatedAt] = useState<number | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [clockOffsetMs, setClockOffsetMs] = useState(0);
  const noteServerTime = useCallback((serverTime: number | undefined, sentAt: number) => {
    if (typeof serverTime !== "number" || !Number.isFinite(serverTime)) return;
    const offset = Math.round(serverTime - (sentAt + Date.now()) / 2);
    setClockOffsetMs((o) => (Math.abs(o - offset) < CLOCK_OFFSET_JITTER_MS ? o : offset));
  }, []);
  /** 0.3.5: VALID official approvals by category uuid (the server sends only those). */
  const [approvals, setApprovals] = useState<Map<string, CategoryApprovalView>>(new Map());
  /** 1.2.1: the race-wide approval, valid only (RESULTS OFFICIAL); null = PROVISIONAL. */
  const [resultsApproval, setResultsApproval] = useState<ResultsApprovalView | null>(null);
  const setApprovalList = (list: CategoryApprovalView[] | undefined) =>
    setApprovals(new Map((list ?? []).filter((a) => a.status === "approved").map((a) => [a.categoryUuid, a])));

  /** Broadcast Studio revision and when the server last confirmed it; null = no Studio content. */
  const [broadcast, setBroadcast] = useState<(BroadcastStamp & { at: number }) | null>(null);
  const noteBroadcast = useCallback((b: BroadcastStamp | undefined) => setBroadcast(b ? { rev: b.rev, stopped: b.stopped, at: Date.now() } : null), []);

  const seq = useRef(0);
  const loaded = useRef(false);
  const pollingOpen = useRef(false);
  const inFlight = useRef<Promise<void> | null>(null);
  const lastRequest = useRef(0);
  /** The last answer was 429 (rate limit per IP): the next automatic poll waits a full window. */
  const rateLimited = useRef(false);

  const loadAll = useCallback(async () => {
    const sentAt = Date.now();
    const r = await fetchPublicRace(token);
    noteServerTime(r.serverTime, sentAt);
    noteBroadcast(r.broadcast);
    seq.current = r.lastSeq;
    loaded.current = true;
    pollingOpen.current = !!r.polling?.open;
    setRace(r.race);
    setCategories(new Map(r.categories.map((c) => [c.uuid, c])));
    setRiders(new Map(r.riders.filter((x) => x.uuid).map((x) => [x.uuid!, x])));
    setApprovalList(r.approvals);
    setResultsApproval(r.resultsApproval?.status === "approved" ? r.resultsApproval : null);
    setPolling(r.polling);
    setTvConnect(r.tvConnect === true);
  }, [token, noteServerTime, noteBroadcast]);

  const loadChanges = useCallback(async () => {
    try {
      const sentAt = Date.now();
      const ch = await fetchPublicChanges(token, seq.current);
      noteServerTime(ch.serverTime, sentAt);
      noteBroadcast(ch.broadcast);
      if (ch.full) {
        seq.current = ch.lastSeq;
        setRace(ch.race ?? null);
        setCategories(new Map((ch.categories ?? []).map((c) => [c.uuid, c])));
        setRiders(new Map((ch.riders ?? []).filter((x) => x.uuid).map((x) => [x.uuid!, x])));
      } else if (!ch.unchanged) {
        seq.current = ch.lastSeq;
        if (ch.race) setRace(ch.race);
        if (ch.categories?.length) setCategories((m) => { const n = new Map(m); for (const c of ch.categories!) n.set(c.uuid, c); return n; });
        if (ch.riders?.length) setRiders((m) => { const n = new Map(m); for (const r of ch.riders!) if (r.uuid) n.set(r.uuid, r); return n; });
      }
      // Every answer with changes carries the full (small) approval list; an older API sends none.
      if (!ch.unchanged && ch.approvals) setApprovalList(ch.approvals);
      if (!ch.unchanged && ch.resultsApproval !== undefined) setResultsApproval(ch.resultsApproval?.status === "approved" ? ch.resultsApproval : null);
      pollingOpen.current = !!ch.polling?.open;
      setPolling(ch.polling);
    } catch (e) {
      if (e instanceof PublicApiError && e.status === 410) {
        // Live updates ended: the race one last time (always readable), then no more polling.
        await loadAll();
        pollingOpen.current = false;
        setPolling((p) => (p ? { ...p, open: false } : p));
        return;
      }
      throw e;
    }
  }, [token, loadAll, noteServerTime, noteBroadcast]);

  /** One request at a time; a call while one runs returns that one. */
  const fetchNow = useCallback((): Promise<void> => {
    if (inFlight.current) return inFlight.current;
    lastRequest.current = Date.now();
    setRefreshing(true);
    const p = (async () => {
      try {
        if (loaded.current && pollingOpen.current) await loadChanges();
        else await loadAll();
        rateLimited.current = false;
        setUpdatedAt(Date.now());
        setOffline(false);
        setError(null);
      } catch (e) {
        rateLimited.current = e instanceof PublicApiError && e.status === 429;
        if (e instanceof PublicApiError && e.status === 404) setGone(true);
        if (!loaded.current) {
          setError(e instanceof PublicApiError && e.status === 404 ? "This race link is not valid or the race was removed." : e instanceof Error ? e.message : String(e));
        } else setOffline(true); // keep showing the last results
      } finally {
        lastRequest.current = Date.now(); // throttles count from the answer, not the ask
        inFlight.current = null;
        setRefreshing(false);
      }
    })();
    inFlight.current = p;
    return p;
  }, [loadAll, loadChanges]);

  // Open the race (always allowed — also once it is finished).
  useEffect(() => {
    seq.current = 0;
    loaded.current = false;
    void fetchNow();
  }, [fetchNow]);

  // The LIVE window ran out (24 h after the start, server-decided) and the race was never finished:
  // a wave still "running" in the data is shown as NOT FINISHED, never as active. Read-time only.
  const liveEnded = !!polling && !polling.open && !!race && race.status !== "finished";
  const categoryList = useMemo(
    () => [...categories.values()].map((c) => (liveEnded && c.status === "running" ? ({ ...c, status: LIVE_ENDED_STATUS } as unknown as SharedCategory) : c)),
    [categories, liveEnded],
  );
  // Connected TV, nobody started yet: wait on a local timer until an hour before the start.
  const start = connected && race && race.status !== "finished" && !categoryList.some((c) => c.status === "running" || c.startedAt != null) ? scheduledStartMs(race, categoryList) : null;
  const sleepMs = start === null ? 0 : Math.max(0, start - CONNECTED_WAKE_MS - Date.now());
  const asleep = sleepMs > 0;
  useEffect(() => {
    if (!asleep) return;
    const t = setTimeout(() => setWoken((n) => n + 1), Math.min(sleepMs, 2 ** 31 - 1));
    return () => clearTimeout(t);
  }, [asleep, start]); // eslint-disable-line react-hooks/exhaustive-deps
  const idle = connected && (gone || asleep);
  const delay = idle ? null : publicRefreshDelay(polling?.open, race, categoryList, Date.now(), { liveTab, results: resultsTab });

  // Automatic refresh: paused while hidden, revalidate on return.
  useEffect(() => {
    if (delay == null) return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let stopped = false;
    const schedule = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => void run(), rateLimited.current ? Math.max(delay, PUBLIC_RATE_LIMITED_MS) : delay);
    };
    const run = async () => {
      timer = null;
      if (stopped || document.visibilityState !== "visible") return; // hidden: wait for the tab to come back
      await fetchNow();
      if (!stopped) schedule();
    };
    const onVisible = () => {
      if (stopped || document.visibilityState !== "visible") return;
      if (Date.now() - lastRequest.current >= PUBLIC_FOCUS_REVALIDATE_MIN_MS) {
        if (timer) clearTimeout(timer);
        void run();
      } else if (!timer) schedule();
    };
    // LIVE just opened (10 s rule) on data older than that: revalidate now, not 10 s later.
    if (liveTab && loaded.current && Date.now() - lastRequest.current >= delay) void run();
    else schedule();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      stopped = true;
      if (timer) clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [delay, fetchNow, liveTab]);

  // 1.2.1: polling closed, RESULTS/TV open → watch only lastSeq every minute (approval, its
  // withdrawal, an amendment) and reload the race once when it moved. Never while hidden.
  // Also for a race not finished yet: a wave approved after the live window closed must still appear.
  // Broadcast Studio: a TV with Studio content checks this often too, so an emergency stop is quick
  // even between waves (when the race itself refreshes only every few minutes).
  // Connected TV: never once the race is finished, gone or still far off.
  const watchSeq = !!race && !(connected && (idle || polling?.open === false)) && ((resultsTab && polling?.open === false) || (!!opts.tv && broadcast != null));
  useEffect(() => {
    if (!watchSeq) return;
    let stopped = false;
    let lastCheck = Date.now();
    const check = async () => {
      if (stopped || document.visibilityState !== "visible" || inFlight.current) return;
      lastCheck = Date.now();
      try {
        const { lastSeq, broadcast: stamp } = await fetchPublicSeq(token);
        if (!stopped) noteBroadcast(stamp);
        if (!stopped && lastSeq !== seq.current) await fetchNow();
      } catch {
        /* offline / older server: keep what is shown */
      }
    };
    const timer = setInterval(() => void check(), seqCheckMs);
    const onVisible = () => {
      if (document.visibilityState === "visible" && Date.now() - lastCheck >= PUBLIC_FOCUS_REVALIDATE_MIN_MS) void check();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      stopped = true;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [watchSeq, token, fetchNow, seqCheckMs, noteBroadcast]);

  /** Refresh button: throttled, never overlapping. Returns false when ignored. */
  const refresh = useCallback((): boolean => {
    if (inFlight.current || Date.now() - lastRequest.current < PUBLIC_MANUAL_REFRESH_MIN_MS) return false;
    void fetchNow();
    return true;
  }, [fetchNow]);

  return { race, liveEnded, categories: categoryList, riders, approvals, resultsApproval, polling, error, offline, updatedAt, refreshing, live: delay != null, delayMs: delay, clockOffsetMs, broadcast, gone, tvConnect, refresh };
}

export type PublicRaceFeed = ReturnType<typeof usePublicRaceFeed>;
