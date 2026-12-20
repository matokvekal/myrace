/**
 * TV settings of this screen (stored on the device only): layout and theme — independent of each other — pace,
 * transitions and the Rider Spotlight. Opened from the auto-hiding controls bar.
 */
import React from "react";
import { TV_THEMES } from "./core/themes";
import type { AnimationSetting, LayoutId, Pace, TvSettings } from "./settings";
import styles from "./broadcast.module.css";

export function TvSettingsPanel({ settings, onChange, onClose }: { settings: TvSettings; onChange: (patch: Partial<TvSettings>) => void; onClose: () => void }) {
  return (
    <div className={styles.settings} role="dialog" aria-label="TV settings" data-testid="tv-settings">
      <h2>TV settings</h2>
      <label>
        Layout
        <select value={settings.layout} onChange={(e) => onChange({ layout: e.target.value as LayoutId })} data-testid="tv-set-layout">
          <option value="classic">Classic</option>
          <option value="modern">Modern</option>
        </select>
      </label>
      <label>
        Theme
        <select value={settings.theme} onChange={(e) => onChange({ theme: e.target.value })} data-testid="tv-set-theme">
          {TV_THEMES.map((t) => (
            <option key={t.id} value={t.id}>{t.label}</option>
          ))}
        </select>
      </label>
      <label>
        Animation
        <select value={settings.animation} disabled={settings.layout !== "modern"} onChange={(e) => onChange({ animation: e.target.value as AnimationSetting })} data-testid="tv-set-animation">
          <option value="static">Static</option>
          <option value="smooth">Smooth</option>
          <option value="dynamic">Dynamic</option>
        </select>
      </label>
      <label>
        Pace
        <select value={settings.pace} onChange={(e) => onChange({ pace: e.target.value as Pace })} data-testid="tv-set-pace">
          <option value="relaxed">Relaxed</option>
          <option value="normal">Normal</option>
          <option value="brisk">Brisk</option>
        </select>
      </label>
      <label>
        Top results
        <select value={settings.topN} onChange={(e) => onChange({ topN: Number(e.target.value) })} data-testid="tv-set-top">
          {[...new Set([3, 5, 10, settings.topN])].sort((a, b) => a - b).map((n) => (
            <option key={n} value={n}>Top {n}</option>
          ))}
        </select>
      </label>
      <label>
        Transitions
        <input type="checkbox" checked={settings.transitions} onChange={(e) => onChange({ transitions: e.target.checked })} data-testid="tv-set-transitions" />
      </label>
      <label>
        Rider Spotlight
        <input type="checkbox" checked={settings.spotlight} disabled={settings.layout !== "modern"} onChange={(e) => onChange({ spotlight: e.target.checked })} data-testid="tv-set-spotlight" />
      </label>
      {settings.layout !== "modern" && <small>Animation and Rider Spotlight are part of the Modern layout.</small>}
      <button type="button" onClick={onClose} data-testid="tv-settings-close">Done</button>
    </div>
  );
}
