/**
 * A connected TV whose race is deleted, unpublished or invalid. Static: nothing here (or behind it)
 * calls the server, and only a person starts a new connection.
 */
import React, { useEffect, useState } from "react";
import styles from "./noActiveRace.module.css";

const BG = `${import.meta.env.BASE_URL}tv/bg-v1`;

/** The pairing page's video, fetched once into memory so looping never downloads again. */
function useLocalVideo(url: string) {
  const [src, setSrc] = useState<string>();
  useEffect(() => {
    let off = false;
    let made: string | undefined;
    fetch(url)
      .then((r) => (r.ok ? r.blob() : null))
      .then((b) => {
        if (b && !off) setSrc((made = URL.createObjectURL(b)));
      })
      .catch(() => undefined); // the still image stays
    return () => {
      off = true;
      if (made) URL.revokeObjectURL(made);
    };
  }, [url]);
  return src;
}

export function NoActiveRace() {
  const video = useLocalVideo(`${BG}.mp4`);
  return (
    <div className={styles.screen} data-testid="tv-no-race" style={{ backgroundImage: `url(${BG}.jpg)` }}>
      {video && <video className={styles.video} src={video} muted loop autoPlay playsInline />}
      <div className={styles.shade} />
      <img className={styles.brand} src={`${import.meta.env.BASE_URL}brand/logo-white.png`} alt="COMMISSAIRE" />
      <h1>No active race</h1>
      <p>See you at the next race!</p>
      <a className={styles.button} href={`${import.meta.env.BASE_URL}tv/index.html`} autoFocus>
        Connect to a race
      </a>
    </div>
  );
}
