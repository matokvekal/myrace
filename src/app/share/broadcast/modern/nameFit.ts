/**
 * Rider names must fit their row without being cut — pure. Widths are design units. First the font shrinks a little,
 * then first/middle names become initials, and only a name that still cannot fit may wrap. Surnames are never cut.
 */
const CHAR_EM = 0.6; // average glyph width of the bold name faces, in em
export const MIN_NAME_SIZE = 13;

export const textWidth = (text: string, size: number) => text.length * size * CHAR_EM;

export const fitSize = (text: string, width: number, base: number) =>
  Math.max(MIN_NAME_SIZE, Math.min(base, Math.floor(width / (Math.max(1, text.length) * CHAR_EM))));

export const initials = (names: string) =>
  names
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => `${w[0]}.`)
    .join(" ");

/** One-line form: "First Last", or "F. Last" when the full name would have to shrink too far. */
export function fitLine(first: string, last: string, width: number, base: number): { text: string; size: number; wrap: boolean } {
  let text = [first, last].filter(Boolean).join(" ");
  if (first && last && fitSize(text, width, base) < base * 0.82) text = `${initials(first)} ${last}`;
  const size = fitSize(text, width, base);
  return { text, size, wrap: textWidth(text, size) > width };
}

/** Two-line form: surname over first name; first names become initials only when their line is too short. */
export function fitStack(first: string, last: string, width: number, base: number): { surname: string; size: number; wrap: boolean; given: string } {
  const surname = last || first;
  const size = fitSize(surname, width, base);
  const given = last ? (textWidth(first, MIN_NAME_SIZE) > width ? initials(first) : first) : "";
  return { surname, size, wrap: textWidth(surname, size) > width, given };
}
