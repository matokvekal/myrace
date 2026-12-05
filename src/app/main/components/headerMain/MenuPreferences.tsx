/**
 * Preferences inside the side menu (appearance, LIVE cards style, language, race setup), one implementation for both appearances:
 * each passes its own CSS module as `styles`.
 */
import React from "react";
import { useTranslation } from "react-i18next";
import { ChevronDown, Globe, LayoutGrid, Palette, Timer } from "lucide-react";
import { SUPPORTED_LANGUAGES } from "../../../i18n/i18n";
import RiderFlag from "../../../race/components/riderFlag/RiderFlag";
import { useTheme, type Theme } from "@/hooks/useTheme";
import { useSkin, type Skin } from "@/hooks/useSkin";
import { useAppearance, APPEARANCES } from "@/stores/appearanceStore";
import { useCheckInLayout, CHECKIN_LAYOUTS } from "@/stores/checkInLayoutStore";
import { useLiveCardsStyle, LIVE_CARDS_STYLES, type LiveCardsStyle } from "@/stores/liveCardsStyleStore";
import RaceSetupSettings, { useRaceSetupSummary } from "@/components/raceSetup/RaceSetupSettings";
import type { PrefSection, SideMenu } from "./useSideMenu";

const THEME_OPTIONS: { value: Theme; labelKey: string; label: string; bg: string; accent: string }[] = [
  { value: 'light',    labelKey: 'prefs.themeLight', label: 'Light', bg: '#f5f8fc', accent: '#63a6fc' },
  { value: 'dark',     labelKey: 'prefs.themeDark',  label: 'Dark',  bg: '#161b22', accent: '#63a6fc' },
  { value: 'contrast', labelKey: 'prefs.themeSun',   label: 'Sun',   bg: '#ffffff', accent: '#0057ff' },
];

const CARDS_STYLE_OPTIONS: Record<LiveCardsStyle, { label: string; bg: string; accent: string }> = {
  sunlight: { label: 'Sunlight', bg: '#ffffff', accent: '#0a0a0a' },
  night:    { label: 'Night', bg: '#0d0f12', accent: '#ffd600' },
  metallic: { label: 'Metallic Plates', bg: '#f8fafc', accent: '#8b97a8' },
  original: { label: 'Original', bg: '#4a8ee7', accent: '#10151f' },
};

const SKIN_OPTIONS: { value: Skin; label: string; bg: string; radius: string }[] = [
  { value: 'classic', label: 'Classic', bg: 'linear-gradient(145deg, #63a6fc, #4a8ee7)', radius: '4px' },
  { value: 'gaming',  label: 'Pro',     bg: 'linear-gradient(145deg, #1d3d78, #e0a92c)', radius: '1px' },
];

export default function MenuPreferences({ menu, styles }: { menu: SideMenu; styles: Record<string, string> }) {
  const { openSection, toggleSection } = menu;
  const { t, i18n } = useTranslation();
  const { theme, setTheme } = useTheme();
  const { skin, setSkin } = useSkin();
  const raceSetupSummary = useRaceSetupSummary();
  const appearance = useAppearance((s) => s.appearance);
  const setAppearance = useAppearance((s) => s.setAppearance);
  const checkInLayout = useCheckInLayout((s) => s.layout);
  const setCheckInLayout = useCheckInLayout((s) => s.setLayout);
  const appearanceLabel = (a: string) => t(`prefs.design.${a}`, a === "modern" ? "Modern" : "Classic");

  const cardsStyle = useLiveCardsStyle((s) => s.style);
  const setCardsStyle = useLiveCardsStyle((s) => s.setStyle);
  const cardsStyleLabel = (v: LiveCardsStyle) => t(`prefs.cards.${v}`, CARDS_STYLE_OPTIONS[v].label);

  const currentLang =
    SUPPORTED_LANGUAGES.find(l => l.code === i18n.resolvedLanguage) ?? SUPPORTED_LANGUAGES[0];
  const themeOpt = THEME_OPTIONS.find(o => o.value === theme) ?? THEME_OPTIONS[0];
  const skinOpt = SKIN_OPTIONS.find(o => o.value === skin) ?? SKIN_OPTIONS[0];

  // One-line value shown on a collapsed section header.
  const summaries: Record<PrefSection, string> = {
    appearance: `${appearanceLabel(appearance)} · ${t(themeOpt.labelKey, themeOpt.label)} · ${t(`prefs.skin.${skinOpt.value}`, skinOpt.label)}`,
    liveCards: cardsStyleLabel(cardsStyle),
    language: currentLang.label,
    timing: raceSetupSummary,
  };

  /** Collapsible preference group: header button + body, one open at a time. */
  const section = (key: PrefSection, icon: React.ReactNode, title: string, body: React.ReactNode) => {
    const open = openSection === key;
    const bodyId = `prefs-${key}-body`;
    return (
      <div className={`${styles.prefSection} ${open ? styles.prefSectionOpen : ''}`}>
        <button
          type="button"
          className={styles.prefHeader}
          aria-expanded={open}
          aria-controls={bodyId}
          onClick={() => toggleSection(key)}
          data-testid={`prefs-${key}`}
        >
          <span className={styles.prefIcon} aria-hidden="true">{icon}</span>
          <span className={styles.prefTitle}>{title}</span>
          {!open && <span className={styles.prefSummary} dir="auto">{summaries[key]}</span>}
          <ChevronDown className={styles.prefChevron} aria-hidden="true" />
        </button>
        {open && (
          <div id={bodyId} className={styles.prefBody} role="group" aria-label={title}>
            {body}
          </div>
        )}
      </div>
    );
  };

  return (
    <>
          <div className={styles.groupLabel}>{t("nav.preferences", "Preferences")}</div>
          <div className={styles.prefs}>
            {section('appearance', <Palette />, t("prefs.appearance", "Appearance"), (
              <>
                <div className={styles.fieldLabel} id="prefs-design-label">{t("prefs.designLabel", "Design")}</div>
                <div className={styles.segmented} role="group" aria-labelledby="prefs-design-label">
                  {APPEARANCES.map(a => (
                    <button
                      key={a}
                      type="button"
                      className={styles.segment}
                      aria-pressed={appearance === a}
                      aria-label={`${a === "modern" ? "Modern" : "Classic"} design`}
                      onClick={() => setAppearance(a)}
                      data-testid={`appearance-${a}`}
                    >
                      {appearanceLabel(a)}
                    </button>
                  ))}
                </div>
                {appearance === "modern" && (
                  <>
                    <div className={styles.fieldLabel} id="prefs-checkin-label">{t("prefs.checkInLayout", "Check-In Layout")}</div>
                    <div className={styles.segmented} role="group" aria-labelledby="prefs-checkin-label">
                      {CHECKIN_LAYOUTS.map(l => (
                        <button
                          key={l}
                          type="button"
                          className={styles.segment}
                          aria-pressed={checkInLayout === l}
                          onClick={() => setCheckInLayout(l)}
                          data-testid={`checkin-layout-option-${l}`}
                        >
                          {l === "grid" ? t("prefs.checkIn.grid", "Bib Grid") : t("prefs.checkIn.plates", "Bib Plates")}
                        </button>
                      ))}
                    </div>
                  </>
                )}
                <div className={styles.fieldLabel} id="prefs-theme-label">{t("prefs.theme", "Theme")}</div>
                <div className={styles.segmented} role="group" aria-labelledby="prefs-theme-label">
                  {THEME_OPTIONS.map(opt => (
                    <button
                      key={opt.value}
                      type="button"
                      className={styles.segment}
                      aria-pressed={theme === opt.value}
                      aria-label={`${opt.label} theme`}
                      onClick={() => setTheme(opt.value)}
                    >
                      <span
                        className={styles.swatch}
                        style={{ background: `linear-gradient(135deg, ${opt.bg} 55%, ${opt.accent} 55%)` }}
                        aria-hidden="true"
                      />
                      {t(opt.labelKey, opt.label)}
                    </button>
                  ))}
                </div>
                <div className={styles.fieldLabel} id="prefs-skin-label">{t("prefs.buttonStyle", "Button style")}</div>
                <div className={styles.segmented} role="group" aria-labelledby="prefs-skin-label">
                  {SKIN_OPTIONS.map(opt => (
                    <button
                      key={opt.value}
                      type="button"
                      className={styles.segment}
                      aria-pressed={skin === opt.value}
                      aria-label={`${opt.label} button style`}
                      onClick={() => setSkin(opt.value)}
                    >
                      <span
                        className={styles.swatch}
                        style={{ background: opt.bg, borderRadius: opt.radius }}
                        aria-hidden="true"
                      />
                      {t(`prefs.skin.${opt.value}`, opt.label)}
                    </button>
                  ))}
                </div>
              </>
            ))}

            {section('liveCards', <LayoutGrid />, t("prefs.liveCardsStyle", "LIVE Cards Style"), (
              <div className={styles.segmented} style={{ flexWrap: "wrap" }} role="group" aria-label={t("prefs.liveCardsStyle", "LIVE Cards Style")}>
                {LIVE_CARDS_STYLES.map(v => (
                  <button
                    key={v}
                    type="button"
                    className={styles.segment}
                    style={{ flex: "1 0 45%", minHeight: 44 }}
                    aria-pressed={cardsStyle === v}
                    onClick={() => setCardsStyle(v)}
                    data-testid={`cards-style-${v}`}
                  >
                    <span
                      className={styles.swatch}
                      style={{ background: `linear-gradient(135deg, ${CARDS_STYLE_OPTIONS[v].bg} 55%, ${CARDS_STYLE_OPTIONS[v].accent} 55%)` }}
                      aria-hidden="true"
                    />
                    {cardsStyleLabel(v)}
                  </button>
                ))}
              </div>
            ))}

            {section('language', <Globe />, t("prefs.language", "Language"), (
              <div className={styles.selectRow}>
                <span className={styles.selectFlag} aria-hidden="true">
                  <RiderFlag flag={currentLang.flag} size={22} />
                </span>
                <select
                  className={styles.select}
                  value={currentLang.code}
                  onChange={(e) => i18n.changeLanguage(e.target.value)}
                  aria-label={t("prefs.language", "Language")}
                  data-testid="language-select"
                >
                  {SUPPORTED_LANGUAGES.map(opt => (
                    <option key={opt.code} value={opt.code}>{opt.label}</option>
                  ))}
                </select>
              </div>
            ))}

            {section('timing', <Timer />, t("prefs.timing", "Race Setup"), (
              <RaceSetupSettings />
            ))}
          </div>
    </>
  );
}
