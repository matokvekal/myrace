import React from "react";
import { describe, it, expect, beforeEach, vi } from "vitest";
import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import LiveBoard from "../LiveBoard";
import useRiderStore from "@/stores/ridersStore";
import { initIndexedDB } from "@/stores/indexDb/indexedDbHelper";
import { makeCategory, makeRider } from "@/test/factories";

const RACE = "race-1";
const w1a = makeCategory({ name: "Elite", heat: 1, startTime: "09:00", status: "running", laps: 3 });
const w1b = makeCategory({ name: "Masters", heat: 1, startTime: "09:00", status: "upcoming", laps: 3 });
const w2 = makeCategory({ name: "Juniors", heat: 2, startTime: "11:00", status: "upcoming", laps: 3 });
const cats = [w1a, w1b, w2];

const riders = [
  makeRider({ category: "Elite", bibNumber: 1, firstName: "Ann", lastName: "A", raceStatus: "running", lapsCounter: 2, timeStartRace: new Date().toISOString() }),
  makeRider({ category: "Elite", bibNumber: 2, firstName: "Bob", lastName: "B", raceStatus: "running", lapsCounter: 1, timeStartRace: new Date().toISOString() }),
  makeRider({ category: "Elite", bibNumber: 3, firstName: "Cid", lastName: "C", raceStatus: "finished", status: "DNF", lapsCounter: 1 }),
  makeRider({ category: "Masters", bibNumber: 4 }),
  makeRider({ category: "Juniors", bibNumber: 5 }),
];

const renderBoard = (waveNum = 1) => render(<LiveBoard raceUuid={RACE} waveNum={waveNum} categories={cats} />);

beforeEach(() => {
  useRiderStore.setState({ riders, lastFetchedRaceUuid: RACE });
  // jsdom has no scrollIntoView
  Element.prototype.scrollIntoView = vi.fn();
});

describe("Board: always the complete board", () => {
  it("shows every wave and every category regardless of the selected wave", () => {
    renderBoard(1);
    expect(screen.getByTestId("board-wave-1")).toBeInTheDocument();
    expect(screen.getByTestId("board-wave-2")).toBeInTheDocument();
    for (const n of ["Elite", "Masters", "Juniors"]) expect(screen.getAllByText(n).length).toBeGreaterThan(0);
  });

  it("selecting a wave scrolls to it and hides nothing", () => {
    const { rerender } = renderBoard(1);
    const scroll = Element.prototype.scrollIntoView as ReturnType<typeof vi.fn>;
    scroll.mockClear();
    rerender(<LiveBoard raceUuid={RACE} waveNum={2} categories={cats} />);
    expect(scroll).toHaveBeenCalledTimes(1);
    expect(scroll.mock.instances[0]).toBe(document.getElementById("board-wave-2"));
    expect(screen.getByTestId("board-wave-1")).toBeInTheDocument();
    expect(screen.getByTestId("board-wave-2")).toBeInTheDocument();
  });
});

describe("Board: refresh", () => {
  it("re-reads this device's copy of a local race, with no network request", async () => {
    const user = userEvent.setup();
    renderBoard();
    expect(screen.queryByText("Late Zed")).not.toBeInTheDocument();
    const db = await initIndexedDB();
    for (const r of [...riders, makeRider({ category: "Elite", bibNumber: 9, firstName: "Zed", lastName: "Late", raceStatus: "running", lapsCounter: 2, timeStartRace: new Date().toISOString() })]) {
      await db.put("riders", { ...r, raceUuid: RACE });
    }
    db.close();
    await user.click(screen.getByTestId("board-refresh"));
    await user.click(screen.getByTestId(`board-expand-${w1a.id}`));
    expect(await screen.findByText("Late Zed")).toBeInTheDocument();
  });
});

describe("Board: expandable category results", () => {
  it("'All results' expands the full list with positions, DNF without one; 'Top 5' collapses", async () => {
    const user = userEvent.setup();
    renderBoard();
    const btn = screen.getByTestId(`board-expand-${w1a.id}`);
    expect(btn).toHaveTextContent("All results (3)");
    expect(screen.queryByTestId(`board-results-${w1a.id}`)).not.toBeInTheDocument();

    await user.click(btn);
    const list = screen.getByTestId(`board-results-${w1a.id}`);
    const rows = within(list).getAllByTestId("board-result-row");
    expect(rows).toHaveLength(3);
    expect(rows[0]).toHaveTextContent("P1");
    expect(within(rows[0]).getByText("1")).toBeInTheDocument();
    expect(rows[1]).toHaveTextContent("P2");
    // DNF is listed, labelled, and has NO finishing position
    expect(within(rows[2]).getByText("3")).toBeInTheDocument();
    expect(rows[2]).toHaveTextContent("DNF");
    expect(rows[2]).not.toHaveTextContent(/P\d/);

    expect(btn).toHaveTextContent("Top 5");
    await user.click(btn);
    expect(screen.queryByTestId(`board-results-${w1a.id}`)).not.toBeInTheDocument();
  });
});

describe("Board: global TOP 3 / Show all", () => {
  const many = Array.from({ length: 6 }, (_, i) =>
    makeRider({ category: "Elite", bibNumber: 40 + i, raceStatus: "running", lapsCounter: 1, timeStartRace: new Date().toISOString() }));
  const expand = (c: typeof w1a) => screen.getByTestId(`board-expand-${c.id}`);
  const shown = (c: typeof w1a) => expand(c).closest('[data-part="cat"]')!.querySelectorAll('[data-part="row"]').length;
  const states = () => cats.filter((c) => screen.queryByTestId(`board-expand-${c.id}`)).map((c) => expand(c).getAttribute("aria-expanded"));

  it("a category's own Show all is cleared by either global choice", async () => {
    const user = userEvent.setup();
    useRiderStore.setState({ riders: [...many, ...riders.slice(3)], lastFetchedRaceUuid: RACE });
    renderBoard();

    await user.click(expand(w1a)); // only this category
    expect(states()).toEqual(["true", "false", "false"]);

    await user.click(screen.getByTestId("board-top3"));
    expect(states()).toEqual(["false", "false", "false"]);
    expect(shown(w1a)).toBe(3);

    await user.click(screen.getByTestId("board-show-all"));
    expect(states()).toEqual(["true", "true", "true"]);
    expect(shown(w1a)).toBe(6);

    await user.click(expand(w1a)); // one category back to the short list
    expect(states()).toEqual(["false", "true", "true"]);
    await user.click(screen.getByTestId("board-show-all")); // overrides cleared, still "Show all"
    expect(states()).toEqual(["true", "true", "true"]);

    // New results arriving keep the choice
    act(() => useRiderStore.setState({ riders: [...many.map((r) => ({ ...r, lapsCounter: 2 })), ...riders.slice(3)] }));
    expect(states()).toEqual(["true", "true", "true"]);
    await user.click(screen.getByTestId("board-top3"));
    expect(shown(w1a)).toBe(3);
  });
});
