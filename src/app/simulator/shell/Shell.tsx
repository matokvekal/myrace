/**
 * The simulator's own page (simulator.html): the TRAINING MODE bar and the controls around a frame
 * that runs the real race screens in isolation. This page imports no app code and writes only
 * `sim:` names.
 */
import { useEffect, useRef, useState } from "react";
import { SIM_BOOT_KEY, SIM_PREFIX } from "../sandbox/keys";
import { SPEEDS, STAGES, type ArrivalMode, type SimStatus, type StageId } from "../stages";
import { strings } from "./strings";
import "./shell.css";

const CARD_STYLES = [
  ["sunlight", "Sunlight"],
  ["night", "Night"],
  ["metallic", "Metallic Plates"],
  ["original", "Original"],
  ["holo", "Holo Blue"],
  ["vegas", "Las Vegas Gaming"],
  ["galactic", "Galactic 2200"],
] as const;
const STYLE_KEY = `${SIM_PREFIX}commissaire.liveCardsStyle.v1`;
const SKIN_KEY = `${SIM_PREFIX}app-skin`;

const base = import.meta.env.BASE_URL;

function savedStyle(): string {
  try {
    return JSON.parse(localStorage.getItem(STYLE_KEY) ?? "{}").state?.style ?? "";
  } catch {
    return "";
  }
}

export default function Shell() {
  const t = strings(localStorage.getItem("commissaire.language"));
  const rtl = t.badge === "מצב אימון";
  const [stage, setStage] = useState<StageId | null>(null);
  const [run, setRun] = useState(0);
  const [paused, setPaused] = useState(false);
  const [speed, setSpeed] = useState<number>(5);
  const [arrivals, setArrivals] = useState<ArrivalMode>("manual");
  const [status, setStatus] = useState<SimStatus | null>(null);
  const [look, setLook] = useState({ style: "", skin: "" });
  // The secondary controls start closed on a phone, to leave the race screen its room.
  const [more, setMore] = useState(() => window.innerWidth >= 900 && window.innerHeight >= 700);
  const frame = useRef<HTMLIFrameElement>(null);
  const started = useRef(false);

  // Prepares the next frame load, then mounts a new frame.
  const open = (next: StageId) => {
    sessionStorage.setItem(SIM_BOOT_KEY, JSON.stringify({ stage: next, fresh: true, newSession: !started.current }));
    started.current = true;
    setPaused(false);
    setStatus(null);
    setStage(next);
    setRun((n) => n + 1);
  };

  const controls = useRef({ paused, speed, arrivals });
  controls.current = { paused, speed, arrivals };

  useEffect(() => {
    if (stage == null) return;
    const timer = window.setInterval(() => {
      const sim = frame.current?.contentWindow?.__simulator;
      if (!sim) return;
      let s = sim.status();
      const c = controls.current;
      if (s.paused !== c.paused) sim.setPaused(c.paused);
      if (s.speed !== c.speed) sim.setSpeed(c.speed);
      if (s.arrivals !== c.arrivals) sim.setArrivals(c.arrivals);
      s = sim.status();
      setStatus(s);
      setLook({ style: savedStyle(), skin: localStorage.getItem(SKIN_KEY) ?? "classic" });
    }, 300);
    return () => window.clearInterval(timer);
  }, [stage, run]);

  /** A display choice: saved in the simulator's own preferences, then the same screen reloads. */
  const changeLook = (key: string, value: string) => {
    localStorage.setItem(key, value);
    setStatus(null);
    frame.current?.contentWindow?.location.reload();
  };

  const exit = () => window.location.assign(`${base}main`);

  if (stage == null) {
    return (
      <main className="sim-menu" dir={rtl ? "rtl" : "ltr"} data-testid="sim-menu">
        <p className="sim-badge">{t.badge}</p>
        <h1>{t.title}</h1>
        <p className="sim-intro">{t.intro}</p>
        <button type="button" className="sim-full" onClick={() => open("full")} data-testid="sim-stage-full">
          <strong>{t.full}</strong>
          <span>{t.fullHint}</span>
        </button>
        <h2>{t.quick}</h2>
        <div className="sim-stages">
          {STAGES.map((s) => (
            <button type="button" key={s.id} onClick={() => open(s.id)} data-testid={`sim-stage-${s.id}`}>
              {rtl ? s.he : s.en}
            </button>
          ))}
        </div>
        <button type="button" className="sim-exit" onClick={exit} data-testid="sim-exit">
          {t.exit}
        </button>
      </main>
    );
  }

  return (
    <div className="sim-run">
      <header className="sim-bar" dir={rtl ? "rtl" : "ltr"} data-testid="sim-bar">
        <div className="sim-row">
          <strong className="sim-badge">{t.badge}</strong>
          <span className="sim-clock" data-testid="sim-clock">{status?.clock ?? ""}</span>
          <button type="button" onClick={() => setPaused((p) => !p)} aria-pressed={paused} data-testid="sim-pause">
            {paused ? t.resume : t.pause}
          </button>
          <button type="button" onClick={() => setMore((v) => !v)} aria-expanded={more} aria-label={t.more} title={t.more} data-testid="sim-more">
            ⚙ {more ? "▴" : "▾"}
          </button>
          <button type="button" onClick={exit} data-testid="sim-exit">{t.exit}</button>
        </div>
        <div className="sim-row sim-more" hidden={!more}>
          <select aria-label={t.stage} value={stage} onChange={(e) => open(e.target.value as StageId)} data-testid="sim-stage-select">
            <option value="full">{t.full}</option>
            {STAGES.map((s) => (
              <option key={s.id} value={s.id}>{rtl ? s.he : s.en}</option>
            ))}
          </select>
          <select aria-label={t.speed} value={speed} onChange={(e) => setSpeed(Number(e.target.value))} data-testid="sim-speed">
            {SPEEDS.map((v) => (
              <option key={v} value={v}>×{v}</option>
            ))}
          </select>
          <select aria-label={t.arrivals} value={arrivals} onChange={(e) => setArrivals(e.target.value as ArrivalMode)} data-testid="sim-arrivals">
            <option value="manual">{t.manual}</option>
            <option value="auto">{t.auto}</option>
          </select>
          <select
            aria-label={t.style}
            value={look.style}
            onChange={(e) => changeLook(STYLE_KEY, JSON.stringify({ state: { style: e.target.value }, version: 0 }))}
            data-testid="sim-style"
          >
            <option value="" disabled>{t.style}</option>
            {CARD_STYLES.map(([id, name]) => (
              <option key={id} value={id}>{name}</option>
            ))}
          </select>
          <select aria-label={t.skin} value={look.skin} onChange={(e) => changeLook(SKIN_KEY, e.target.value)} data-testid="sim-skin">
            <option value="classic">Classic</option>
            <option value="gaming">PRO</option>
          </select>
          <button type="button" onClick={() => open(stage)} data-testid="sim-reset">{t.reset}</button>
          <button type="button" onClick={() => setStage(null)} data-testid="sim-to-menu">{t.menu}</button>
        </div>
        {arrivals === "manual" && (stage === "full" || stage === "live" || stage === "keypad" || stage === "finish") && (
          <div className="sim-row sim-crossing" data-testid="sim-crossing" aria-live="polite">
            <span>{t.crossing}</span>
            {status?.crossing.length ? (
              status.crossing.slice(0, 8).map((bib) => <b key={bib}>{bib}</b>)
            ) : (
              <em>{t.none}</em>
            )}
          </div>
        )}
      </header>
      <iframe key={run} ref={frame} className="sim-frame" src={`${base}simulator-app.html`} title={t.title} data-testid="sim-frame" />
    </div>
  );
}
