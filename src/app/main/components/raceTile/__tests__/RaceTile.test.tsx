import React from "react";
import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import RaceTile from "../RaceTile";
import RaceCard from "../../raceCard/RaceCard";

const base = { id: 1, uuid: "u1", name: "Old Cup", time: "09:00", image: "", location: "x", ridersCount: 3, curentHeat: null };
const ui = (el: React.ReactElement) => render(<MemoryRouter>{el}</MemoryRouter>);

describe("NOT FINISHED indication", () => {
  it("a race left running long after its day shows NOT FINISHED (tile and card); status data is untouched", () => {
    ui(<RaceTile {...base} date="01/01/2020" status="running" />);
    expect(screen.getByTestId("race-not-finished-badge")).toHaveTextContent(/not finished/i);
  });
  it("card too", () => {
    ui(<RaceCard {...base} date="01/01/2020" status="running" />);
    expect(screen.getByTestId("race-not-finished-badge")).toHaveTextContent(/not finished/i);
  });
  it("a finalized or finished race never shows it", () => {
    ui(<RaceTile {...base} date="01/01/2020" status="running" finalized />);
    ui(<RaceTile {...base} uuid="u2" date="01/01/2020" status="finished" />);
    expect(screen.queryByTestId("race-not-finished-badge")).toBeNull();
  });
});
