/**
 * Children's privacy — the ONE rule for names shown to the public (spectator page, TV, public API,
 * exports). Judges and members never go through here. Original rider data is never changed: this
 * returns a masked COPY.
 *
 *  - rider.hideNamePublicly            → no name at all (bib only); overrides everything else.
 *  - category.childrenCategory         → first-name initial + full surname ("Daniel Cohen" → "D. Cohen"),
 *    unless category.showFullNamePublicly (the organizer's explicit publication-consent confirmation).
 *  - anything else (incl. old races with the flags absent) → unchanged.
 */
interface NamedRider {
  firstName?: string | null;
  middleName?: string | null;
  lastName?: string | null;
  hideNamePublicly?: boolean | null;
}
interface PrivacyCategory {
  childrenCategory?: boolean | null;
  showFullNamePublicly?: boolean | null;
}

/** First letter of a name + ".", safe for Hebrew and astral characters ("דניאל" → "ד."). */
export function nameInitial(first: string | null | undefined): string {
  const f = (first ?? "").trim();
  if (!f) return "";
  const ch = Array.from(f)[0]!;
  return `${ch.toLocaleUpperCase()}.`;
}

export const namesArePrivate = (rider: NamedRider, category?: PrivacyCategory | null): boolean =>
  !!rider.hideNamePublicly || (!!category?.childrenCategory && !category.showFullNamePublicly);

export function publicRiderName<T extends NamedRider>(rider: T, category?: PrivacyCategory | null): T {
  if (rider.hideNamePublicly) return { ...rider, firstName: "", middleName: null, lastName: "" };
  if (category?.childrenCategory && !category.showFullNamePublicly) {
    return { ...rider, firstName: nameInitial(rider.firstName), middleName: null };
  }
  return rider;
}

/** A name-less (hidden) rider is shown by bib only: "#7". Otherwise the usual joined name. */
export function publicDisplayName(r: NamedRider & { bibNumber?: number | null }): string {
  const name = [r.firstName, r.middleName, r.lastName].filter(Boolean).join(" ");
  return name || (r.bibNumber ? `#${r.bibNumber}` : "");
}
