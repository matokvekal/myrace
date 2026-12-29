import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import ClassicHome from "../../classic/ClassicHome";
import ModernHome from "../../modern/ModernHome";
import type { RaceListModel } from "../../useRaceList";
import { useRaceCards } from "@/stores/raceCardsStore";
import { organizeRaces } from "@/utils/raceDashboard";

const account = vi.hoisted(() => ({ user: null as null | { trial?: object } }));
vi.mock("../../../live/useLiveAccount", () => ({ useLiveAccount: () => account }));
vi.mock("@/components/cloud/CloudRacesSection", () => ({ default: () => <div data-testid="cloud-races" /> }));
vi.mock("../../../live/OtherBikeRaces", () => ({ default: () => <div data-testid="public-races" /> }));

type Race = RaceListModel["races"][number];
const downloaded = { id: 1, uuid: "v", name: "Shared Race", date: "09/01/2031", time: "08:00", status: "upcoming", viewOnly: true } as Race;

function model(races: Race[], extra: Partial<RaceListModel> = {}): RaceListModel {
  const nothing = vi.fn();
  return {
    requestCreate: nothing, setShowDownload: nothing, showAll: false, setShowAll: nothing, search: "", setSearch: nothing,
    cycleSort: nothing, sortLabel: "Date", showFavoritesOnly: false, setShowFavoritesOnly: nothing,
    dashFilter: { statuses: [], year: null, month: null, name: "" }, applyFilter: nothing, setShowFilter: nothing,
    finishedShown: 12, showMoreFinished: nothing, races, riderCounts: { v: 4 }, isEmpty: races.length === 0,
    dash: organizeRaces(races), allFiltered: races, handleToggleFavorite: nothing, handleDeleteRace: nothing,
    handleLoadDemo: nothing, loadingDemo: false, ...extra,
  } as unknown as RaceListModel;
}
const show = (ui: React.ReactElement) => render(<MemoryRouter>{ui}</MemoryRouter>);
afterEach(() => { cleanup(); account.user = null; useRaceCards.setState({ design: "new" }); });

describe.each(["new", "previous"] as const)("My Races states, %s cards", (design) => {
  it.each([["Classic", ClassicHome], ["Modern", ModernHome]])("%s: empty screen keeps shared cloud races and the demo", async (_, Home) => {
    useRaceCards.setState({ design });
    show(<Home model={model([])} />);
    expect(screen.getByTestId("cloud-races")).toBeTruthy();
    expect(screen.getByRole("button", { name: /demo/i })).toBeTruthy();
  });

  it.each([["Classic", ClassicHome], ["Modern", ModernHome]])("%s: removal of a downloaded race is in See All only", (_, Home) => {
    useRaceCards.setState({ design });
    const { unmount } = show(<Home model={model([downloaded])} />);
    expect(screen.getByTestId("cloud-races")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "remove downloaded race" })).toBeNull();
    unmount();
    show(<Home model={model([downloaded], { showAll: true })} />);
    expect(screen.getByRole("button", { name: "remove downloaded race" })).toBeTruthy();
  });

  it("Modern: a trial judge with no race yet is told to wait and is offered no create", () => {
    useRaceCards.setState({ design });
    account.user = { trial: {} };
    show(<ModernHome model={model([])} />);
    expect(screen.getByText("Your trial race isn't here yet")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /create/i })).toBeNull();
  });

  it("Classic: followed public races stay on the screen", async () => {
    useRaceCards.setState({ design });
    show(<ClassicHome model={model([downloaded])} />);
    expect(await screen.findByTestId("public-races")).toBeTruthy();
  });
});

describe("the card design choice", () => {
  it("is new by default, can be switched back, and an unknown stored value reads as new", () => {
    expect(useRaceCards.getState().design).toBe("new");
    useRaceCards.getState().setDesign("previous");
    expect(JSON.parse(localStorage.getItem("commissaire.raceCards.v1")!).state.design).toBe("previous");
    useRaceCards.getState().setDesign("nonsense" as never);
    expect(useRaceCards.getState().design).toBe("new");
    fireEvent.blur(window);
  });
});
