import { Link } from "react-router-dom";
import styles from "./arcadeTopbar.module.css";

import BrandLogo from "../brand/BrandLogo";

/** Brand bar for the public "arcade" pages (landing / sign-up / contact). */
function ArcadeTopbar() {
  return (
    <div className={styles.topbar}>
      <Link to="/" className={styles.lockup} aria-label="Commissaire home">
        <BrandLogo kind="wordmark" on="dark" height={60} />
        <span className={styles.wordmark}>
          <span className={styles.sub}>Race Control</span>
        </span>
      </Link>
      <Link to="/contact" className={styles.navLink}>
        Contact
      </Link>
    </div>
  );
}

export default ArcadeTopbar;
