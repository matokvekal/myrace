import React from "react";
import styles from "./categories.module.css";

/**
 * "Children's privacy" group of the category edit form. Both OFF by default. The server masks names on every
 * public page, API and the TV ("Daniel Cohen" → "D. Cohen"); judges always see full names. Allowing full public
 * names is the organizer's confirmation that publication consent exists.
 */
export function ChildrenPrivacyField({
  childrenCategory,
  showFullNamePublicly,
  onChange,
}: {
  childrenCategory: boolean;
  showFullNamePublicly: boolean;
  onChange: (patch: { childrenCategory?: boolean; showFullNamePublicly?: boolean }) => void;
}) {
  return (
    <div className={styles.formLine} role="group" aria-label="Children's privacy" data-testid="children-privacy">
      <span className={styles.fieldLabel}>Privacy</span>
      <span className={styles.uciRules}>
        <label className={styles.uciCheck}>
          <input
            type="checkbox"
            data-testid="children-category"
            checked={childrenCategory}
            onChange={(e) => onChange(e.target.checked ? { childrenCategory: true } : { childrenCategory: false, showFullNamePublicly: false })}
          />
          Children&apos;s category (public pages show D. Cohen)
        </label>
        {childrenCategory && (
          <label className={styles.uciCheck}>
            <input
              type="checkbox"
              data-testid="show-full-name-publicly"
              checked={showFullNamePublicly}
              onChange={(e) => onChange({ showFullNamePublicly: e.target.checked })}
            />
            Show full names publicly (I confirm publication consent)
          </label>
        )}
      </span>
    </div>
  );
}
