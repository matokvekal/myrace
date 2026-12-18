/**
 * Preferences → START Layout (Modern only): the judge's own choice on this device, switchable at any time. It changes
 * how the start groups look, never the race or what the buttons do. Used by the main side menu and the race menu.
 */
import React from "react";
import { useTranslation } from "react-i18next";
import { START_LAYOUTS, useStartLayout, type StartLayout } from "@/stores/startLayoutStore";

const NAMES: Record<StartLayout, string> = { plates: "Metallic Plates", hero: "Next Start", rail: "Start Rail" };

export const useStartLayoutLabel = () => {
  const { t } = useTranslation();
  return (l: StartLayout) => t(`prefs.start.${l}`, NAMES[l]);
};

export default function StartLayoutPicker({ classes }: { classes: { group: string; option: string } }) {
  const { t } = useTranslation();
  const layout = useStartLayout((s) => s.layout);
  const setLayout = useStartLayout((s) => s.setLayout);
  const label = useStartLayoutLabel();
  return (
    <div className={classes.group} role="group" aria-label={t("prefs.startLayout", "START Layout")}>
      {START_LAYOUTS.map((l) => (
        <button
          key={l}
          type="button"
          className={classes.option}
          aria-pressed={layout === l}
          onClick={() => setLayout(l)}
          data-testid={`start-layout-option-${l}`}
        >
          {label(l)}
        </button>
      ))}
    </div>
  );
}
