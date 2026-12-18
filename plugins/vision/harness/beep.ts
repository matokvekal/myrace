/**
 * Optional beep on a validated crossing. Locally generated tones (Web Audio oscillator): no file, no network.
 * Browsers keep audio locked until a tap, so `unlock()` is called from the Camera / file / Test buttons.
 * Playing never touches the recognition path: it only schedules a tone and returns.
 */
let context: AudioContext | null = null;
export const beep = {
  enabled: localStorage.getItem("vision.beep") !== "0",
  volume: Number(localStorage.getItem("vision.beepVolume") ?? "0.5"),
  state(): string { return context ? context.state : "locked (tap Test beep)"; },
  /** Call inside a user gesture. */
  unlock(): void {
    try {
      context ??= new AudioContext();
      if (context.state !== "running") void context.resume();
    } catch { /* no audio device: the app carries on silently */ }
  },
  play(kind: "ok" | "uncertain" = "ok"): void {
    if (!beep.enabled || !context || context.state !== "running" || beep.volume <= 0) return;
    try {
      const t = context.currentTime;
      const tone = (freq: number, at: number, length: number) => {
        const osc = context!.createOscillator(), gain = context!.createGain();
        osc.type = "sine"; osc.frequency.value = freq;
        gain.gain.setValueAtTime(0.0001, t + at);
        gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, beep.volume), t + at + 0.01);
        gain.gain.exponentialRampToValueAtTime(0.0001, t + at + length);
        osc.connect(gain).connect(context!.destination);
        osc.start(t + at); osc.stop(t + at + length + 0.02);
      };
      if (kind === "ok") tone(1046, 0, 0.12); else { tone(330, 0, 0.12); tone(262, 0.15, 0.15); }
    } catch { /* never let sound break the run */ }
  },
  save(): void { localStorage.setItem("vision.beep", beep.enabled ? "1" : "0"); localStorage.setItem("vision.beepVolume", String(beep.volume)); },
};
