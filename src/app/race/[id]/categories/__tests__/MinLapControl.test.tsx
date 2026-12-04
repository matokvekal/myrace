import React from "react";
import { describe, it, expect, beforeEach, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

vi.mock("@/services/cloud/raceEvents", () => ({ recordRaceEvent: vi.fn().mockResolvedValue({}) }));

import Categories from "../Categories";
import { MinLapControl } from "../MinLapControl";
import useCategoryStore from "@/stores/categoryStore";
import useRaceStore from "@/stores/racesStore";
import useRiderStore from "@/stores/ridersStore";
import { makeCategory, makeRider } from "@/test/factories";
import type { RaceProps } from "@/types/types";

/** Feature 4: the race-level minimum lap time as a compact row of quick choices (same setting, same range, same stored values). */
describe("MinLapControl", () => {
  it("offers Off, 1, 3, 5 and 10 min; the stored value is the one selected", () => {
    render(<MinLapControl value={180} onChange={() => {}} />);
    const radios = within(screen.getByRole("radiogroup", { name: "Minimum lap time" })).getAllByRole("radio");
    expect(radios.map((r) => r.textContent)).toEqual(["Off", "1 min", "3 min", "5 min", "10 min"]);
    expect(radios.map((r) => r.getAttribute("aria-checked"))).toEqual(["false", "false", "true", "false", "false"]);
  });

  it("an unset value is the legacy 60 s (the existing behaviour), selected as 1 min", () => {
    render(<MinLapControl value={undefined} onChange={() => {}} />);
    expect(screen.getByTestId("min-lap-60")).toHaveAttribute("aria-checked", "true");
    expect(screen.getByTestId("min-lap-seconds")).toHaveAttribute("data-value", "60");
  });

  it("each choice reports its value in seconds; Off is 0", async () => {
    const onChange = vi.fn();
    render(<MinLapControl value={60} onChange={onChange} />);
    for (const [id, sec] of [["0", 0], ["180", 180], ["300", 300], ["600", 600]] as const) {
      await userEvent.click(screen.getByTestId(`min-lap-${id}`));
      expect(onChange).toHaveBeenLastCalledWith(sec);
    }
  });

  it("keeps a stored value outside the quick choices (e.g. 90 s) selected and visible, and the rest stay reachable", () => {
    const onChange = vi.fn();
    render(<MinLapControl value={90} onChange={onChange} />);
    expect(screen.getByTestId("min-lap-90")).toHaveAttribute("aria-checked", "true");
    expect(screen.getByTestId("min-lap-90")).toHaveTextContent("1 min 30 s");
    const other = screen.getByTestId("min-lap-other") as HTMLSelectElement;
    const offered = [...other.options].map((o) => o.textContent);
    expect(offered).toEqual(expect.arrayContaining(["Other…", "30 s", "1 min 30 s", "2 min", "4 min", "6 min", "8 min"]));
    fireEvent.change(other, { target: { value: "240" } });
    expect(onChange).toHaveBeenCalledWith(240);
  });

  it("is operable from the keyboard (arrows move the choice) and exposes radio semantics", async () => {
    const onChange = vi.fn();
    render(<MinLapControl value={180} onChange={onChange} />);
    const on = screen.getByTestId("min-lap-180");
    expect(on).toHaveAttribute("tabindex", "0");
    expect(screen.getByTestId("min-lap-300")).toHaveAttribute("tabindex", "-1");
    fireEvent.keyDown(on, { key: "ArrowRight" });
    expect(onChange).toHaveBeenLastCalledWith(300);
    fireEvent.keyDown(on, { key: "ArrowLeft" });
    expect(onChange).toHaveBeenLastCalledWith(60);
  });

  it("is disabled as a whole on a final race", () => {
    render(<MinLapControl value={180} disabled onChange={() => {}} />);
    for (const r of screen.getAllByRole("radio")) expect(r).toBeDisabled();
    expect(screen.getByTestId("min-lap-other")).toBeDisabled();
  });
});

describe("in the category form (the race-level setting, not a copy)", () => {
  const RACE = "race-1";
  beforeEach(() => {
    vi.spyOn(window, "alert").mockImplementation(() => {});
    useRaceStore.setState({ races: [{ id: 1, uuid: RACE, name: "Cup", minLapSeconds: 60 } as RaceProps] });
    useCategoryStore.setState({ categories: [makeCategory({ name: "Elite", status: "upcoming", laps: 4 })] });
    useRiderStore.setState({ riders: [makeRider({ category: "Elite" })], lastFetchedRaceUuid: RACE });
  });

  it("choosing Off or 5 min writes the race's minLapSeconds (0 disables); other race fields untouched", async () => {
    const user = userEvent.setup();
    render(<Categories raceUuid={RACE} />);
    await user.click(screen.getByRole("button", { name: "Edit Elite" }));
    expect(screen.getByTestId("min-lap-60")).toHaveAttribute("aria-checked", "true");
    await user.click(screen.getByTestId("min-lap-0"));
    await waitFor(() => expect(useRaceStore.getState().races[0].minLapSeconds).toBe(0));
    await user.click(screen.getByTestId("min-lap-300"));
    await waitFor(() => expect(useRaceStore.getState().races[0].minLapSeconds).toBe(300));
    expect(useRaceStore.getState().races[0]).toMatchObject({ name: "Cup", uuid: RACE });
  });

  it("tapping the row's label text never changes the setting (the row is not a <label> forwarding to Off)", async () => {
    const user = userEvent.setup();
    render(<Categories raceUuid={RACE} />);
    await user.click(screen.getByRole("button", { name: "Edit Elite" }));
    await user.click(screen.getByText("Min lap time"));
    await user.click(screen.getAllByText("all categories").at(-1)!);
    expect(useRaceStore.getState().races[0].minLapSeconds).toBe(60);
    expect(screen.getByTestId("min-lap-60")).toHaveAttribute("aria-checked", "true");
  });
});
