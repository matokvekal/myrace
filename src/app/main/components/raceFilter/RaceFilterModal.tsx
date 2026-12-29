import React from "react";
import { X } from "lucide-react";
import { useTranslation } from "react-i18next";
import { CATALOG_MODES, DEFAULT_CATALOG_VIEW, useCatalogView } from "@/stores/catalogViewStore";
import { NO_FILTER, type DashFilter, type DashStatus } from "@/utils/raceDashboard";
import styles from "./raceFilter.module.css";

const STATUSES: { key: DashStatus; label: string }[] = [
  { key: "live", label: "LIVE" },
  { key: "upcoming", label: "UPCOMING" },
  { key: "finished", label: "FINISHED" },
];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** Compact race filter: status (multi-select), year, month, name. Changes apply at once; Clear resets all. */
export default function RaceFilterModal({ filter, years, onChange, onClose }: { filter: DashFilter; years: number[]; onChange: (f: DashFilter) => void; onClose: () => void }) {
  const { t } = useTranslation();
  const view = useCatalogView();
  const modeLabel = {
    all: t("catalog.all", "All races"),
    year: t("catalog.year", "By year"),
    month: t("catalog.month", "By month"),
    discipline: t("catalog.discipline", "By discipline"),
    name: t("catalog.name", "By race name"),
  };
  const toggle = (s: DashStatus) =>
    onChange({ ...filter, statuses: filter.statuses.includes(s) ? filter.statuses.filter((x) => x !== s) : [...filter.statuses, s] });
  return (
    <div className={styles.backdrop} onClick={onClose} data-testid="race-filter-backdrop">
      <div className={styles.sheet} role="dialog" aria-modal="true" aria-label="Filter races" data-testid="race-filter" onClick={(e) => e.stopPropagation()}>
        <div className={styles.head}>
          <span>Filter races</span>
          <button type="button" className={styles.close} onClick={onClose} aria-label="Close" data-testid="race-filter-close">
            <X size={16} aria-hidden="true" />
          </button>
        </div>
        <div className={styles.chips} role="group" aria-label="Status">
          {STATUSES.map((s) => (
            <button key={s.key} type="button" aria-pressed={filter.statuses.includes(s.key)} className={styles.chip} onClick={() => toggle(s.key)} data-testid={`race-filter-${s.key}`}>
              {s.label}
            </button>
          ))}
        </div>
        <div className={styles.row}>
          <select aria-label="Year" value={filter.year ?? ""} onChange={(e) => onChange({ ...filter, year: e.target.value ? Number(e.target.value) : null })} data-testid="race-filter-year">
            <option value="">Year</option>
            {years.map((y) => (
              <option key={y} value={y}>{y}</option>
            ))}
          </select>
          <select aria-label="Month" value={filter.month ?? ""} onChange={(e) => onChange({ ...filter, month: e.target.value ? Number(e.target.value) : null })} data-testid="race-filter-month">
            <option value="">Month</option>
            {MONTHS.map((m, i) => (
              <option key={m} value={i + 1}>{m}</option>
            ))}
          </select>
        </div>
        <input className={styles.name} dir="auto" placeholder="Race name or place" value={filter.name} onChange={(e) => onChange({ ...filter, name: e.target.value })} data-testid="race-filter-name" />
        <button type="button" className={styles.clear} onClick={() => onChange(NO_FILTER)} data-testid="race-filter-clear">
          Clear
        </button>

        <div className={styles.label}>{t("catalog.display", "Display")}</div>
        <div className={styles.chips} role="group" aria-label={t("catalog.display", "Display")}>
          {CATALOG_MODES.map((m) => (
            <button key={m} type="button" aria-pressed={view.mode === m} className={styles.chip} onClick={() => view.change({ mode: m })} data-testid={`catalog-mode-${m}`}>
              {modeLabel[m]}
            </button>
          ))}
        </div>
        <div className={styles.label}>{t("catalog.sort", "Sort")}</div>
        <div className={styles.chips} role="group" aria-label={t("catalog.sort", "Sort")}>
          {(["newest", "oldest"] as const).map((s) => (
            <button key={s} type="button" aria-pressed={view.sort === s} className={styles.chip} onClick={() => view.change({ sort: s })} data-testid={`catalog-sort-${s}`}>
              {s === "newest" ? t("catalog.newest", "Newest first") : t("catalog.oldest", "Oldest first")}
            </button>
          ))}
        </div>
        <button type="button" className={styles.clear} onClick={() => view.change(DEFAULT_CATALOG_VIEW)} data-testid="catalog-reset">
          {t("catalog.reset", "Reset to default")}
        </button>
      </div>
    </div>
  );
}
