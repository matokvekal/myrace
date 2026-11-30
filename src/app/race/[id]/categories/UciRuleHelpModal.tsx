import React from "react";
import InfoModal from "@/components/ui/InfoModal";
import { POLICY_DISCLAIMER, UCI_REGULATION, UCI_RULE_HELP, type HelpSection, type UciRuleHelpId } from "../../../config/uciRulesHelp";
import styles from "./categories.module.css";

const Section = ({ section }: { section: HelpSection }) => (
  <div className={styles.uciHelpSection}>
    <h4 className={styles.uciHelpHeading}>{section.heading}</h4>
    {section.paragraphs?.map((p) => (
      <p key={p} className={styles.uciHelpText}>{p}</p>
    ))}
    {section.bullets && (
      <ul className={styles.uciHelpList}>
        {section.bullets.map((b) => (
          <li key={b}>{b}</li>
        ))}
      </ul>
    )}
  </div>
);

/**
 * The "?" dialog of a UCI rule: the official regulation and Commissaire's own behaviour in two clearly
 * separate blocks. All text comes from config/uciRulesHelp.ts. Works whether or not the rule is enabled.
 */
export function UciRuleHelpModal({ rule, onClose }: { rule: UciRuleHelpId; onClose: () => void }) {
  const help = UCI_RULE_HELP[rule];
  return (
    <InfoModal title={help.title} onClose={onClose} testId="uci-help">
      <section className={styles.uciHelpBlock} data-testid="uci-help-official" aria-label="Official UCI regulation">
        <div className={styles.uciHelpTag} data-kind="official">Official UCI regulation</div>
        <p className={styles.uciHelpMeta}>{help.official.articles}</p>
        {help.official.sections.map((s) => (
          <Section key={s.heading} section={s} />
        ))}
        <p className={styles.uciHelpMeta} data-testid="uci-help-version">
          {UCI_REGULATION.name}. Edition {UCI_REGULATION.edition}. In force from {UCI_REGULATION.effective}.
        </p>
        <a className={styles.uciHelpLink} href={UCI_REGULATION.url} target="_blank" rel="noopener noreferrer" data-testid="uci-help-link">
          {UCI_REGULATION.linkLabel}
        </a>
      </section>

      <section className={styles.uciHelpBlock} data-testid="uci-help-policy" aria-label="Commissaire classification policy">
        <div className={styles.uciHelpTag} data-kind="policy">Commissaire behaviour (not an official UCI interpretation)</div>
        <p className={styles.uciHelpMeta}>{POLICY_DISCLAIMER}</p>
        {help.policy.sections.map((s) => (
          <Section key={s.heading} section={s} />
        ))}
      </section>
    </InfoModal>
  );
}
