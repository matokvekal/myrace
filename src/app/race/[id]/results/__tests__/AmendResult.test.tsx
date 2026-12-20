/**
 * Feature 3 — correcting an OFFICIAL result after an appeal: shown only to the owner / an admin on a final shared
 * race, reason required, sends ONE amendment (the server issues the new signed version and withdraws only the
 * affected category's approval).
 */
import React from "react";
import { describe, it, expect, beforeEach, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";

const bridge = vi.hoisted(() => ({ live: true, canAmend: true, canResults: true }));
vi.mock("@/services/live/liveBridge", () => ({
  isLiveRace: () => bridge.live,
  canOnScreen: (_r: string, screen: string, op: string) => screen === "results" && op === "update" && bridge.canResults,
  canAmendResults: () => bridge.canAmend,
  liveAllows: () => true,
  liveDispatch: vi.fn(),
}));
vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (_k: string, def: string, vars: Record<string, unknown> = {}) => def.replace(/\{\{(\w+)\}\}/g, (_m, k: string) => String(vars[k] ?? "")) }),
}));
const state = vi.hoisted(() => ({ finalized: true, amend: vi.fn() }));
vi.mock("@/services/live/liveClient", () => ({ team: { history: async () => ({ events: [] }) }, amendShared: (...a: unknown[]) => state.amend(...a) }));
vi.mock("@/stores/racesStore", () => ({
  default: (sel: (s: { races: { uuid: string; finalized?: unknown }[] }) => unknown) => sel({ races: [{ uuid: "race-1", finalized: state.finalized ? { token: "t" } : undefined }] }),
}));

import ResultCorrection from "../ResultCorrection";

const base = { id: 1, uuid: "rider-uuid-1", lapsCounter: 3, bibNumber: 7, firstName: "A", lastName: "B", raceStatus: "finished", status: "standing" };
const rider = base as never;

beforeEach(() => {
  bridge.live = true;
  bridge.canAmend = true;
  state.finalized = true;
  state.amend.mockReset().mockResolvedValue(2);
  vi.spyOn(window, "confirm").mockReturnValue(true);
});

describe("official result: who sees the amend form", () => {
  it("the owner / admin on a final shared race; nobody else; never on a local race; not before the wave started", () => {
    const { container, rerender } = render(<ResultCorrection raceUuid="race-1" rider={rider} />);
    expect(screen.getByTestId("amend-result")).toBeInTheDocument();
    expect(screen.queryByTestId("result-correction")).toBeNull(); // not the live correction form

    bridge.canAmend = false; // a results judge: corrections stay held back, only the owner / admin amends
    rerender(<ResultCorrection raceUuid="race-1" rider={rider} />);
    expect(container.innerHTML).toBe("");

    bridge.canAmend = true;
    bridge.live = false;
    rerender(<ResultCorrection raceUuid="race-1" rider={rider} />);
    expect(container.innerHTML).toBe("");

    bridge.live = true;
    rerender(<ResultCorrection raceUuid="race-1" rider={{ ...base, raceStatus: "upcoming" } as never} />);
    expect(container.innerHTML).toBe("");
  });

  it("a race that is not final keeps the existing live correction form, unchanged", () => {
    state.finalized = false;
    render(<ResultCorrection raceUuid="race-1" rider={rider} />);
    expect(screen.getByTestId("result-correction")).toBeInTheDocument();
    expect(screen.queryByTestId("amend-result")).toBeNull();
  });
});

describe("amending", () => {
  it("needs a reason first: nothing can be sent without one", () => {
    render(<ResultCorrection raceUuid="race-1" rider={rider} />);
    fireEvent.change(screen.getByTestId("amend-laps"), { target: { value: "2" } });
    expect(screen.getByTestId("amend-laps-save")).toBeDisabled();
    expect(screen.getByTestId("amend-status-DSQ")).toBeDisabled();
    fireEvent.change(screen.getByTestId("amend-reason"), { target: { value: "ab" } });
    expect(screen.getByTestId("amend-laps-save")).toBeDisabled(); // 3 characters at least
    fireEvent.change(screen.getByTestId("amend-reason"), { target: { value: "Appeal 12" } });
    expect(screen.getByTestId("amend-laps-save")).toBeEnabled();
  });

  it("sends ONE amendment with the reason and the lap correction, then says the category must be approved again", async () => {
    render(<ResultCorrection raceUuid="race-1" rider={rider} />);
    fireEvent.change(screen.getByTestId("amend-reason"), { target: { value: "Appeal 12: missed lap" } });
    fireEvent.change(screen.getByTestId("amend-laps"), { target: { value: "2" } });
    fireEvent.click(screen.getByTestId("amend-laps-save"));
    await waitFor(() => expect(state.amend).toHaveBeenCalledTimes(1));
    expect(state.amend).toHaveBeenCalledWith("race-1", "Appeal 12: missed lap", [{ type: "LapCountCorrection", payload: { riderUuid: "rider-uuid-1", laps: 2 } }]);
    expect(await screen.findByTestId("amend-note")).toHaveTextContent("Result amended (official version 2)");
    expect(screen.getByTestId("amend-note")).toHaveTextContent("approve it again");
  });

  it("a status correction (and clearing it) goes through the same amendment", async () => {
    const { rerender } = render(<ResultCorrection raceUuid="race-1" rider={rider} />);
    fireEvent.change(screen.getByTestId("amend-reason"), { target: { value: "Protest upheld" } });
    fireEvent.click(screen.getByTestId("amend-status-DSQ"));
    await waitFor(() => expect(state.amend).toHaveBeenCalledWith("race-1", "Protest upheld", [{ type: "StatusCorrection", payload: { riderUuid: "rider-uuid-1", status: "DSQ" } }]));
    rerender(<ResultCorrection raceUuid="race-1" rider={{ ...base, status: "DSQ" } as never} />);
    fireEvent.change(screen.getByTestId("amend-reason"), { target: { value: "Protest withdrawn" } });
    fireEvent.click(screen.getByTestId("amend-status-clear"));
    await waitFor(() => expect(state.amend).toHaveBeenLastCalledWith("race-1", "Protest withdrawn", [{ type: "StatusCorrection", payload: { riderUuid: "rider-uuid-1", status: "running" } }]));
  });

  it("declining the confirmation sends nothing; a server refusal is shown, not hidden", async () => {
    render(<ResultCorrection raceUuid="race-1" rider={rider} />);
    fireEvent.change(screen.getByTestId("amend-reason"), { target: { value: "Appeal 12" } });
    (window.confirm as unknown as ReturnType<typeof vi.fn>).mockReturnValueOnce(false);
    fireEvent.click(screen.getByTestId("amend-status-DNF"));
    expect(state.amend).not.toHaveBeenCalled();
    state.amend.mockRejectedValueOnce(new Error("Only the race owner or an admin can amend the official results"));
    fireEvent.click(screen.getByTestId("amend-status-DNF"));
    expect(await screen.findByTestId("amend-note")).toHaveTextContent("Could not amend: Only the race owner or an admin can amend the official results");
  });
});
