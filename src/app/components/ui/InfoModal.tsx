"use client";

import { useEffect, useId } from "react";
import baseStyles from "./deleteConfirmModal.module.css";
import styles from "./infoModal.module.css";

interface InfoModalProps {
  title: string;
  onClose: () => void;
  children: React.ReactNode;
  testId?: string;
}

/**
 * A small read-only dialog. It reuses the overlay and card of the app's existing modal
 * (deleteConfirmModal.module.css) and adds only a scrollable, left-aligned body and a Close button.
 * Closes with the button, Escape or a tap on the overlay.
 */
export default function InfoModal({ title, onClose, children, testId }: InfoModalProps) {
  const titleId = useId();
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div className={baseStyles.overlay} onClick={onClose} data-testid={testId ? `${testId}-overlay` : undefined}>
      <div
        className={`${baseStyles.modal} ${styles.card}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        data-testid={testId}
        onClick={(e) => e.stopPropagation()}
      >
        <h3 id={titleId} className={styles.title}>{title}</h3>
        <div className={styles.body}>{children}</div>
        <div className={styles.actions}>
          <button type="button" className={baseStyles.cancelBtn} onClick={onClose} data-testid={testId ? `${testId}-close` : undefined} autoFocus>
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
