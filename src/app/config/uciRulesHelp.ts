/**
 * Help texts of the UCI 80% and LAPPED rules (the "?" next to each rule in the category settings).
 *
 * ONE place to edit. Two blocks per rule, always shown apart so nobody mistakes our own classification
 * policy for the regulation:
 *   - `official`  what the UCI regulation says (UCI MTB Regulations, Part 4, 4.2.063 to 4.2.065);
 *   - `policy`    what Commissaire does with it (detection, confirmation, ranking, final lap).
 * When the regulation or the classification policy changes, change the text here, bump
 * `UCI_REGULATION.edition` / `effective` and, for a new ranking order, the policy version in
 * src/shared/race/classification (never edit an old policy: approved results keep theirs).
 */
export type UciRuleHelpId = "pct80" | "lapped";

export interface HelpSection {
  heading: string;
  paragraphs?: string[];
  bullets?: string[];
}

export interface UciRuleHelp {
  id: UciRuleHelpId;
  /** Heading of the dialog. */
  title: string;
  /** What the UCI regulation says. */
  official: { articles: string; sections: HelpSection[] };
  /** What Commissaire does (NOT an official UCI interpretation). */
  policy: { sections: HelpSection[] };
}

/** The regulation the official texts were taken from. */
export const UCI_REGULATION = {
  name: "UCI Cycling Regulations, Part 4: Mountain Bike",
  edition: "E0126 (text modified 1 January 2026)",
  effective: "1 January 2026",
  articles: "4.2.063, 4.2.064, 4.2.065",
  url: "https://assets.ctfassets.net/761l7gh5x5an/6qYIYIddcAPjN248n7tVDI/952938d168fc58dff91242d076230446/4-MTB-20260101-E.pdf#page=24",
  linkLabel: "Open the official UCI regulations (PDF, page 24)",
} as const;

/** Shown above the Commissaire block of every rule. */
export const POLICY_DISCLAIMER =
  "This part describes how Commissaire behaves. It is Commissaire's own classification policy, not an official UCI interpretation. The commissaires' panel always decides.";

/** The classification policy in force (same for both rules). Keep in step with src/shared/race/classification/policy.ts. */
export const CLASSIFICATION_POLICY_TEXT: HelpSection = {
  heading: "How removed riders are classified",
  bullets: [
    "Riders who finish normally keep their usual order and come first.",
    "Riders removed under the rule stay classified, after all normal finishers.",
    "Removed riders are ranked by completed laps, most laps first.",
    "With the same laps, the rider removed later ranks higher; if that is also equal, the later recorded event ranks higher.",
    "A removed rider is not a DNF and keeps the laps completed. Crossings after the removal do not count.",
    "DNF, DNS and DSQ are unchanged and stay unclassified. UCI points are not allocated by Commissaire.",
  ],
};

const CONFIRM_TEXT: HelpSection = {
  heading: "How the commissaire confirms a removal",
  bullets: [
    "Nothing is ever removed automatically.",
    "Double-tap the rider's card and press the rule's button (it appears only while the rule is enabled for the category).",
    "The rider then leaves the live board. Use Reinstate in the same menu if the decision was wrong.",
    "Every removal and reinstatement is recorded in the race log.",
  ],
};

export const UCI_RULE_HELP: Readonly<Record<UciRuleHelpId, UciRuleHelp>> = {
  pct80: {
    id: "pct80",
    title: "UCI 80% rule",
    official: {
      articles: "Articles 4.2.064 and 4.2.065",
      sections: [
        {
          heading: "The rule",
          paragraphs: [
            "Any rider whose time is 80% slower than that of the race leader's first lap is pulled out of the race. The rider must leave at the end of the lap, in the zone provided (the \"80% zone\"), except when the rider is on the final lap.",
            "The president of the commissaires' panel decides, after discussion with the organiser, whether the rule applies at Olympic cross-country (XCO) and short track (XCC) events. It must be applied at continental championships, UCI World Cups, UCI World Championships and the Olympic Games.",
          ],
        },
        {
          heading: "Results",
          paragraphs: ["Riders pulled out are listed in the results in the order in which they are pulled out of the race, showing the number of laps down."],
        },
        { heading: "Final-lap exception", paragraphs: ["A rider on the final lap is not pulled out."] },
      ],
    },
    policy: {
      sections: [
        {
          heading: "How Commissaire detects it",
          bullets: [
            "The threshold is 80% of the category leader's first-lap time (a 10 minute first lap gives 8 minutes).",
            "The leader is the first rider of the same category to complete each lap; each category is judged on its own.",
            "A rider is flagged when they cross the line at least that far behind the leader's crossing of the same lap, or while they are still riding a lap the leader completed that long ago.",
            "A small 80% badge and a short highlight appear on the rider's card. It is an alert only.",
          ],
        },
        {
          heading: "Final-lap exception",
          bullets: ["A rider whose next crossing is the finish (on the final lap, or the finish phase of the group) is never flagged."],
        },
        CONFIRM_TEXT,
        CLASSIFICATION_POLICY_TEXT,
      ],
    },
  },
  lapped: {
    id: "lapped",
    title: "UCI lapped-rider rule",
    official: {
      articles: "Articles 4.2.063 and 4.2.065",
      sections: [
        {
          heading: "The rule",
          paragraphs: [
            "Lapped riders must complete the lap during which they were lapped and leave the event via an exit located before the finishing straight, or in the \"80%\" zone where that rule applies.",
          ],
        },
        {
          heading: "Results",
          paragraphs: ["They are listed in the results in the order in which they are pulled out of the race, showing the number of laps down."],
        },
        { heading: "Final-lap exception", paragraphs: ["The regulation text gives no final-lap exception for lapped riders: they complete the lap on which they were lapped."] },
      ],
    },
    policy: {
      sections: [
        {
          heading: "How Commissaire detects it",
          bullets: [
            "From the recorded crossings only: the leader's crossing of lap j+1 comes before the rider's crossing of lap j.",
            "While the rider is still on the lap, the same conclusion is drawn once the leader has completed two more laps than the rider.",
            "A difference of one lap counter alone is never enough, because it does not prove an overtake.",
            "A small LAPPED badge and a short highlight appear on the card. It is an alert to confirm, never a decision. A missed tap can look like a lapping, so check before removing.",
          ],
        },
        {
          heading: "Final-lap exception",
          bullets: ["Commissaire raises no exception for lapped riders, following the regulation text. The commissaire decides in each case."],
        },
        CONFIRM_TEXT,
        CLASSIFICATION_POLICY_TEXT,
      ],
    },
  },
};
