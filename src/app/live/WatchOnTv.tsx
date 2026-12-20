/** "Watch on TV" on the public race page: no account, this race only. */
import React from "react";
import TvDialog from "./TvDialog";
import TvPairForm from "./TvPairForm";

export default function WatchOnTv({ raceId, raceName, onClose }: { raceId: string; raceName: string; onClose: () => void }) {
  return (
    <TvDialog raceName={raceName} onClose={onClose}>
      <TvPairForm raceId={raceId} onClose={onClose} />
    </TvDialog>
  );
}
