/**
 * Circular design icons for Race TV and BOARD (TASK-024): Current, Holo Blue, Las Vegas Gaming, Galactic 2200.
 * One tap switches the design (presentation only). Icons are the owner's artwork (assets/designIcons).
 * Styling is in designIconPicker.css, so the picker looks the same on a TV bar, the BOARD toolbar and a menu.
 */
import React from "react";
import currentIcon from "@/assets/designIcons/current.png";
import holoIcon from "@/assets/designIcons/holo.png";
import vegasIcon from "@/assets/designIcons/vegas.png";
import galacticIcon from "@/assets/designIcons/galactic.png";
import "./designIconPicker.css";

export const DESIGN_IDS = ["current", "holo", "vegas", "galactic"] as const;
export type DesignId = (typeof DESIGN_IDS)[number];

export const DESIGN_OPTIONS: Record<DesignId, { label: string; icon: string }> = {
  current: { label: "Current", icon: currentIcon },
  holo: { label: "Holo Blue", icon: holoIcon },
  vegas: { label: "Las Vegas Gaming", icon: vegasIcon },
  galactic: { label: "Galactic 2200", icon: galacticIcon },
};

export const normalizeDesign = (v: unknown): DesignId | null => (DESIGN_IDS.includes(v as DesignId) ? (v as DesignId) : null);

export default function DesignIconPicker({
  value,
  onChange,
  testIdPrefix,
  groupLabel = "Design",
}: {
  value: DesignId;
  onChange: (d: DesignId) => void;
  testIdPrefix: string;
  groupLabel?: string;
}) {
  return (
    <div className="design-icons" role="group" aria-label={groupLabel} data-testid={`${testIdPrefix}-group`}>
      {DESIGN_IDS.map((id) => (
        <button
          key={id}
          type="button"
          className="design-icon"
          aria-pressed={value === id}
          aria-label={DESIGN_OPTIONS[id].label}
          title={DESIGN_OPTIONS[id].label}
          data-design-id={id}
          data-testid={`${testIdPrefix}-${id}`}
          onClick={() => onChange(id)}
        >
          <img src={DESIGN_OPTIONS[id].icon} alt="" width={22} height={22} draggable={false} />
        </button>
      ))}
    </div>
  );
}
