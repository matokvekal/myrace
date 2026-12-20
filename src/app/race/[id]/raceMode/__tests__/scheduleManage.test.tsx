/** Schedule's Manage menu lists only what this user may open. */
import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";

const s = vi.hoisted(() => ({ judge: false, modes: ["team", "report"] as string[], go: { team: vi.fn(), results: vi.fn(), report: vi.fn() } }));

vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (_k: string, d: string) => d }) }));
vi.mock("@/services/live/liveBridge", () => ({
  canViewScreen: () => true, isJudgeOnly: () => s.judge, isLiveRace: () => false, readLiveAccess: () => null,
}));
vi.mock("@/services/cloud/permissions", () => ({ canForRace: () => true }));
vi.mock("../../../components/raceSidebar/RaceSidebar", () => ({ useModeItems: () => s.modes.map((key) => ({ key, label: key })) }));
vi.mock("../../../components/raceSidebar/useRaceModeNav", () => ({ useRaceModeNav: () => ({ go: s.go }) }));
vi.mock("../CheckInChanges", () => ({ default: () => <div data-testid="organizer" /> }));

import ScheduleManage from "../ScheduleManage";

const open = () => {
  render(<ScheduleManage raceUuid="r1" categories={[]} />);
  fireEvent.click(screen.getByTestId("schedule-manage"));
  return screen.queryAllByRole("menuitem").map((b) => b.textContent);
};

beforeEach(() => { s.judge = false; s.modes = ["team", "report"]; });
afterEach(cleanup);

describe("Schedule → Manage", () => {
  it("the organizer reaches riders, team, results and the report; no organizer report without waves", () => {
    expect(open()).toEqual(["Riders", "team", "Results", "report", "Race Readiness"]);
    fireEvent.click(screen.getByTestId("schedule-manage-report"));
    expect(s.go.report).toHaveBeenCalled();
    expect(screen.queryByRole("menu")).toBeNull();
  });

  it("a viewer judge gets no Riders and no Report", () => {
    s.judge = true;
    s.modes = ["team"];
    expect(open()).toEqual(["team", "Results", "Race Readiness"]);
  });
});
