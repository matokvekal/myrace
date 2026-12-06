/** Classic race card on CREATE. Real race data only: a field the race doesn't have is left out. */
import React from "react";
import styles from "./raceInfo.module.css";
import Icons from "@/constants/Icons";
import { RaceProps } from "@/types/types";
import { useRaceFacts } from "./useRaceFacts";

const Item: React.FC<{ side: "left" | "right"; icon: string; alt: string; children: React.ReactNode }> = ({ side, icon, alt, children }) => (
  <div className={styles[side]}>
    {children && (
      <>
        <img src={icon} alt={alt} width={14} height={14} />
        <div className={styles.rowData} dir="auto">{children}</div>
      </>
    )}
  </div>
);

const RaceInfo: React.FC<RaceProps> = (race) => {
  const facts = useRaceFacts(race);
  const course = [facts.kind, facts.distance ? `${facts.distance} km` : ""].filter(Boolean).join(" · ");

  return (
    <div className={styles.raceInfo} data-testid="race-info">
      <div className={`${styles.row} ${styles.header}`}>
        <div dir="auto">{race.name}</div>
      </div>
      <div className={styles.row}>Details</div>

      <div className={styles.row}>
        <Item side="left" icon={Icons.date} alt="date">{[race.date, race.time].filter(Boolean).join(" ")}</Item>
        <Item side="right" icon={Icons.earth} alt="location">{facts.location}</Item>
      </div>
      <div className={styles.row}>
        <Item side="left" icon={Icons.road} alt="course">{course}</Item>
        <Item side="right" icon={Icons.bike} alt="riders">{facts.riders > 0 ? `${facts.riders} riders` : ""}</Item>
      </div>
      {(facts.manager || facts.rulesUrl) && (
        <>
          <div className={`${styles.row} ${styles.bottom}`}>
            <div className={styles.left}>{facts.manager && <div className={styles.rowHead}>Race manager</div>}</div>
            <div className={styles.right}>{facts.rulesUrl && <div className={styles.rowHead}>Racing terms</div>}</div>
          </div>
          <div className={styles.row}>
            <Item side="left" icon={Icons.rider1} alt="race manager">{facts.manager}</Item>
            <Item side="right" icon={Icons.calander} alt="racing terms">
              {facts.rulesUrl ? <a href={facts.rulesUrl} target="_blank" rel="noopener noreferrer">Rules</a> : null}
            </Item>
          </div>
        </>
      )}
    </div>
  );
};

export default RaceInfo;
