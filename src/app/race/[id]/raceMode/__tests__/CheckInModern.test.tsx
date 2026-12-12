// Modern Check-In: Bib Plates and Bib Grid are two views of the one screen. The same actions, rules and data in both.
import React from "react";
import { describe, it, expect, beforeEach, vi } from "vitest";
import { render, screen, within, waitFor, act } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

const recordRaceEvent = vi.fn().mockResolvedValue({});
vi.mock("@/services/cloud/raceEvents", () => ({ recordRaceEvent: (...a: unknown[]) => recordRaceEvent(...a) }));
const canForRace = vi.fn().mockReturnValue(true);
vi.mock("@/services/cloud/permissions", () => ({ canForRace: (...a: unknown[]) => canForRace(...a) }));

import CheckIn from "../CheckIn";
import useRiderStore from "@/stores/ridersStore";
import useUIStore from "@/stores/uiStore";
import { useAppearance } from "@/stores/appearanceStore";
import { useCheckInLayout, CHECKIN_LAYOUT_KEY } from "@/stores/checkInLayoutStore";
import { initIndexedDB } from "@/stores/indexDb/indexedDbHelper";
import { makeCategory, makeRider } from "@/test/factories";
import type { CategoryProps } from "@/types/types";

const RACE = "race-1";
const elite = makeCategory({ name: "Men Elite", color: "#e11", startTime: "09:00", heat: 1 });

const stored = async (id: number) => {
  const db = await initIndexedDB();
  const rider = await db.get("riders", id);
  db.close();
  return rider;
};
const rider = (id: number) => useRiderStore.getState().riders.find((r) => r.id === id)!;
const row = (bib: number) => screen.getByTestId(`checkin-row-${bib}`);

const setup = async (cats: CategoryProps[] = [elite]) => {
  const user = userEvent.setup();
  const a = makeRider({ category: "Men Elite", bibNumber: 10, lastName: "Alpha", firstName: "A", checked: false });
  const b = makeRider({ category: "Men Elite", bibNumber: 20, lastName: "בן-דוד", firstName: "עומר", checked: false });
  await useRiderStore.getState().insertRiders([a, b]);
  render(<CheckIn raceUuid={RACE} waveNum={1} categories={cats} />);
  return { user, a, b };
};

beforeEach(() => {
  recordRaceEvent.mockClear();
  canForRace.mockReturnValue(true);
  useRiderStore.setState({ riders: [], lastFetchedRaceUuid: "" });
  useUIStore.getState().closeModal("modalStatus");
  useAppearance.setState({ appearance: "modern" });
  useCheckInLayout.setState({ layout: "plates" });
  vi.spyOn(console, "log").mockImplementation(() => {});
});

describe("Check-In layout preference", () => {
  it("defaults to Bib Plates, persists the choice and reads unknown values as Bib Plates", async () => {
    localStorage.removeItem(CHECKIN_LAYOUT_KEY);
    act(() => useCheckInLayout.getState().setLayout("grid"));
    expect(JSON.parse(localStorage.getItem(CHECKIN_LAYOUT_KEY)!).state.layout).toBe("grid");
    localStorage.setItem(CHECKIN_LAYOUT_KEY, JSON.stringify({ state: { layout: "cards" }, version: 0 }));
    await useCheckInLayout.persist.rehydrate();
    expect(useCheckInLayout.getState().layout).toBe("plates");
  });

  it("Classic ignores it and keeps its own rows", async () => {
    useAppearance.setState({ appearance: "classic" });
    useCheckInLayout.setState({ layout: "grid" });
    await setup();
    expect(screen.queryByTestId(/^checkin-layout-/)).not.toBeInTheDocument();
    expect(document.querySelectorAll(".row")).toHaveLength(2);
  });
});

describe.each(["plates", "grid"] as const)("Modern Check-In: %s", (layout) => {
  beforeEach(() => useCheckInLayout.setState({ layout }));

  const openStatus = async (user: ReturnType<typeof userEvent.setup>, bib: number) => {
    await user.click(within(row(bib)).getByRole("button", { name: new RegExp(`for #${bib}$`) }));
    return screen.getByTestId("status-modal");
  };
  /** Plates: the button on the rider. Grid: the same action in the rider's menu. */
  const edit = async (user: ReturnType<typeof userEvent.setup>, bib: number) => {
    if (layout === "plates") return user.click(screen.getByTestId(`checkin-edit-${bib}`));
    const menu = await openStatus(user, bib);
    await user.click(within(menu).getByRole("button", { name: "Edit rider" }));
  };

  it("checks in and undoes it", async () => {
    const { user, a } = await setup();
    expect(screen.getByTestId(`checkin-layout-${layout}`)).toBeInTheDocument();
    await user.click(screen.getByTestId("checkin-check-10"));
    expect(rider(a.id).checked).toBe(true);
    expect(row(10)).toHaveAttribute("data-checked", "yes");
    await user.click(screen.getByTestId("checkin-check-10"));
    expect(rider(a.id).checked).toBe(false);
  });

  it("changes a bib and refuses one already used", async () => {
    const { user, a } = await setup();
    await edit(user, 10);
    let input = screen.getByTestId("checkin-edit-bib");
    await user.clear(input);
    await user.type(input, "20{Enter}");
    expect(await screen.findByText(/Bib 20 is already used/)).toBeInTheDocument();
    input = screen.getByTestId("checkin-edit-bib");
    await user.clear(input);
    await user.type(input, "99{Enter}");
    expect(await screen.findByTestId("checkin-row-99")).toBeInTheDocument();
    expect(await screen.findByText("✓ Saved")).toBeInTheDocument();
    expect((await stored(a.id))!.bibNumber).toBe(99);
  });

  it("edits a rider's name (Hebrew too)", async () => {
    const { user, b } = await setup();
    await edit(user, 20);
    const first = screen.getByTestId("checkin-name-first");
    await user.clear(first);
    await user.type(first, "יואב");
    await user.click(screen.getByTestId("checkin-edit-save"));
    await waitFor(() => expect(screen.queryByTestId("checkin-edit-modal")).not.toBeInTheDocument());
    expect((await stored(b.id))!.firstName).toBe("יואב");
    expect(row(20)).toHaveTextContent("יואב");
  });

  it("changes a four-digit bib and a long name in one save", async () => {
    const { user, b } = await setup();
    await edit(user, 20);
    await user.clear(screen.getByTestId("checkin-edit-bib"));
    await user.type(screen.getByTestId("checkin-edit-bib"), "4321");
    await user.clear(screen.getByTestId("checkin-name-last"));
    await user.type(screen.getByTestId("checkin-name-last"), "Featherstonehaugh-Montgomery");
    await user.click(screen.getByTestId("checkin-edit-save"));
    expect(await screen.findByTestId("checkin-row-4321")).toHaveTextContent("Featherstonehaugh-Montgomery");
    expect(await stored(b.id)).toMatchObject({ bibNumber: 4321, lastName: "Featherstonehaugh-Montgomery", checked: true });
  });

  it("marks DNS (no check control) and goes back to Standing", async () => {
    const { user, a } = await setup();
    await user.click(screen.getByTestId("checkin-check-10"));
    await user.click(within(await openStatus(user, 10)).getByRole("button", { name: /DNS/ }));
    expect(rider(a.id)).toMatchObject({ status: "DNS", checked: false });
    expect(screen.queryByTestId("checkin-check-10")).not.toBeInTheDocument();
    await user.click(within(await openStatus(user, 10)).getByRole("button", { name: /Standing/ }));
    expect(rider(a.id).status).toBe("standing");
  });

  it("keeps Check All, search and adding a rider", async () => {
    const { user, a, b } = await setup();
    await user.click(screen.getByTestId("checkin-tools"));
    await user.type(screen.getByPlaceholderText("Search name or bib"), "alpha{Enter}");
    expect(screen.queryByTestId("checkin-row-20")).not.toBeInTheDocument();
    await user.click(screen.getByTestId("checkin-check-all"));
    await waitFor(() => expect(rider(a.id).checked).toBe(true));
    expect(rider(b.id).checked).toBe(false);
    await user.click(screen.getByTestId("checkin-add-Men Elite"));
    expect(screen.getByTestId("checkin-add-modal")).toBeInTheDocument();
  });

  it("locks the check and hides the edits once the wave runs; status stays available", async () => {
    const { user } = await setup([{ ...elite, status: "running" }]);
    expect(screen.queryByTestId("checkin-check-10")).not.toBeInTheDocument();
    expect(screen.queryByTestId("checkin-edit-10")).not.toBeInTheDocument();
    const menu = await openStatus(user, 10);
    expect(within(menu).queryByRole("button", { name: /Edit rider/ })).not.toBeInTheDocument();
  });

  it("does not check in without permission", async () => {
    const { user, a } = await setup();
    canForRace.mockReturnValue(false);
    await user.click(screen.getByTestId("checkin-check-10"));
    expect(rider(a.id).checked).toBe(false);
  });
});
