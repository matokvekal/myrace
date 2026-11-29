import React from "react";
import styles from "./categories.module.css";

export type UciRuleId = "pct80" | "lapped";

/**
 * "UCI Rules" group of the category edit form (More section): two independent switches, both OFF by
 * default so a category keeps today's behaviour. They only enable alerts on Live and the removal
 * buttons in the rider's double-tap menu; nothing is ever removed automatically.
 */
export function UciRulesField({
  rule80,
  ruleLapped,
  onChange,
  renderHelp,
}: {
  rule80: boolean;
  ruleLapped: boolean;
  onChange: (patch: { rule80?: boolean; ruleLapped?: boolean }) => void;
  /** Optional slot after each checkbox (the "?" help button; it must not toggle the checkbox). */
  renderHelp?: (rule: UciRuleId) => React.ReactNode;
}) {
  return (
    <div className={styles.formLine} role="group" aria-label="UCI Rules" data-testid="uci-rules">
      <span className={styles.fieldLabel}>UCI Rules</span>
      <span className={styles.uciRules}>
        <span className={styles.uciRule}>
          <label className={styles.uciCheck}>
            <input type="checkbox" data-testid="uci-rule-80" checked={rule80} onChange={(e) => onChange({ rule80: e.target.checked })} />
            Enable 80% Rule
          </label>
          {renderHelp?.("pct80")}
        </span>
        <span className={styles.uciRule}>
          <label className={styles.uciCheck}>
            <input type="checkbox" data-testid="uci-rule-lapped" checked={ruleLapped} onChange={(e) => onChange({ ruleLapped: e.target.checked })} />
            Enable Lapped Rule
          </label>
          {renderHelp?.("lapped")}
        </span>
      </span>
    </div>
  );
}
