import React, { useState } from "react";
import { describe, it, expect } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import RaceFilterModal from "../RaceFilterModal";
import { NO_FILTER, organizeRaces, type DashFilter } from "@/utils/raceDashboard";

const races = [
  { id: 1, uuid: "a", name: "Spring Cup", date: "10/03/2026", status: "finished" },
  { id: 2, uuid: "b", name: "Autumn Cup", date: "10/10/2025", status: "finished" },
  { id: 3, uuid: "c", name: "Summer Open", date: "01/07/2027", status: "upcoming" },
  { id: 4, uuid: "d", name: "Night Race", date: "29/11/2026", status: "running" },
];

function Harness({ onClose = () => {} }: { onClose?: () => void }) {
  const [f, setF] = useState<DashFilter>(NO_FILTER);
  const d = organizeRaces(races, f);
  return (
    <>
      <RaceFilterModal filter={f} years={[2027, 2026, 2025]} onChange={setF} onClose={onClose} />
      <output data-testid="out">{[...d.active, ...d.finished].map((r) => r.name).join("|")}</output>
    </>
  );
}

describe("race filter modal", () => {
  it("status is multi-select; year, month and name narrow further; Clear resets everything", () => {
    render(<Harness />);
    const out = () => screen.getByTestId("out").textContent;
    expect(out()).toBe("Night Race|Summer Open|Spring Cup|Autumn Cup");
    fireEvent.click(screen.getByTestId("race-filter-live"));
    fireEvent.click(screen.getByTestId("race-filter-upcoming"));
    expect(out()).toBe("Night Race|Summer Open");
    expect(screen.getByTestId("race-filter-live")).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(screen.getByTestId("race-filter-live")); // toggles off again
    expect(out()).toBe("Summer Open");
    fireEvent.click(screen.getByTestId("race-filter-clear"));
    fireEvent.change(screen.getByTestId("race-filter-year"), { target: { value: "2026" } });
    expect(out()).toBe("Night Race|Spring Cup");
    fireEvent.change(screen.getByTestId("race-filter-month"), { target: { value: "3" } });
    expect(out()).toBe("Spring Cup");
    fireEvent.change(screen.getByTestId("race-filter-name"), { target: { value: "zzz" } });
    expect(out()).toBe("");
    fireEvent.click(screen.getByTestId("race-filter-clear"));
    expect(out()).toBe("Night Race|Summer Open|Spring Cup|Autumn Cup");
  });

  it("closes from the X and from the backdrop, not from a click inside", () => {
    let closed = 0;
    render(<Harness onClose={() => closed++} />);
    fireEvent.click(screen.getByTestId("race-filter"));
    expect(closed).toBe(0);
    fireEvent.click(screen.getByTestId("race-filter-close"));
    fireEvent.click(screen.getByTestId("race-filter-backdrop"));
    expect(closed).toBe(2);
  });
});
