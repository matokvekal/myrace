/** RESULTS bib plate: a square in the category's own colour, with black or white digits, whichever reads better. */
import type { CSSProperties } from "react";
import { contrastText, normalizeColor } from "@/utils/bibColors";

const NO_COLOR = "#5d6b82";

export function plateStyle(color: string | null | undefined): CSSProperties {
  const background = normalizeColor(color) ?? color ?? NO_COLOR;
  return { background, color: contrastText(background) };
}
