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
      if (path === "/admin/dashboard") return { customers: 4, activeCustomers: 3, users: 9, activeUsers: 8, races: 5, activeRaces: 1, publishedRaces: 2, deletedRaces: 0, modules: [{ key: "module.camera", label: "Camera module", customers: 0 }], storage: { bytes: 2048, partial: true } };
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
    expect(await screen.findByText("Partial: Studio ad files only")).toBeTruthy();
    expect(screen.getByText("Camera module")).toBeTruthy();
    await userEvent.click(screen.getByRole("tab", { name: "Customers" }));
    await userEvent.click(await screen.findByText("Details"));
    await waitFor(() => expect(screen.getByLabelText("Usage and limits")).toBeTruthy());
    expect(screen.getByLabelText("Usage and limits").textContent).toContain("40");
    expect(screen.getByText("XC race module: off")).toBeTruthy();
    expect(screen.getByText(/not enforced yet/i)).toBeTruthy();
    expect(screen.getByLabelText("Usage and limits").textContent).toContain("10");
  });

  it("shows an error with retry, then an empty state", async () => {
    let fail = true;
    api.mockImplementation(async (_m: string, path: string) => {
      const p = String(path);
      if (p === "/admin/me") return { platformAdmin: true };
      if (p === "/admin/dashboard") return { customers: 0, activeCustomers: 0, users: 0, activeUsers: 0, races: 0, activeRaces: 0, publishedRaces: 0, deletedRaces: 0, modules: [], storage: { bytes: 0, partial: true } };
      if (p.startsWith("/admin/users")) {
        if (fail) { fail = false; throw new Error("boom"); }
        return { total: 0, users: [] };
      }
      return {};
    });
    view();
    await userEvent.click(await screen.findByRole("tab", { name: "Users" }));
    expect((await screen.findByRole("alert")).textContent).toContain("boom");
    await userEvent.click(screen.getByText("Try again"));
    expect(await screen.findByText("No users match.")).toBeTruthy();
  });
});
