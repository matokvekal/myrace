/** Broadcast Studio in the side menu: both appearances show it only when the shared menu model says so. */
import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import ClassicHeader from "../classic/ClassicHeader";
import ModernHeader from "../modern/ModernHeader";
import type { SideMenu } from "../components/headerMain/useSideMenu";

const menu = (studioEntry: boolean): SideMenu => ({
  drawerOpen: true,
  setDrawerOpen: vi.fn(),
  openSection: null,
  toggleSection: vi.fn(),
  closeBtnRef: { current: null },
  closeDrawer: vi.fn(),
  navigate: vi.fn(),
  pathname: "/main",
  user: null,
  studioEntry,
  handleLogout: vi.fn(),
  installed: true,
  handleInstall: vi.fn(),
  openSimulator: vi.fn(),
});

afterEach(cleanup);

describe.each([
  ["Classic", (m: SideMenu) => <ClassicHeader menu={m} />],
  ["Modern", (m: SideMenu) => <ModernHeader menu={m} raceCount={0} />],
])("%s side menu", (_name, view) => {
  it("shows Broadcast Studio and opens it", () => {
    const m = menu(true);
    render(<MemoryRouter>{view(m)}</MemoryRouter>);
    screen.getByTestId("nav-studio").click();
    expect(m.navigate).toHaveBeenCalledWith("/studio");
  });

  it("hides it from everyone else", () => {
    render(<MemoryRouter>{view(menu(false))}</MemoryRouter>);
    expect(screen.queryByTestId("nav-studio")).toBeNull();
  });
});
