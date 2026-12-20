/**
 * The simulator's clock: it can be paused, sped up and set to a time of day. Installed over `Date`
 * in the simulator's app frame ONLY, so the real screens and race engine run unchanged against it.
 */
const RealDate = Date;

export interface SimClockState {
  anchorReal: number;
  anchorSim: number;
  /** 0 = paused. */
  rate: number;
}

export function createClock(startAt: number, realNow: () => number = () => RealDate.now()) {
  let state: SimClockState = { anchorReal: realNow(), anchorSim: startAt, rate: 1 };
  const now = () => Math.round(state.anchorSim + (realNow() - state.anchorReal) * state.rate);
  return {
    now,
    rate: () => state.rate,
    /** Re-anchors first, so changing the speed never jumps the time. */
    setRate(rate: number) {
      state = { anchorReal: realNow(), anchorSim: now(), rate };
    },
    setTime(at: number) {
      state = { anchorReal: realNow(), anchorSim: at, rate: state.rate };
    },
  };
}

export type SimClock = ReturnType<typeof createClock>;

/** Today (real) at HH:MM, in ms. */
export function todayAt(time: string): number {
  const [h, m] = time.split(":").map(Number);
  const d = new RealDate();
  d.setHours(h, m, 0, 0);
  return d.getTime();
}

export function installClock(clock: SimClock, target: { Date: DateConstructor } = globalThis): void {
  class SimDate extends RealDate {
    constructor(...args: unknown[]) {
      if (args.length === 0) super(clock.now());
      else super(...(args as [number]));
    }
    static now() {
      return clock.now();
    }
    // Dates read back from IndexedDB are native ones: they must still pass `instanceof Date`.
    static [Symbol.hasInstance](value: unknown) {
      return Object.prototype.toString.call(value) === "[object Date]";
    }
  }
  target.Date = SimDate as unknown as DateConstructor;
}
