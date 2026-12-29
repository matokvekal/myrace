import React from "react";
import styles from "./loader.module.css";

/**
 * App loading spinner. Pure CSS on purpose (BUGS.md #1): this used to pull in
 * `@mui/material` + `@emotion` for a single spinner, which dominated the initial
 * bundle. Same look, no dependency.
 */
/** `logo`: the whole-screen start-up loader; small in-page loaders stay a bare spinner. */
const Loader: React.FC<{ logo?: boolean }> = ({ logo = false }) => (
  <div className={logo ? styles.screen : styles.wrap}>
    {logo && <img className={styles.logo} src={`${import.meta.env.BASE_URL}brand/logo-transparent.png`} alt="COMMISSAIRE" data-testid="loader-logo" />}
    <div className={styles.spinner} role="status" aria-label="Loading" />
  </div>
);

export default Loader;
