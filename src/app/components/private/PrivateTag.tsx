import { Lock } from "lucide-react";
import { useTranslation } from "react-i18next";
import styles from "./private.module.css";

/** Menu entries only this account gets (private / experimental) carry this class and tag. Presentation only: access is decided elsewhere. */
export const privateClass = styles.accent;

export default function PrivateTag() {
  const { t } = useTranslation();
  return (
    <span className={styles.tag} data-testid="private-tag">
      <Lock size={11} aria-hidden="true" />
      {t("menu.onlyYou", "Only you")}
    </span>
  );
}
