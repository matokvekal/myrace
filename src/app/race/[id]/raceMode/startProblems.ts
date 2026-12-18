/**
 * Why a start group cannot start, as data. StartManager decides WHAT is wrong; Classic shows the English line
 * (`problemText`), Modern the translated one. Both always say the same thing about the same problem.
 */
export type StartProblem =
  | { code: "noCategories" }
  | { code: "notSaved" }
  | { code: "noLaps" | "noRiders"; category: string }
  | { code: "noBib" | "dupBib" | "notChecked"; category: string; count: number };

const riders = (n: number) => `${n} rider${n > 1 ? "s" : ""}`;

export function problemText(p: StartProblem): string {
  switch (p.code) {
    case "noCategories": return "No categories assigned to this start group";
    case "notSaved": return "The start could not be saved on this device. Nothing was started: try again.";
    case "noLaps": return `"${p.category}": no laps configured`;
    case "noRiders": return `"${p.category}": no riders assigned`;
    case "noBib": return `"${p.category}": ${riders(p.count)} without a bib number`;
    case "dupBib": return `"${p.category}": ${riders(p.count)} with a duplicate bib number`;
    case "notChecked": return `"${p.category}": ${riders(p.count)} not checked in`;
  }
}

type T = (key: string, options: Record<string, unknown>) => string;

/** The Modern line, in the app's language (English is the fallback written here). */
export function translateProblem(t: T, p: StartProblem): string {
  const english = problemText(p);
  const count = "count" in p ? p.count : undefined;
  const one = count === 1;
  return t(`start.problem.${p.code}`, {
    defaultValue: english,
    ...(count === undefined ? {} : { count, [one ? "defaultValue_one" : "defaultValue_other"]: english }),
    category: "category" in p ? p.category : "",
    interpolation: { escapeValue: false },
  });
}
