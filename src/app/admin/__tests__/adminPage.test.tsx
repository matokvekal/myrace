import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => vi.fn());
vi.mock("@/services/live/liveClient", () => ({ api }));
import AdminPage from "../AdminPage";

const view = () => render(<MemoryRouter><AdminPage /></MemoryRouter>);

describe("AdminPage", () => {
  beforeEach(() => api.mockReset());

  it("shows nothing of the admin area to a non-admin", async () => {
    api.mockResolvedValue({ platformAdmin: false });
    view();
    expect(await screen.findByText(/Not found/)).toBeTruthy();
    expect(api).toHaveBeenCalledTimes(1);
  });

  it("lists customers, pages and opens details with usage and limits", async () => {
    api.mockImplementation(async (_m: string, path: string) => {
      if (path === "/admin/me") return { platformAdmin: true };
      if (String(path).startsWith("/admin/customers?")) return { total: 1, customers: [{ id: "c1", name: "Club", type: "organization", status: "active", members: 2, races: 3 }] };
      if (path === "/admin/customers/c1")
        return {
          account: { id: "c1", name: "Club", type: "organization", status: "active", createdAt: "2026-01-01" },
          usage: { members: 2, races: 3, racesRunning: 0, racesPublished: 1, riders: 40, maxRidersPerRace: 25, storageBytes: 0, lastActivity: null },
          catalog: [{ key: "module.xc", kind: "boolean", label: "XC race module", default: false }, { key: "limit.races", kind: "integer", label: "Max races", default: null }],
          values: { "module.xc": false, "limit.races": 10 }, effective: { "module.xc": false, "limit.races": 10 },
        };
      return {};
    });
    view();
    await userEvent.click(await screen.findByText("Details"));
    await waitFor(() => expect(screen.getByText(/Riders in all races: 40/)).toBeTruthy());
    expect(screen.getByText("XC race module: off")).toBeTruthy();
    expect(screen.getByLabelText("Usage and limits").textContent).toContain("10");
  });
});
