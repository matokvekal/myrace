/** Team table: boxes map to roles, who may change whom, and the creator's row is protected. */
import React from "react";
import { describe, it, expect, beforeEach, vi } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

const row = (userId: string, name: string, roles: string[], extra: Record<string, unknown> = {}) =>
  ({ userId, name, email: `${userId}@x.test`, roles, permissions: {}, isOwner: false, revokedAt: null, ...extra });

const s = vi.hoisted(() => ({
  list: [] as unknown[],
  updateMember: vi.fn(async () => undefined),
  removeMember: vi.fn(async () => undefined),
  setMemberWrites: vi.fn(async () => undefined),
}));
vi.mock("@/services/live/liveClient", () => ({
  team: { members: async () => ({ members: s.list }), updateMember: s.updateMember, removeMember: s.removeMember, setMemberWrites: s.setMemberWrites },
}));

import { MyRole, TeamTable } from "../TeamTable";

const owner = row("o", "Owner", [], { isOwner: true });
const rowOf = async (name: string) => (await screen.findByText(name)).closest("tr") as HTMLElement;
const box = (tr: HTMLElement, column: string) => within(tr).getByTestId(`team-${column}`) as HTMLInputElement;

beforeEach(() => {
  vi.clearAllMocks();
  s.list = [owner, row("j", "Dana", ["viewer"]), row("a", "Anna", ["admin"], { permissions: { waves: [1] } })];
});

describe("TeamTable", () => {
  it("lists name with email under it; the creator's row can't be changed", async () => {
    render(<TeamTable raceUuid="r1" isOwner canManage memberWrites={false} />);
    const o = await rowOf("Owner");
    expect(o.textContent).toContain("o@x.test");
    expect(box(o, "admin").disabled).toBe(true);
    expect(within(o).queryByTestId("judge-remove")).toBeNull();
    expect((await rowOf("Anna")).textContent).toContain("Waves"); // existing wave limit shown, kept
  });

  it("START gives start + check-in, and the first working role turns judging on", async () => {
    s.list = [owner, row("j", "Dana", ["viewer"])];
    render(<TeamTable raceUuid="r1" isOwner canManage memberWrites={false} />);
    await userEvent.click(box(await rowOf("Dana"), "start"));
    await waitFor(() => expect(s.updateMember).toHaveBeenCalledWith("r1", "j", { roles: ["start", "checkin"], permissions: {} }));
    expect(s.setMemberWrites).toHaveBeenCalledWith("r1", true);
  });

  it("a later change leaves a paused race paused, and says so", async () => {
    s.list = [owner, row("j", "Dana", ["counter"])];
    render(<TeamTable raceUuid="r1" isOwner canManage memberWrites={false} />);
    await userEvent.click(box(await rowOf("Dana"), "standings"));
    await waitFor(() => expect(s.updateMember).toHaveBeenCalled());
    expect(s.setMemberWrites).not.toHaveBeenCalled();
    expect(screen.getByTestId("team-judging-paused")).toBeTruthy();
  });

  it("an admin can't appoint admins, or change or remove one", async () => {
    render(<TeamTable raceUuid="r1" isOwner={false} canManage memberWrites />);
    expect(box(await rowOf("Dana"), "admin").disabled).toBe(true);
    expect(box(await rowOf("Dana"), "finish").disabled).toBe(false);
    const a = await rowOf("Anna");
    expect(box(a, "viewer").disabled).toBe(true);
    expect(within(a).queryByTestId("judge-remove")).toBeNull();
  });

  it("removes a judge after confirming", async () => {
    vi.spyOn(window, "confirm").mockReturnValue(true);
    render(<TeamTable raceUuid="r1" isOwner canManage memberWrites />);
    await userEvent.click(within(await rowOf("Dana")).getByTestId("judge-remove"));
    expect(s.removeMember).toHaveBeenCalledWith("r1", "j");
  });
});

describe("MyRole", () => {
  const access = (over: Record<string, unknown>) => ({ isOwner: false, roles: [], permissions: {}, screens: {}, waves: null, categories: null, ...over }) as never;

  it("names the creator, or each role with what it allows", () => {
    const { rerender } = render(<MyRole access={access({ isOwner: true })} />);
    expect(screen.getByTestId("team-my-role").textContent).toContain("Race creator");
    rerender(<MyRole access={access({ roles: ["start", "checkin", "counter"] })} />);
    const text = screen.getByTestId("team-my-role").textContent!;
    expect(text).toContain("Start");
    expect(text).toContain("Recording crossings");
    expect(text).not.toContain("Read-only");
    rerender(<MyRole access={access({ roles: ["viewer"] })} />);
    expect(screen.getByTestId("team-my-role").textContent).toContain("Read-only");
  });
});
