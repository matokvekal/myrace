/** The side-menu entry is shown only to an account the server says has a Studio permission. */
import { cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { studio } from "../api";
import { useStudioEntry } from "../useStudioEntry";

vi.mock("../api", () => ({ studio: { me: vi.fn() } }));
const me = vi.mocked(studio.me);
const org = (canAdvertise: boolean, canRiderContent: boolean) => ({ accountId: "o", name: "Club", canAdvertise, canRiderContent });
const entry = (userId: string | null, open = true) => renderHook(({ id, o }) => useStudioEntry(id, o), { initialProps: { id: userId, o: open } });

// Braces: a function returned from beforeEach would run again as teardown.
beforeEach(() => {
  me.mockReset();
});
afterEach(cleanup);

describe("Studio menu entry", () => {
  it("shows for an account with either permission", async () => {
    me.mockResolvedValue({ orgs: [org(false, true)] });
    const h = entry("u1");
    await waitFor(() => expect(h.result.current).toBe(true));
  });

  it.each([
    ["no organization", () => Promise.resolve({ orgs: [] })],
    ["a membership without permissions", () => Promise.resolve({ orgs: [org(false, false)] })],
    ["the feature off or offline", () => Promise.reject(new Error("not_found"))],
  ])("stays hidden with %s", async (_name, answer) => {
    me.mockImplementation(answer);
    const h = entry("u1");
    await waitFor(() => expect(me).toHaveBeenCalled());
    await Promise.resolve();
    expect(h.result.current).toBe(false);
  });

  it("asks nothing when signed out or while the menu is closed", () => {
    expect(entry(null).result.current).toBe(false);
    expect(entry("u1", false).result.current).toBe(false);
    expect(me).not.toHaveBeenCalled();
  });

  it("never shows one account the answer of another", async () => {
    me.mockResolvedValue({ orgs: [org(true, true)] });
    const h = entry("u1");
    await waitFor(() => expect(h.result.current).toBe(true));
    me.mockReturnValue(new Promise(() => undefined));
    h.rerender({ id: "u2", o: true });
    expect(h.result.current).toBe(false);
  });
});
