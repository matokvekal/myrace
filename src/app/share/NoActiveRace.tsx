/**
 * A connected TV whose race is deleted, unpublished or invalid. Static: nothing here (or behind it)
 * calls the server, and only a person starts a new connection.
 */
import React from "react";
import styles from "./noActiveRace.module.css";

export function NoActiveRace() {
  return (
    <div className={styles.screen} data-testid="tv-no-race">
      <div className={styles.brand}>COMMISSAIRE</div>
      <h1>No active race</h1>
      <p>See you at the next race!</p>
      <a className={styles.button} href={`${import.meta.env.BASE_URL}tv/index.html`} autoFocus>
        Connect to a race
      </a>
    </div>
  );
}
