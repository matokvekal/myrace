import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import RaceDayCard, { type Race } from "../RaceDayCard";
import { RaceDayActive, currentRaces } from "../RaceDayList";

const day = (offset: number) => {
  const d = new Date(Date.now() + offset * 864e5);
  return `${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")}/${d.getFullYear()}`;
};
const race = (uuid: string, extra: Partial<Race> = {}) =>
  ({ id: 1, uuid, name: `Race ${uuid}`, date: day(5), time: "08:00", status: "upcoming", image: "", ...extra }) as Race;
const show = (ui: React.ReactElement) => render(<MemoryRouter>{ui}</MemoryRouter>);
afterEach(cleanup);

describe("race day cards", () => {
  it("the running race is the current one; with none running, today's race that hasn't started", () => {
    const today = race("today", { date: day(0), time: "23:59" });
    const running = race("run", { date: day(0), status: "running" });
    expect(currentRaces([today, running, race("later")])).toEqual([running]);
    expect(currentRaces([today, race("later")])).toEqual([today]);
    expect(currentRaces([race("later"), race("old", { date: day(-30) })])).toEqual([]);
  });

  it("a past race that was never finished is not listed as coming up", () => {
    show(<RaceDayActive races={[race("now", { date: day(0), status: "running" }), race("next"), race("old", { date: day(-30) })]} riderCounts={{}} onToggleFavorite={vi.fn()} />);
    const headings = screen.getAllByRole("heading", { level: 3 }).map((h) => h.textContent);
    expect(headings).toEqual(["Race now", "Coming up", "Race next", "Not finished", "Race old"]);
  });

  it("favourite toggles without opening the race", () => {
    const toggle = vi.fn();
    show(<RaceDayCard race={race("a")} riders={3} onToggleFavorite={toggle} />);
    fireEvent.click(screen.getByRole("button", { name: "favorite" }));
    expect(toggle).toHaveBeenCalledWith("a");
  });

  it("a tap on the name opens the race", () => {
    render(
      <MemoryRouter>
        <Routes>
          <Route path="/" element={<RaceDayCard race={race("n")} riders={0} onToggleFavorite={vi.fn()} />} />
          <Route path="/race/n" element={<p>opened</p>} />
        </Routes>
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByText("Race n"));
    expect(screen.getByText("opened")).toBeTruthy();
  });

  it("removal is offered only for a downloaded race where removal is allowed, and takes two taps", () => {
    const remove = vi.fn();
    const downloaded = race("v", { viewOnly: true });
    const { unmount } = show(<RaceDayCard race={downloaded} riders={0} onToggleFavorite={vi.fn()} />);
    expect(screen.queryByRole("button", { name: /remove/i })).toBeNull();
    unmount();
    show(<RaceDayCard race={downloaded} riders={0} onToggleFavorite={vi.fn()} onDelete={remove} />);
    fireEvent.click(screen.getByRole("button", { name: "remove downloaded race" }));
    expect(remove).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "tap again to remove" }));
    expect(remove).toHaveBeenCalledWith("v");
  });

  it("uses the small gallery copy, then the original, then the drawn artwork", () => {
    const { container } = show(<RaceDayCard race={race("g", { image: "images/2.jpg", raceType: "Gravel" })} riders={0} onToggleFavorite={vi.fn()} />);
    const img = () => container.querySelector("img");
    expect(img()!.getAttribute("src")).toContain("images/thumb/2.webp");
    fireEvent.error(img()!);
    expect(img()!.getAttribute("src")).toContain("images/2.jpg");
    fireEvent.error(img()!);
    expect(img()).toBeNull();
    expect(container.querySelector('[data-art="Gravel"]')).not.toBeNull();
  });

  it("the date badge shows day and month, and the year only when it is another year", () => {
    const { container } = show(<RaceDayCard race={race("d", { date: "09/01/2031" })} riders={0} onToggleFavorite={vi.fn()} />);
    const card = container.querySelector<HTMLElement>('[data-race="d"]')!;
    expect(within(card).getByText("Jan")).toBeTruthy();
    expect(within(card).getByText("09")).toBeTruthy();
    expect(within(card).getByText("2031")).toBeTruthy();
    expect(within(card).getByText("09/01/2031")).toBeTruthy(); // for screen readers
  });
});
