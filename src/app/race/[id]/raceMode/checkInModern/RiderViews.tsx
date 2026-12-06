/**
 * MODERN Check-In riders: "Bib Plates" and "Bib Grid". Presentation only. What may be done (check, edit, status) and
 * what it does are decided by CheckIn, exactly as for the Classic rows; these only draw it and report taps.
 */
import React from "react";
import { Check, ChevronDown, Hash, MoreHorizontal, Pencil } from "lucide-react";
import type { RiderProps } from "@/types/types";
import styles from "./checkInModern.module.css";

export interface RiderViewProps {
  rider: RiderProps;
  color: string;
  standing: number | null;
  /** The wave is under way: the check can't change any more. */
  locked: boolean;
  /** Bib and name edits allowed. */
  canEdit: boolean;
  /** The bib editor while this rider's bib is being changed, else null. */
  bibEditor: React.ReactNode;
  saved: boolean;
  onToggle: () => void;
  onEditBib: () => void;
  onEditName: () => void;
  onStatus: () => void;
}

const OUT = ["DNS", "DNF", "DSQ"];

const rowProps = ({ rider, standing }: RiderViewProps) => ({
  "data-testid": `checkin-row-${rider.bibNumber}`,
  "data-checked": rider.checked ? "yes" : "no",
  "data-status": rider.status,
  "data-standing": standing ?? "",
});

const statusLabel = (r: RiderProps) => `${OUT.includes(r.status) ? `${r.status}, status` : "Status"} for #${r.bibNumber}`;

export function PlateRider(props: RiderViewProps) {
  const { rider, color, standing, locked, canEdit, bibEditor, saved, onToggle, onEditBib, onEditName, onStatus } = props;
  const out = OUT.includes(rider.status);
  return (
    <div {...rowProps(props)} className={styles.plate} data-in={rider.checked || undefined} data-out={out || undefined}>
      <span className={styles.colorBar} style={{ background: color }} title={rider.category} />
      <span className={styles.number}>{rider.bibNumber}</span>
      <span className={styles.name} dir="auto">
        {rider.lastName} {rider.firstName}
      </span>
      <div className={styles.tools}>
        {bibEditor ?? (
          <>
            {standing != null && <span className={styles.standing} title="Standing">S{standing}</span>}
            {canEdit && (
              <button type="button" className={styles.tool} onClick={onEditBib} aria-label={`Edit bib ${rider.bibNumber}`} title="Edit bib number" data-testid={`checkin-editbib-${rider.bibNumber}`}>
                <Hash aria-hidden="true" />
              </button>
            )}
            {canEdit && (
              <button type="button" className={styles.tool} onClick={onEditName} aria-label={`Edit name of #${rider.bibNumber}`} title="Edit name" data-testid={`checkin-editname-${rider.bibNumber}`}>
                <Pencil aria-hidden="true" />
              </button>
            )}
            <button type="button" className={styles.tool} data-status-out={out || undefined} onClick={onStatus} aria-label={statusLabel(rider)}>
              {out ? rider.status : "Status"} <ChevronDown aria-hidden="true" />
            </button>
            {saved && <span className={styles.saved}>✓ Saved</span>}
          </>
        )}
      </div>
      {!out &&
        (locked ? (
          <span className={styles.check} data-locked="true" title="Check-in locked">
            {rider.checked ? "✓ In" : "—"}
          </span>
        ) : (
          <button
            type="button"
            className={styles.check}
            onClick={onToggle}
            aria-pressed={!!rider.checked}
            aria-label={rider.checked ? `Undo check-in #${rider.bibNumber}` : `Check in #${rider.bibNumber}`}
            data-testid={`checkin-check-${rider.bibNumber}`}
          >
            <span className={styles.circle}>{rider.checked && <Check aria-hidden="true" />}</span>
          </button>
        ))}
    </div>
  );
}

/**
 * Two targets only, both large and apart: the tile checks in (tap again to undo), the bar under it opens the rider's
 * menu (status, bib, name). Nothing small to hit by mistake.
 */
export function TileRider(props: RiderViewProps) {
  const { rider, color, standing, locked, bibEditor, saved, onToggle, onStatus } = props;
  const out = OUT.includes(rider.status);
  const checkable = !out && !locked;
  const body = (
    <>
      <span className={styles.tileTop}>
        <span className={styles.tileStanding}>{standing != null ? `S${standing}` : ""}</span>
        {!out && (!locked || rider.checked) && <span className={styles.circle}>{rider.checked && <Check aria-hidden="true" />}</span>}
      </span>
      <span className={styles.tileNumber}>{rider.bibNumber}</span>
      <span className={styles.tileName} dir="auto">
        {rider.lastName} {rider.firstName}
      </span>
      {out && <span className={styles.tileOut}>{rider.status}</span>}
      {saved && <span className={styles.saved}>✓ Saved</span>}
    </>
  );
  return (
    <div {...rowProps(props)} className={styles.tile} data-in={rider.checked || undefined} data-out={out || undefined} data-editing={bibEditor ? "true" : undefined}>
      <span className={styles.tileBar} style={{ background: color }} title={rider.category} />
      {bibEditor ? (
        <div className={styles.tileEditor}>
          <span className={styles.name} dir="auto">{rider.lastName} {rider.firstName}</span>
          {bibEditor}
        </div>
      ) : (
        <>
          {checkable ? (
            <button
              type="button"
              className={styles.tileMain}
              onClick={onToggle}
              aria-pressed={!!rider.checked}
              aria-label={rider.checked ? `Undo check-in #${rider.bibNumber}` : `Check in #${rider.bibNumber}`}
              data-testid={`checkin-check-${rider.bibNumber}`}
            >
              {body}
            </button>
          ) : (
            <div className={styles.tileMain}>{body}</div>
          )}
          <button type="button" className={styles.tileMenu} onClick={onStatus} aria-label={statusLabel(rider)}>
            <MoreHorizontal aria-hidden="true" />
          </button>
        </>
      )}
    </div>
  );
}
