import type { TFunction } from "i18next";

/** A location nobody filled in is stored as "TBD" (saveRace); on screen it reads "Not specified". */
export const knownLocation = (location: unknown): string => {
  const text = typeof location === "string" ? location.trim() : "";
  return text.toUpperCase() === "TBD" ? "" : text;
};

export const locationLabel = (location: unknown, t: TFunction): string =>
  knownLocation(location) || t("race.locationUnspecified", "Not specified");
