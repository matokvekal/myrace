import React from "react";
import { describe, it, expect, beforeEach, vi } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

vi.mock("@/services/cloud/raceEvents", () => ({ recordRaceEvent: vi.fn().mockResolvedValue({}) }));

import Categories from "../Categories";
import { UciRulesField } from "../UciRulesField";
import useCategoryStore from "@/stores/categoryStore";
import useRiderStore from "@/stores/ridersStore";
import { initIndexedDB } from "@/stores/indexDb/indexedDbHelper";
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
const stored = async (id: number) => {
  const db = await initIndexedDB();
  const c = ((await db.getAll("categories")) as CategoryProps[]).find((x) => x.id === id);
  db.close();
  return c;
};

beforeEach(() => {
  vi.spyOn(window, "alert").mockImplementation(() => {});
});

describe("UCI Rules group in the category edit form", () => {
  it("lives under More, both switches OFF by default, and not in the main list", async () => {
    const user = userEvent.setup();
    const cat = makeCategory({ name: "Elite", status: "upcoming", laps: 4 });
    await open(user, cat);
    const group = form().getByRole("group", { name: "UCI Rules" });
    expect(within(group).getByLabelText("Enable 80% Rule")).not.toBeChecked();
    expect(within(group).getByLabelText("Enable Lapped Rule")).not.toBeChecked();
    // Nothing in the category list rows (outside the form).
    expect(screen.getAllByText(/Enable 80% Rule/)).toHaveLength(1);
  });

  it("saves each switch independently and keeps them on reopen", async () => {
    const user = userEvent.setup();
    const cat = makeCategory({ name: "Elite", status: "upcoming", laps: 4 });
    await open(user, cat);
    await user.click(form().getByLabelText("Enable 80% Rule"));
    await user.click(screen.getByRole("button", { name: /Save/ }));
    await waitFor(async () => expect(await stored(cat.id)).toMatchObject({ rule80: true }));
    expect((await stored(cat.id))?.ruleLapped).toBeFalsy();

    await user.click(screen.getByRole("button", { name: "Edit Elite" }));
    await user.click(form().getByRole("button", { name: /^More [▾▴]/ }));
    expect(form().getByLabelText("Enable 80% Rule")).toBeChecked();
    expect(form().getByLabelText("Enable Lapped Rule")).not.toBeChecked();
    await user.click(form().getByLabelText("Enable Lapped Rule"));
    await user.click(screen.getByRole("button", { name: /Save/ }));
    await waitFor(async () => expect(await stored(cat.id)).toMatchObject({ rule80: true, ruleLapped: true }));
  });

  it("cancelling leaves the switches as they were", async () => {
    const user = userEvent.setup();
    const cat = makeCategory({ name: "Elite", status: "upcoming", laps: 4, rule80: true });
    await open(user, cat);
    await user.click(form().getByLabelText("Enable 80% Rule"));
    await user.click(screen.getByRole("button", { name: /Cancel/ }));
    expect((await stored(cat.id))?.rule80).toBe(true);
  });

  it("an existing category without the fields behaves as OFF", async () => {
    const user = userEvent.setup();
    const cat = makeCategory({ name: "Masters", status: "upcoming", laps: 3 });
    expect("rule80" in cat).toBe(false);
    await open(user, cat);
    expect(form().getByLabelText("Enable 80% Rule")).not.toBeChecked();
  });
});

describe("UciRulesField (stand-alone)", () => {
  it("reports one switch at a time and renders the optional help slot beside each checkbox", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<UciRulesField rule80={false} ruleLapped onChange={onChange} renderHelp={(r) => <button type="button" data-testid={`help-${r}`}>?</button>} />);
    await user.click(screen.getByLabelText("Enable 80% Rule"));
    expect(onChange).toHaveBeenLastCalledWith({ rule80: true });
    await user.click(screen.getByLabelText("Enable Lapped Rule"));
    expect(onChange).toHaveBeenLastCalledWith({ ruleLapped: false });
    // The help button is a sibling of the label, so pressing it cannot toggle a checkbox.
    onChange.mockClear();
    await user.click(screen.getByTestId("help-pct80"));
    expect(onChange).not.toHaveBeenCalled();
    expect(screen.getByLabelText("Enable 80% Rule")).not.toBeChecked();
  });
});
