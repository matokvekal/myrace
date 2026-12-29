import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import CatalogGroups, { ROW_LIMIT } from "../CatalogGroups";
import { groupRaces } from "../groupRaces";
import { catalogViewKey, useCatalogView } from "@/stores/catalogViewStore";
import type { Race } from "../RaceDayCard";

let next = 1;
const race = (name: string, date: string, more: Partial<Race> = {}) =>
  ({ id: next++, uuid: `u${next}`, name, date, time: "08:00", location: "Arad", status: "finished", type: "", image: "", isFavorite: false, ...more }) as unknown as Race;

const titles = (races: Race[], mode: "year" | "month" | "discipline" | "name", sort: "newest" | "oldest" = "newest") =>
  groupRaces(races, mode, sort, "en", "No date").map((g) => `${g.title}:${g.races.map((r) => r.date).join(",")}`);

beforeEach(() => localStorage.clear());
afterEach(cleanup);

describe("catalog grouping", () => {
  const list = [race("Cup", "01/03/2025"), race("cup ", "05/05/2026"), race("Road", "02/05/2026", { type: "Road race" }), race("Open", "")];

  it("newest groups and newest races first, or the reverse", () => {
    expect(titles(list, "year")).toEqual(["2026:05/05/2026,02/05/2026", "2025:01/03/2025", "No date:"]);
    expect(titles(list, "year", "oldest")).toEqual(["No date:", "2025:01/03/2025", "2026:02/05/2026,05/05/2026"]);
  });

  it("groups by month, discipline and race name (editions together)", () => {
    expect(titles(list, "month")[0]).toBe("May 2026:05/05/2026,02/05/2026");
    expect(titles(list, "discipline")).toContain("Road:02/05/2026");
    expect(titles(list, "name")[0]).toBe("cup:05/05/2026,01/03/2025");
  });

  it("a long row stops at the limit; See All shows the whole group", () => {
    const many = Array.from({ length: ROW_LIMIT + 3 }, (_, i) => race(`R${i}`, `${String(i + 1).padStart(2, "0")}/01/2020`));
    render(<MemoryRouter><CatalogGroups races={many} mode="year" sort="newest" riderCounts={{}} onToggleFavorite={vi.fn()} /></MemoryRouter>);
    const row = screen.getByTestId("catalog-row");
    expect(row.querySelectorAll("[data-race]")).toHaveLength(ROW_LIMIT);
    fireEvent.click(within(row).getByRole("button", { name: `See All (${many.length})` }));
    expect(screen.getByTestId("catalog-group").querySelectorAll("[data-race]")).toHaveLength(many.length);
  });
});

describe("catalog view preference", () => {
  it("is kept per account and survives a reload", () => {
    useCatalogView.getState().load("a");
    useCatalogView.getState().change({ mode: "month" });
    useCatalogView.getState().load("b");
    expect(useCatalogView.getState().mode).toBe("all");
    useCatalogView.getState().load("a");
    expect(useCatalogView.getState().mode).toBe("month");
  });

  it("ignores a broken or unknown stored value", () => {
    localStorage.setItem(catalogViewKey("a"), "{oops");
    useCatalogView.getState().load("a");
    expect(useCatalogView.getState().mode).toBe("all");
    localStorage.setItem(catalogViewKey("a"), JSON.stringify({ mode: "wat", sort: 5 }));
    useCatalogView.getState().load("a");
    expect([useCatalogView.getState().mode, useCatalogView.getState().sort]).toEqual(["all", "newest"]);
  });
});
