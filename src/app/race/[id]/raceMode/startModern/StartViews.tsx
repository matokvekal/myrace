/**
 * The three Modern START layouts (owner approved, docs/ui-redesign/04-start/preview.html). PRESENTATION ONLY: every
 * state, rule and action comes from StartManager, which gives the same `groups` and `actions` to all three and to
 * Classic. Test ids and data-start-state are the Classic ones, so tests and the Training Simulator work unchanged.
 */
import React, { useState } from "react";
import { useTranslation } from "react-i18next";
import { Flag, Play, TriangleAlert } from "lucide-react";
import type { CategoryProps } from "@/types/types";
import type { StartLayout } from "@/stores/startLayoutStore";
import styles from "./startModern.module.css";

export interface StartGroupView {
  id: string;
  /** 1-based position in the wave's start order. */
  number: number;
  time: string;
  categories: CategoryProps[];
  riders: number;
  state: "upcoming" | "countdown" | "running" | "finished";
  /** HH:MM:SS of the actual start. */
  started?: string;
  notCheckedIn: number;
  /** Other reasons it cannot start, already in the app's language. */
  problems: string[];
  /** Start Now still answers a tap (it explains why not); it only looks blocked. */
  blocked: boolean;
  /** Another wave is racing: a tap explains it. */
  waitsForWave: boolean;
  stillOut: number;
  confirmingFinish: boolean;
}

export interface StartActions {
  start: (id: string) => void;
  plusMinute: (id: string) => void;
  askFinish: (id: string) => void;
  confirmFinish: (id: string) => void;
  cancelFinish: () => void;
  fixCheckIn?: () => void;
}

interface ViewProps {
  groups: StartGroupView[];
  actions: StartActions;
}

/** The start the judge is most likely to give next: the one counting down, else the first not started. */
const nextStart = (groups: StartGroupView[]) =>
  groups.find((g) => g.state === "countdown") ?? groups.find((g) => g.state === "upcoming");

const testState = (g: StartGroupView) =>
  g.state === "upcoming" ? "notStarted" : g.state === "countdown" ? "standing" : "started";

function useStartText() {
  const { t } = useTranslation();
  const count = (key: string, n: number, one: string, other: string) =>
    t(key, { count: n, defaultValue: other, [n === 1 ? "defaultValue_one" : "defaultValue_other"]: n === 1 ? one : other });
  return {
    t,
    riders: (n: number) => count("start.riders", n, "{{count}} rider", "{{count}} riders"),
    notCheckedIn: (n: number) => count("start.notCheckedIn", n, "{{count}} rider not checked in", "{{count}} riders not checked in"),
    stateLabel: (g: StartGroupView, next: boolean) =>
      g.state === "countdown" ? t("start.countdownState", "Countdown")
        : g.state === "running" ? t("start.startedState", "Started")
        : g.state === "finished" ? t("start.finishedState", "Finished")
        : next ? t("start.nextState", "Next") : t("start.notStartedState", "Not started"),
    startNumber: (n: number) => t("start.startNumber", { defaultValue: "Start {{number}}", number: n }),
    time: (g: StartGroupView) => g.time || t("start.noTime", "No time"),
    startedAt: (g: StartGroupView) =>
      g.started ? t("start.startedAt", { defaultValue: "Started {{time}}", time: g.started }) : t("start.startedState", "Started"),
    finishedAt: (g: StartGroupView) =>
      g.started
        ? t("start.finishedStartedAt", { defaultValue: "Finished · started {{time}}", time: g.started })
        : t("start.finishedState", "Finished"),
  };
}

const categoryName = (c: CategoryProps) => `${c.name}${c.subCategory ? ` · ${c.subCategory}` : ""}`;

function Categories({ g }: { g: StartGroupView }) {
  return (
    <ul className={styles.cats}>
      {g.categories.map((c) => (
        <li key={c.id}>
          <span className={styles.dot} style={{ background: c.color ?? "#9ca3af" }} />
          <span dir="auto">{categoryName(c)}</span>
        </li>
      ))}
    </ul>
  );
}

function Warnings({ g, actions }: { g: StartGroupView; actions: StartActions }) {
  const text = useStartText();
  if (g.state === "running" || g.state === "finished" || (g.notCheckedIn === 0 && g.problems.length === 0)) return null;
  return (
    <div role="alert" className={styles.warnings}>
      {g.notCheckedIn > 0 && (
        <div className={styles.warn}>
          <TriangleAlert aria-hidden="true" />
          <span>{text.notCheckedIn(g.notCheckedIn)}</span>
          {actions.fixCheckIn && (
            <button type="button" className={styles.fix} onClick={actions.fixCheckIn}>{text.t("start.fix", "Fix")}</button>
          )}
        </div>
      )}
      {g.problems.map((p) => (
        <div key={p} className={styles.warn}>
          <TriangleAlert aria-hidden="true" />
          <span dir="auto">{p}</span>
        </div>
      ))}
    </div>
  );
}

function StartButtons({ g, actions, primary }: { g: StartGroupView; actions: StartActions; primary: boolean }) {
  const text = useStartText();
  const held = g.blocked || g.waitsForWave;
  return (
    <div className={styles.buttons}>
      <button
        type="button"
        data-testid="start-all"
        className={`${styles.btn} ${primary ? styles.go : styles.alt} ${g.blocked ? styles.blocked : ""}`}
        aria-disabled={held}
        onClick={() => actions.start(g.id)}
      >
        <Play aria-hidden="true" fill="currentColor" /> {text.t("start.startNow", "Start Now")}
      </button>
      <button
        type="button"
        className={`${styles.btn} ${styles.alt} ${g.blocked ? styles.blocked : ""}`}
        disabled={g.state === "countdown"}
        aria-disabled={held}
        onClick={() => actions.plusMinute(g.id)}
      >
        {text.t("start.plusMinute", "+1 Minute")}
      </button>
    </div>
  );
}

function FinishConfirm({ g, actions }: { g: StartGroupView; actions: StartActions }) {
  const { t } = useStartText();
  return (
    <div className={styles.confirm}>
      <span>
        {g.stillOut > 0
          ? t("start.finishStillOut", {
              count: g.stillOut,
              defaultValue: "Finish start? {{count}} still out — they stay ON TRACK.",
            })
          : t("start.finishAllIn", "Finish start? Everyone is in.")}
      </span>
      <div className={styles.confirmButtons}>
        <button type="button" className={`${styles.btn} ${styles.alt}`} onClick={actions.cancelFinish}>
          {t("start.cancel", "Cancel")}
        </button>
        <button type="button" data-testid="confirm-yes" className={`${styles.btn} ${styles.yes}`} onClick={() => actions.confirmFinish(g.id)}>
          {t("start.yesFinish", "Yes, finish")} <Flag aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}

function FinishButton({ g, actions }: { g: StartGroupView; actions: StartActions }) {
  const { t } = useStartText();
  return (
    <button type="button" data-testid="finish-start-group" className={`${styles.btn} ${styles.stop}`} onClick={() => actions.askFinish(g.id)}>
      <Flag aria-hidden="true" /> {t("start.finish", "Finish")}
    </button>
  );
}

/** What a card holds under its categories, by state. */
function Body({ g, actions, primary }: { g: StartGroupView; actions: StartActions; primary: boolean }) {
  const text = useStartText();
  if (g.state === "finished") return <div className={styles.done}>✓ {text.finishedAt(g)}</div>;
  if (g.state === "running") {
    return (
      <>
        <div className={styles.done}>✓ {text.startedAt(g)}</div>
        {g.confirmingFinish ? <FinishConfirm g={g} actions={actions} /> : <FinishButton g={g} actions={actions} />}
      </>
    );
  }
  return (
    <>
      <Warnings g={g} actions={actions} />
      <StartButtons g={g} actions={actions} primary={primary} />
    </>
  );
}

/** A: one metallic plate per start. */
function Plates({ groups, actions }: ViewProps) {
  const text = useStartText();
  const next = nextStart(groups);
  return (
    <>
      {groups.map((g) => (
        <section
          key={g.id}
          className={styles.plate}
          data-testid="simple-start-group"
          data-start-state={testState(g)}
          data-view={g.state}
          data-next={g === next || undefined}
        >
          <header className={styles.plateHead}>
            <b className={styles.bigTime}>{text.time(g)}</b>
            <span>
              <span>{text.startNumber(g.number)} · {text.stateLabel(g, g === next)}</span>
              <span>{text.riders(g.riders)}</span>
            </span>
          </header>
          <div className={styles.inner}>
            <Categories g={g} />
            <Body g={g} actions={actions} primary={g === next} />
          </div>
        </section>
      ))}
    </>
  );
}

/** B: the next start fills a large card; the others are rows, and tapping one moves it into the card. */
function Hero({ groups, actions }: ViewProps) {
  const text = useStartText();
  const [picked, setPicked] = useState<string | null>(null);
  const waiting = (g: StartGroupView) => g.state === "upcoming" || g.state === "countdown";
  const hero = groups.find((g) => g.id === picked && waiting(g)) ?? nextStart(groups);
  const others = groups.filter((g) => g !== hero);
  return (
    <>
      {hero && (
        <section className={styles.hero} data-testid="simple-start-group" data-start-state={testState(hero)} data-view={hero.state} data-hero="true">
          <div className={styles.eyebrow}>
            <span>
              {hero.state === "countdown" ? text.t("start.countingDown", "Counting down") : text.t("start.nextStart", "Next start")}
              {" · "}{text.startNumber(hero.number)}
            </span>
            <span>{text.riders(hero.riders)}</span>
          </div>
          <div className={styles.heroTime}>{text.time(hero)}</div>
          <Categories g={hero} />
          <Body g={hero} actions={actions} primary />
        </section>
      )}
      {hero && others.length > 0 && <h4 className={styles.queueTitle}>{text.t("start.otherStarts", "Other starts")}</h4>}
      {others.map((g) => {
        const names = g.categories.map(categoryName).join(", ");
        const warning = g.notCheckedIn > 0 ? text.notCheckedIn(g.notCheckedIn) : g.problems[0];
        const detail = g.state === "running" ? text.startedAt(g) : g.state === "finished" ? text.finishedAt(g) : text.stateLabel(g, false);
        const content = (
          <>
            <b className={styles.rowTime}>{text.time(g)}</b>
            <span className={styles.rowMain}>
              <strong dir="auto">{names}</strong>
              <small>{text.riders(g.riders)} · {waiting(g) && warning ? <em>⚠ {warning}</em> : detail}</small>
            </span>
          </>
        );
        return (
          <section key={g.id} className={styles.rowBlock} data-testid="simple-start-group" data-start-state={testState(g)} data-view={g.state}>
            {waiting(g) ? (
              <button type="button" className={styles.row} onClick={() => setPicked(g.id)} data-testid={`start-pick-${g.number}`}>
                {content}
                <span className={styles.chevron} aria-hidden="true">›</span>
              </button>
            ) : (
              <div className={styles.row}>
                {content}
                {g.state === "running" && !g.confirmingFinish && <FinishButton g={g} actions={actions} />}
              </div>
            )}
            {g.state === "running" && g.confirmingFinish && <FinishConfirm g={g} actions={actions} />}
          </section>
        );
      })}
    </>
  );
}

/** C: the starts on a numbered line, in start order. */
function Rail({ groups, actions }: ViewProps) {
  const text = useStartText();
  const next = nextStart(groups);
  return (
    <div className={styles.rail}>
      {groups.map((g) => (
        <section
          key={g.id}
          className={styles.station}
          data-testid="simple-start-group"
          data-start-state={testState(g)}
          data-view={g.state}
          data-next={g === next || undefined}
        >
          <span className={styles.node} aria-hidden="true">{g.number}</span>
          <div className={styles.railTitle}>
            <b className={styles.bigTime}>{text.time(g)}</b>
            <span>{text.stateLabel(g, g === next)} · {text.riders(g.riders)}</span>
          </div>
          <div className={styles.railCard}>
            <Categories g={g} />
            <Body g={g} actions={actions} primary={g === next} />
          </div>
        </section>
      ))}
    </div>
  );
}

const VIEWS: Record<StartLayout, React.FC<ViewProps>> = { plates: Plates, hero: Hero, rail: Rail };

export default function StartViews({ layout, ...props }: ViewProps & { layout: StartLayout }) {
  const View = VIEWS[layout];
  return layout === "plates" ? <div className={styles.plates}><View {...props} /></div> : <View {...props} />;
}
