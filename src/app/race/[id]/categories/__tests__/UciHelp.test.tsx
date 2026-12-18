import React from "react";
import { describe, it, expect, beforeEach, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

vi.mock("@/services/cloud/raceEvents", () => ({ recordRaceEvent: vi.fn().mockResolvedValue({}) }));

import Categories from "../Categories";
import { UciRuleHelpModal } from "../UciRuleHelpModal";
import InfoModal from "@/components/ui/InfoModal";
import useCategoryStore from "@/stores/categoryStore";
import useRiderStore from "@/stores/ridersStore";
import { CLASSIFICATION_POLICY_TEXT, POLICY_DISCLAIMER, UCI_REGULATION, UCI_RULE_HELP } from "../../../../config/uciRulesHelp";
import { CLASSIFICATION_POLICY_V1, policyFor } from "../../../../../shared/race/classification";
import { makeCategory, makeRider } from "@/test/factories";
import type { CategoryProps } from "@/types/types";

const RACE = "race-1";
const form = () => within(screen.getByTestId("category-edit-form"));
const open = async (user: ReturnType<typeof userEvent.setup>, cat: CategoryProps) => {
  useCategoryStore.setState({ categories: [cat] });
  useRiderStore.setState({ riders: [makeRider({ category: cat.name })], lastFetchedRaceUuid: RACE });
  render(<Categories raceUuid={RACE} />);
  await user.click(screen.getByRole("button", { name: `Edit ${cat.name}` }));
  await user.click(form().getByRole("button", { name: /^More [▾▴]/ }));
};

beforeEach(() => {
  vi.spyOn(window, "alert").mockImplementation(() => {});
});

describe("the ? next to each UCI rule", () => {
  it.each([["80", "pct80", "UCI 80% rule"], ["lapped", "lapped", "UCI lapped-rider rule"]] as const)("%s: opens the dialog without toggling the checkbox, and works while the rule is OFF", async (id, rule, title) => {
    const user = userEvent.setup();
    await open(user, makeCategory({ name: "Elite", status: "upcoming", laps: 4 }));
    const checkbox = form().getByLabelText(rule === "pct80" ? "Enable 80% Rule" : "Enable Lapped Rule");
    expect(checkbox).not.toBeChecked();
    await user.click(form().getByTestId(`uci-help-${id}`));
    expect(checkbox).not.toBeChecked(); // the help button never toggles the rule
    const dialog = screen.getByRole("dialog", { name: title });
    expect(dialog).toBeInTheDocument();
    await user.click(screen.getByTestId("uci-help-close"));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("is also available while the rule is ON, and leaves the form (and its unsaved choices) as it was", async () => {
    const user = userEvent.setup();
    await open(user, makeCategory({ name: "Elite", status: "upcoming", laps: 4, rule80: true }));
    await user.click(form().getByLabelText("Enable Lapped Rule"));
    await user.click(form().getByTestId("uci-help-80"));
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(form().getByLabelText("Enable 80% Rule")).toBeChecked();
    expect(form().getByLabelText("Enable Lapped Rule")).toBeChecked();
  });

  it("sits only in the edit form: nothing in the main category list", async () => {
    const user = userEvent.setup();
    await open(user, makeCategory({ name: "Elite", status: "upcoming", laps: 4 }));
    expect(screen.getAllByTestId("uci-help-80")).toHaveLength(1);
    expect(screen.getAllByTestId("uci-help-lapped")).toHaveLength(1);
  });
});

describe("what the dialog says", () => {
  it("80%: the official regulation and Commissaire's behaviour are two separate, labelled blocks", () => {
    render(<UciRuleHelpModal rule="pct80" onClose={() => {}} />);
    const official = screen.getByTestId("uci-help-official");
    const policy = screen.getByTestId("uci-help-policy");
    expect(official).not.toContainElement(policy);
    expect(within(official).getByText("Official UCI regulation")).toBeInTheDocument();
    expect(within(policy).getByText("Commissaire behaviour (not an official UCI interpretation)")).toBeInTheDocument();
    expect(within(official).queryByText(/not an official UCI interpretation/)).toBeNull(); // the disclaimer belongs to the policy block only
    expect(within(policy).getByText(POLICY_DISCLAIMER)).toBeInTheDocument();

    // official: articles, the rule, the final-lap exception, the order of pulled riders
    expect(official).toHaveTextContent("4.2.064");
    expect(official).toHaveTextContent("4.2.065");
    expect(official).toHaveTextContent(/80% slower than that of the race leader's first lap/);
    expect(official).toHaveTextContent(/except when the rider is on the final lap/);
    expect(official).toHaveTextContent(/in the order in which they are pulled out/);
    // Commissaire: detection, confirmation, classification, final lap
    for (const heading of ["How Commissaire detects it", "Final-lap exception", "How the commissaire confirms a removal", "How removed riders are classified"]) {
      expect(within(policy).getByText(heading)).toBeInTheDocument();
    }
    expect(policy).toHaveTextContent(/80% of the category leader's first-lap time/);
    expect(policy).toHaveTextContent(/Double-tap the rider's card/);
    expect(policy).toHaveTextContent(/Nothing is ever removed automatically/);
    // the regulation's own text is not mixed into the policy block and vice versa
    expect(official).not.toHaveTextContent(/Double-tap/);
    expect(policy).not.toHaveTextContent(/80% slower than that of the race leader/);
  });

  it("lapped: articles 4.2.063 / 4.2.065, no official final-lap exception, a detection that never relies on one lap of difference", () => {
    render(<UciRuleHelpModal rule="lapped" onClose={() => {}} />);
    const official = screen.getByTestId("uci-help-official");
    const policy = screen.getByTestId("uci-help-policy");
    expect(official).toHaveTextContent("4.2.063");
    expect(official).toHaveTextContent(/complete the lap during which they were lapped/);
    expect(official).toHaveTextContent(/no final-lap exception for lapped riders/);
    expect(policy).toHaveTextContent(/A difference of one lap counter alone is never enough/);
    expect(policy).toHaveTextContent(/never a decision/);
  });

  it("names the regulation, its edition and effective date, and links to the official PDF safely", () => {
    render(<UciRuleHelpModal rule="pct80" onClose={() => {}} />);
    expect(screen.getByTestId("uci-help-version")).toHaveTextContent(UCI_REGULATION.name);
    expect(screen.getByTestId("uci-help-version")).toHaveTextContent("1 January 2026");
    const link = screen.getByTestId("uci-help-link") as HTMLAnchorElement;
    expect(link.href).toBe(UCI_REGULATION.url);
    expect(link.href).toMatch(/^https:\/\/assets\.ctfassets\.net\/.*4-MTB-20260101-E\.pdf#page=24$/);
    expect(link.target).toBe("_blank");
    expect(link.rel).toContain("noopener");
  });

  it("the texts live in the central config: every rule has both blocks, and the dialog renders exactly what is there", () => {
    for (const help of Object.values(UCI_RULE_HELP)) {
      expect(help.official.sections.length).toBeGreaterThan(0);
      expect(help.policy.sections).toContain(CLASSIFICATION_POLICY_TEXT);
      const { unmount } = render(<UciRuleHelpModal rule={help.id} onClose={() => {}} />);
      for (const s of [...help.official.sections, ...help.policy.sections]) expect(screen.getAllByText(s.heading).length).toBeGreaterThan(0);
      unmount();
    }
  });

  it("what the policy text promises is what the ranking code does (laps, later removal, later event)", () => {
    // The wording ("most laps first", "removed later ranks higher", "later recorded event ranks higher") is checked
    // against the real policy, so the help can never drift from the behaviour unnoticed.
    expect(CLASSIFICATION_POLICY_TEXT.bullets?.join(" ")).toMatch(/most laps first/);
    expect(CLASSIFICATION_POLICY_TEXT.bullets?.join(" ")).toMatch(/removed later ranks higher/);
    expect(CLASSIFICATION_POLICY_TEXT.bullets?.join(" ")).toMatch(/later recorded event ranks higher/);
    const v1 = policyFor(CLASSIFICATION_POLICY_V1);
    const r = (uuid: string, laps: number, at: number, seq: number) => ({ uuid, lapsCounter: laps, removedRule: "pct80" as const, removedAt: at, removedSeq: seq });
    expect(v1.compareRemoved(r("a", 4, 1, 1), r("b", 3, 9, 9))).toBeLessThan(0);
    expect(v1.compareRemoved(r("a", 3, 9, 1), r("b", 3, 1, 9))).toBeLessThan(0);
    expect(v1.compareRemoved(r("a", 3, 5, 9), r("b", 3, 5, 1))).toBeLessThan(0);
  });
});

describe("InfoModal", () => {
  it("is a labelled dialog; closes with Close, Escape and a tap outside, not with a tap inside", () => {
    const onClose = vi.fn();
    render(<InfoModal title="About" onClose={onClose} testId="info"><p>text</p></InfoModal>);
    const dialog = screen.getByRole("dialog", { name: "About" });
    expect(dialog).toHaveAttribute("aria-modal", "true");
    fireEvent.click(screen.getByText("text"));
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId("info-close"));
    fireEvent.keyDown(window, { key: "Escape" });
    fireEvent.click(screen.getByTestId("info-overlay"));
    expect(onClose).toHaveBeenCalledTimes(3);
  });
});
