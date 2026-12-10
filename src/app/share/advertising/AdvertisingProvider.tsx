import React, { createContext, useContext, useEffect, useMemo, useRef, useState } from "react";
import { ADVERTISING_DISABLED, DISABLED_SOURCE, type AdvertisingSource } from "./source";
import { selectCreatives, type AiringLog } from "./select";
import type { AdContext, AdvertisingConfig, PlacementId, SelectedCreative } from "./types";

type Scope = Omit<AdContext, "now">;

interface AdvertisingState {
  config: AdvertisingConfig;
  scope: Scope;
  /** Fullscreen airings this session (frequency limits). In memory only — never stored or sent. */
  airings: React.MutableRefObject<AiringLog>;
}

const NO_LOG = { current: new Map() } as React.MutableRefObject<AiringLog>;
const Ctx = createContext<AdvertisingState>({ config: ADVERTISING_DISABLED, scope: {}, airings: NO_LOG });

/**
 * Supplies the advertising configuration (from an `AdvertisingSource`) and where the page stands (race,
 * phase…) to every AdSlot below. Without a provider — or with the disabled source — every slot is empty.
 * A source that fails to load leaves advertising OFF; it never affects the race data.
 */
export function AdvertisingProvider({ source = DISABLED_SOURCE, scope, children }: { source?: AdvertisingSource; scope: Scope; children: React.ReactNode }) {
  const [config, setConfig] = useState<AdvertisingConfig>(ADVERTISING_DISABLED);
  const airings = useRef<AiringLog>(new Map());
  const raceUuid = scope.raceUuid ?? null;
  useEffect(() => {
    let alive = true;
    if (source === DISABLED_SOURCE) {
      setConfig(ADVERTISING_DISABLED);
      return;
    }
    source
      .load({ raceUuid })
      .then((c) => alive && setConfig(c))
      .catch(() => alive && setConfig(ADVERTISING_DISABLED));
    return () => {
      alive = false;
    };
  }, [source, raceUuid]);
  const value = useMemo(
    () => ({ config, scope, airings }),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- scope compared by value
    [config, scope.raceUuid, scope.categoryUuid, scope.federation, scope.phase],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export const useAdvertising = () => useContext(Ctx);

/** Narrows where the ads below appear (the race once it has loaded, its phase…), keeping the provider's config. */
export function AdScope({ scope, children }: { scope: Scope; children: React.ReactNode }) {
  const parent = useContext(Ctx);
  const value = useMemo(
    () => ({ ...parent, scope: { ...parent.scope, ...scope } }),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- scope compared by value
    [parent, scope.raceUuid, scope.categoryUuid, scope.federation, scope.phase],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

/** The rotation list for a placement here and now (empty when advertising is off). */
export function useAdCreatives(placement: PlacementId, extra: Partial<Scope> = {}): SelectedCreative[] {
  const { config, scope } = useAdvertising();
  const categoryUuid = extra.categoryUuid ?? scope.categoryUuid ?? null;
  // Campaign windows are checked to the minute: a new list at most once a minute, not on every render.
  const minute = Math.floor(Date.now() / 60_000);
  return useMemo(
    () => (config.enabled ? selectCreatives(config, placement, { ...scope, categoryUuid, now: Date.now() }) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- scope compared by value, re-evaluated each minute
    [config, placement, scope.raceUuid, scope.federation, scope.phase, categoryUuid, minute],
  );
}
