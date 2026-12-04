import React from "react";
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import WaveBlockedNotice from "../WaveBlockedNotice";

/** The notice stays exactly as before; the overlap is an explicit, two-step choice offered only where a start can follow. */
describe("WaveBlockedNotice", () => {
  const base = { activeWave: 1, wave: 2, onBack: vi.fn(), onGoToActive: vi.fn() };

  it("without the overlap option it is the old notice, nothing more", () => {
    render(<WaveBlockedNotice {...base} />);
    expect(screen.getByTestId("wave-blocked-text")).toHaveTextContent("Wave 1 is still in progress. Please finish it before starting Wave 2.");
    expect(screen.queryByTestId("wave-overlap-start")).toBeNull();
  });

  it("offers 'start anyway' as a quiet link; a click only asks for confirmation", () => {
    const onStartAnyway = vi.fn();
    render(<WaveBlockedNotice {...base} onStartAnyway={onStartAnyway} />);
    fireEvent.click(screen.getByTestId("wave-overlap-start"));
    expect(onStartAnyway).not.toHaveBeenCalled();
    expect(screen.getByTestId("wave-overlap-text")).toHaveTextContent(/Wave 1 still has riders on course. Wave 2 will start alongside it/);
    expect(screen.getByTestId("wave-overlap-text")).toHaveTextContent(/not closed/);
  });

  it("'No, go back' returns to the original notice without starting", () => {
    const onStartAnyway = vi.fn();
    render(<WaveBlockedNotice {...base} onStartAnyway={onStartAnyway} />);
    fireEvent.click(screen.getByTestId("wave-overlap-start"));
    fireEvent.click(screen.getByTestId("wave-overlap-cancel"));
    expect(screen.getByTestId("wave-blocked-text")).toBeInTheDocument();
    expect(onStartAnyway).not.toHaveBeenCalled();
  });

  it("only the explicit 'Yes, start Wave 2' starts it, once", () => {
    const onStartAnyway = vi.fn();
    render(<WaveBlockedNotice {...base} onStartAnyway={onStartAnyway} />);
    fireEvent.click(screen.getByTestId("wave-overlap-start"));
    fireEvent.click(screen.getByTestId("wave-overlap-confirm"));
    expect(onStartAnyway).toHaveBeenCalledTimes(1);
  });

  it("Back and Go to Active Wave work as before", () => {
    render(<WaveBlockedNotice {...base} onStartAnyway={() => {}} />);
    fireEvent.click(screen.getByTestId("wave-blocked-go"));
    fireEvent.click(screen.getByTestId("wave-blocked-back"));
    expect(base.onGoToActive).toHaveBeenCalledTimes(1);
    expect(base.onBack).toHaveBeenCalledTimes(1);
  });
});
