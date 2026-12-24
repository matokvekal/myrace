/**
 * The collector screen: live picture at once, pick the camera position on it, press GO, leave the phone on its tripod.
 * The race lifecycle then drives capture; this page only shows that pictures are really being stored.
 */
import React, { useCallback, useEffect, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { Settings, X } from "lucide-react";
import { CAMERA_POSITIONS, type CameraPosition } from "../../../src/shared/collect/dataset";
import { readLinks } from "../../../src/app/services/live/liveBridge";
import { useCollectAccess } from "../client/access";
import { collectApi, sha256Hex } from "../client/api";
import { Collector, newSession, type Session } from "../client/engine";
import { sanitizeConfig, type CollectConfig } from "../client/logic";
import { memoryStore, openStore } from "../client/store";
import { useCamera } from "./useCamera";
import styles from "./collect.module.css";

const CAMERA_KEY = "commissaire.collect.cameraId";
const CONFIG_KEY = "commissaire.collect.config";
const sessionKey = (raceUuid: string) => `commissaire.collect.session.${raceUuid}`;
const LABELS: Record<CameraPosition, string> = { "front-left": "FRONT LEFT", "front-right": "FRONT RIGHT", "rear-left": "REAR LEFT", "rear-right": "REAR RIGHT" };

const readJson = (key: string): unknown => { try { return JSON.parse(localStorage.getItem(key) ?? "null"); } catch { return null; } };
function cameraId(): string {
  let id = localStorage.getItem(CAMERA_KEY);
  if (!id) { id = crypto.randomUUID(); localStorage.setItem(CAMERA_KEY, id); }
  return id;
}
const freeMb = async (): Promise<number | null> => {
  try {
    const e = await navigator.storage.estimate();
    return e.quota ? Math.round((e.quota - (e.usage ?? 0)) / 1024 / 1024) : null;
  } catch { return null; }
};
const battery = async (): Promise<number | null> => {
  try { return (await (navigator as unknown as { getBattery(): Promise<{ level: number }> }).getBattery()).level; } catch { return null; }
};

export default function CollectPage() {
  const local = useParams().id as string;
  const serverUuid = readLinks()[local]?.serverRaceUuid ?? null;
  const allowed = useCollectAccess();
  const { t } = useTranslation();
  if (allowed === false) return <Message text={t("collect.notAvailable", "Not available.")} />;
  if (!serverUuid) return <Message text={t("collect.notSynced", "This race is not synchronized with the server. Upload it first.")} />;
  if (allowed === null) return <Message text={t("common.loading", "Loading…")} />;
  return <Camera local={local} serverUuid={serverUuid} />;
}

function Message({ text }: { text: string }) {
  return (
    <div className={styles.message} role="status">
      <p>{text}</p>
      <Link to="/main">My Races</Link>
    </div>
  );
}

type Lock = "asking" | "mine" | "other";
/** One collector per phone: two tabs would capture and upload over each other. */
function useSingleCollector(): Lock {
  const [lock, setLock] = useState<Lock>("asking");
  useEffect(() => {
    if (!navigator.locks) return setLock("mine");
    let release: (() => void) | undefined, alive = true;
    void navigator.locks.request("commissaire.collect", { ifAvailable: true }, (held) => {
      if (!held || !alive) { if (alive) setLock("other"); return; }
      setLock("mine");
      return new Promise<void>((resolve) => { release = resolve; });
    });
    return () => { alive = false; release?.(); };
  }, []);
  return lock;
}

function Camera({ local, serverUuid }: { local: string; serverUuid: string }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const lock = useSingleCollector();
  const [config, setConfig] = useState<CollectConfig>(() => sanitizeConfig(readJson(CONFIG_KEY)));
  const configRef = useRef(config);
  configRef.current = config;
  const camera = useCamera(config.maxWidth, config.quality);
  const shootRef = useRef(camera.shoot);
  shootRef.current = camera.shoot;
  const [engine, setEngine] = useState<Collector | null>(null);
  const [persistent, setPersistent] = useState(true);
  const [, setTick] = useState(0);
  const [settings, setSettings] = useState(false);
  const [confirm, setConfirm] = useState<"stop" | "leave" | null>(null);
  const [position, setPosition] = useState<CameraPosition | null>(null);
  const [visible, setVisible] = useState(true);
  /** Space the browser still lets this app use. */
  const [free, setFree] = useState<number | null>(null);
  useEffect(() => {
    const read = () => void freeMb().then(setFree);
    read();
    const id = setInterval(read, 5000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    if (lock !== "mine") return;
    let alive = true;
    (async () => {
      const id = cameraId();
      const saved = readJson(sessionKey(serverUuid)) as Session | null;
      const session = saved && saved.cameraId === id && saved.raceUuid === serverUuid ? { ...newSession(id, serverUuid), ...saved } : newSession(id, serverUuid);
      let store;
      try { store = await openStore(); } catch { store = memoryStore(); setPersistent(false); }
      void navigator.storage?.persist?.().catch(() => false);
      const c = new Collector({
        now: () => Date.now(), store, api: collectApi, shoot: () => shootRef.current(), sha256: sha256Hex, uuid: () => crypto.randomUUID(),
        freeMb, config: () => configRef.current, save: (s) => { try { localStorage.setItem(sessionKey(serverUuid), JSON.stringify(s)); } catch { /* full: the queue is in IndexedDB */ } },
      }, session);
      await c.init();
      if (!alive) return;
      setPosition(session.position);
      setEngine(c);
    })();
    return () => { alive = false; };
  }, [lock, serverUuid]);

  const going = !!engine && engine.session.goAt !== null;

  // The timers. Each step skips itself while its previous run is still working.
  useEffect(() => {
    if (!engine) return;
    const every = (ms: number, fn: () => unknown) => { const id = setInterval(fn, ms); return () => clearInterval(id); };
    let beat = 0, polls = 0;
    void engine.poll();
    const stops = [
      every(config.intervalMs, () => void engine.capture()),
      every(3000, () => {
        // Finished and everything sent: look only now and then.
        if (engine.activity() !== "finished" || !engine.drained() || ++polls % 10 === 0) void engine.poll();
      }),
      every(1000, () => {
        void engine.maintain().finally(() => engine.upload());
        if (++beat % 15 === 1) void battery().then((b) => engine.heartbeat({ battery: b }));
        setTick((n) => n + 1);
      }),
    ];
    return () => stops.forEach((stop) => stop());
  }, [engine, config.intervalMs]);

  useEffect(() => {
    const change = () => {
      const shown = document.visibilityState === "visible";
      setVisible(shown);
      if (!shown) engine?.noteProblem("hidden");
      else void engine?.poll();
    };
    document.addEventListener("visibilitychange", change);
    return () => document.removeEventListener("visibilitychange", change);
  }, [engine]);

  // Keep the screen on. The browser drops the lock whenever the page is hidden.
  const [wake, setWake] = useState(true);
  useEffect(() => {
    if (!going || !visible) return;
    let sentinel: { release(): Promise<void> } | null = null, alive = true;
    const request = (navigator as unknown as { wakeLock?: { request(type: "screen"): Promise<{ release(): Promise<void> }> } }).wakeLock;
    if (!request) return setWake(false);
    request.request("screen").then((s) => { if (alive) { sentinel = s; setWake(true); } else void s.release(); }, () => setWake(false));
    return () => { alive = false; void sentinel?.release().catch(() => undefined); };
  }, [going, visible]);

  // No accidental exit while collecting: reload asks, and Back opens the same question as the close button.
  useEffect(() => {
    if (!going) return;
    const unload = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ""; };
    const back = () => { window.history.pushState(window.history.state, ""); setConfirm("leave"); };
    window.history.pushState(window.history.state, "");
    window.addEventListener("beforeunload", unload);
    window.addEventListener("popstate", back);
    return () => { window.removeEventListener("beforeunload", unload); window.removeEventListener("popstate", back); };
  }, [going]);

  const saveConfig = useCallback((patch: Partial<CollectConfig>) => {
    setConfig((c) => {
      const next = sanitizeConfig({ ...c, ...patch });
      localStorage.setItem(CONFIG_KEY, JSON.stringify(next));
      return next;
    });
  }, []);

  const go = () => {
    if (!engine || !position) return;
    engine.go(position, `${LABELS[position]} ${engine.session.cameraId.slice(0, 4)}`);
    void engine.heartbeat();
    void engine.poll();
    setTick((n) => n + 1);
  };
  const stop = () => { engine?.stop(); setConfirm(null); setTick((n) => n + 1); };

  // ---- what to show ----
  const activity = engine?.activity() ?? "waiting";
  // Counted from the start of this wave's capture, so the quiet time between waves is not a stall.
  const since = useRef(0);
  if (!going || activity !== "collecting" || !visible) since.current = 0;
  else since.current ||= Date.now();
  const stalled = !!since.current && !!engine && !engine.storageFull && Date.now() - Math.max(since.current, engine.lastStoredAt) > Math.max(5000, 4 * config.intervalMs);
  // A muted or frozen stream (a phone call, another app) is restarted without anyone at the tripod.
  const restarted = useRef(0);
  useEffect(() => {
    if (!stalled || Date.now() - restarted.current < 15_000) return;
    restarted.current = Date.now();
    camera.retry();
  });
  if (lock === "other") return <Message text={t("collect.otherTab", "VISION COLLECT is already open in another tab on this phone.")} />;

  const capturing = going && !!engine && Date.now() - engine.lastStoredAt < 2 * config.intervalMs + 700;
  const error = camera.error ?? (engine?.blocked === "camera_limit" ? t("collect.cameraLimit", "Four cameras are already connected to this race.")
    : engine?.blocked === "not_allowed" ? t("collect.notAllowed", "The server refused this camera. Sign in with the authorised account.")
    : going && (engine?.storageFull || engine?.storeFailed) ? t("collect.storageFull", "Pictures cannot be stored on this phone: its storage is full or unavailable.")
    : stalled && visible ? t("collect.stalled", "No pictures are being stored.") : null);
  const phase = error ? "ERROR" : !going ? "READY" : !visible || engine?.storageFull ? "PAUSED" : activity === "collecting" ? "COLLECTING" : activity === "finished" ? "FINISHED" : "READY";
  const race = engine?.session.race;
  const running = race?.waves.filter((w) => w.status === "running").map((w) => w.heat).filter((v, i, a) => a.indexOf(v) === i) ?? [];
  const waveText = running.length ? `${t("collect.wave", "Wave")} ${running.join(", ")}` : going ? (activity === "finished" ? t("collect.raceOver", "Race finished") : t("collect.waiting", "Waiting for the start")) : t("collect.position", "Choose the camera position, then GO");
  const pending = engine?.pendingUploads() ?? 0;

  return (
    <div className={styles.page} data-testid="collect-page" data-phase={phase} dir="ltr">
      <header className={styles.head}>
        <div className={styles.title}>
          <strong>{position ? LABELS[position] : "VISION COLLECT"}</strong>
          <span dir="auto">{waveText} · {race?.name ?? ""}</span>
        </div>
        <span className={styles.phase} data-testid="collect-phase">{phase}</span>
        <button type="button" className={styles.icon} aria-label={t("collect.settings", "Settings")} onClick={() => setSettings((v) => !v)} data-testid="collect-settings"><Settings size={20} aria-hidden="true" /></button>
        <button type="button" className={styles.icon} aria-label={t("common.close", "Close")} onClick={() => (going ? setConfirm("leave") : navigate(`/race/${local}`))} data-testid="collect-close"><X size={20} aria-hidden="true" /></button>
      </header>

      <div className={styles.view}>
        <video ref={camera.video} className={styles.video} playsInline muted data-testid="collect-video" />
        <span className={styles.activity} data-on={capturing} data-testid="collect-activity" aria-label={capturing ? "capturing" : "not capturing"} />
        {!going && !settings && (
          <div className={styles.quadrants}>
            {CAMERA_POSITIONS.map((p) => (
              <button key={p} type="button" className={styles.quadrant} aria-pressed={position === p} onClick={() => setPosition(p)} data-testid={`collect-${p}`}>
                {position === p ? "✓ " : ""}{LABELS[p]}
              </button>
            ))}
          </div>
        )}
        {settings && <SettingsPanel config={config} change={saveConfig} locked={going} />}
      </div>

      <footer className={styles.foot}>
        {error && <p className={styles.error} role="alert">{error} {(camera.error || stalled) && <button type="button" onClick={camera.retry}>Retry</button>}</p>}
        {!!engine?.failedCount() && (
          <p className={styles.warn} role="alert" data-testid="collect-failed">
            {t("collect.failed", "Refused by the server, kept on this phone:")} {engine.failedCount()}{" "}
            <button type="button" onClick={() => void engine.retryFailed()}>Retry</button>
          </p>
        )}
        {!persistent && <p className={styles.error} role="alert">{t("collect.noStorage", "This browser cannot keep pictures: a reload loses them.")}</p>}
        {(engine?.storageWarning || engine?.serverFull) && <p className={styles.warn} role="alert">{engine.serverFull ? t("collect.serverFull", "Server storage is full: pictures stay on this phone.") : t("collect.storageLow", "Phone storage is running low.")}</p>}
        {going && !wake && <p className={styles.warn}>{t("collect.noWake", "This phone may turn the screen off: set auto-lock to Never.")}</p>}
        <dl className={styles.stats}>
          <div><dt>{t("collect.crossings", "Crossings")}</dt><dd data-testid="collect-crossings">{engine?.crossingCount() ?? 0}</dd></div>
          {!!engine?.missedCount() && <div><dt>{t("collect.missed", "No picture")}</dt><dd data-testid="collect-missed">{engine.missedCount()}</dd></div>}
          <div><dt>{t("collect.images", "Pictures")}</dt><dd data-testid="collect-images">{engine?.session.images ?? 0}</dd></div>
          <div><dt>{t("collect.pending", "To upload")}</dt><dd data-testid="collect-pending">{pending}</dd></div>
          <div><dt>{t("collect.fps", "Pictures/s")}</dt><dd data-testid="collect-fps">{engine && going ? engine.fps().toFixed(1) : "—"}</dd></div>
          <div><dt>{t("collect.missedFrames", "Missed frames")}</dt><dd data-testid="collect-missed-frames">{engine?.missedFrames() ?? 0}</dd></div>
          <div><dt>{t("collect.freeStorage", "Free storage")}</dt><dd data-testid="collect-free">{free === null ? "—" : free >= 1024 ? `${(free / 1024).toFixed(1)} GB` : `${free} MB`}</dd></div>
          <div><dt>{t("collect.connection", "Server")}</dt><dd data-testid="collect-online">{engine?.offline ? t("collect.offline", "Offline") : t("collect.online", "Online")}</dd></div>
        </dl>
        {!going ? (
          <button type="button" className={styles.go} disabled={!engine || !position || !camera.ready} onClick={go} data-testid="collect-go">GO</button>
        ) : (
          <button type="button" className={styles.stop} onClick={() => setConfirm("stop")} data-testid="collect-stop">{t("collect.stop", "Stop")}</button>
        )}
      </footer>

      {confirm && (
        <div className={styles.overlay} role="dialog" aria-modal="true">
          <div className={styles.dialog}>
            <p>{confirm === "leave" ? t("collect.leave", "Leave the camera? Collection pauses until you open it again.") : t("collect.stopAsk", "Stop collecting on this phone?")}</p>
            <button type="button" onClick={() => setConfirm(null)} data-testid="collect-keep">{t("collect.keep", "Keep collecting")}</button>
            <button type="button" className={styles.danger} onClick={confirm === "leave" ? () => navigate(`/race/${local}`) : stop} data-testid="collect-confirm">
              {confirm === "leave" ? t("collect.leaveYes", "Leave") : t("collect.stop", "Stop")}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

const OPTIONS: { key: keyof CollectConfig; label: string; values: [number, string][] }[] = [
  { key: "intervalMs", label: "Capture every", values: [[250, "250 ms"], [500, "500 ms"], [1000, "1 s"]] },
  { key: "bufferSec", label: "Rolling buffer", values: [[60, "60 s"], [180, "3 min"], [300, "5 min"], [600, "10 min"], [900, "15 min"]] },
  { key: "preMs", label: "Before a crossing", values: [[2500, "2.5 s"], [5000, "5 s"], [8000, "8 s"]] },
  { key: "postMs", label: "After a crossing", values: [[1500, "1.5 s"], [2500, "2.5 s"], [5000, "5 s"]] },
  { key: "maxWidth", label: "Picture size", values: [[960, "960 px"], [1280, "1280 px"], [1920, "1920 px"]] },
  { key: "quality", label: "JPEG quality", values: [[0.7, "70%"], [0.8, "80%"], [0.9, "90%"]] },
  { key: "storageLimitMb", label: "Phone storage limit", values: [[500, "500 MB"], [1000, "1 GB"], [3000, "3 GB"]] },
  { key: "uploadKBps", label: "Upload speed while racing", values: [[100, "100 KB/s"], [300, "300 KB/s"], [1000, "1 MB/s"]] },
];

function SettingsPanel({ config, change, locked }: { config: CollectConfig; change(patch: Partial<CollectConfig>): void; locked: boolean }) {
  const { t } = useTranslation();
  return (
    <div className={styles.settings} data-testid="collect-settings-panel">
      {OPTIONS.map((o) => (
        <label key={o.key}>
          <span>{t(`collect.opt.${o.key}`, o.label)}</span>
          {/* Changing the picture size restarts the camera: not while collecting. */}
          <select value={config[o.key]} disabled={locked && o.key === "maxWidth"} onChange={(e) => change({ [o.key]: Number(e.target.value) })}>
            {o.values.map(([v, text]) => <option key={v} value={v}>{text}</option>)}
          </select>
        </label>
      ))}
      <Link to="/vision-collect">{t("collect.datasets", "Datasets")}</Link>
    </div>
  );
}
