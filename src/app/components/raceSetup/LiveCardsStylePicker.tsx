/** The one LIVE Cards Style picker: main menu → Preferences, and the race menu on LIVE → Race Setup. */
import { useTranslation } from "react-i18next";
import { LIVE_CARDS_STYLES, useLiveCardsStyle, useLiveCardsStyleChoice, type LiveCardsStyle } from "@/stores/liveCardsStyleStore";

export const CARDS_STYLE_OPTIONS: Record<LiveCardsStyle, { label: string; bg: string; accent: string }> = {
  sunlight: { label: "Sunlight", bg: "#ffffff", accent: "#00658d" },
  night: { label: "Night", bg: "#111111", accent: "#ffd600" },
  metallic: { label: "Metallic Plates", bg: "#d5dbe3", accent: "#12294a" },
  original: { label: "Original", bg: "#4a8ee7", accent: "#10151f" },
  holo: { label: "Holo Blue", bg: "#0b1d3d", accent: "#1fb6ff" },
  vegas: { label: "Las Vegas Gaming", bg: "#14121c", accent: "#d4af37" },
  galactic: { label: "Galactic 2200", bg: "#03050A", accent: "#00f0ff" },
};

export function useCardsStyleLabel() {
  const { t } = useTranslation();
  return (v: LiveCardsStyle) => t(`prefs.cards.${v}`, CARDS_STYLE_OPTIONS[v].label);
}

export default function LiveCardsStylePicker({ classes }: { classes: { group?: string; option?: string; swatch?: string } }) {
  const { t } = useTranslation();
  const style = useLiveCardsStyle();
  const setStyle = useLiveCardsStyleChoice((s) => s.setStyle);
  const label = useCardsStyleLabel();
  return (
    <div className={classes.group} style={{ display: "flex", flexWrap: "wrap" }} role="group" aria-label={t("prefs.liveCardsStyle", "LIVE Cards Style")}>
      {LIVE_CARDS_STYLES.map((v) => (
        <button
          key={v}
          type="button"
          className={classes.option}
          style={{ flex: "1 0 45%", minHeight: 44 }}
          aria-pressed={style === v}
          onClick={() => setStyle(v)}
          data-testid={`cards-style-${v}`}
        >
          <span
            className={classes.swatch}
            style={{ display: "inline-block", width: 14, height: 14, marginInlineEnd: 6, verticalAlign: "-2px", background: `linear-gradient(135deg, ${CARDS_STYLE_OPTIONS[v].bg} 55%, ${CARDS_STYLE_OPTIONS[v].accent} 55%)` }}
            aria-hidden="true"
          />
          {label(v)}
        </button>
      ))}
    </div>
  );
}
