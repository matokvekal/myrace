/** Legal acceptance is off unless the server says so; boxes are never pre-selected. */
import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";

const mocks = vi.hoisted(() => ({ enabled: true, api: vi.fn(), setRacePublished: vi.fn() }));

vi.mock("@/services/live/liveClient", () => {
  const user = { id: "u1", name: "Owner" };
  return {
    api: mocks.api,
    setRacePublished: mocks.setRacePublished,
    shareLink: vi.fn(async () => ({ url: "https://x/share/t", published: false })),
    useLiveStore: (select: (s: unknown) => unknown) => select({ user }),
    auth: { logout: vi.fn() },
  };
});

import { PublicLink } from "../PublicLink";
import LegalGate from "../LegalGate";
import { PUBLICATION_CONFIRMATION_TEXT, PUBLICATION_CONFIRMATION_VERSION, TERMS_VERSION } from "../../../shared/legal/versions";

beforeEach(() => {
  sessionStorage.clear();
  mocks.enabled = true;
  mocks.setRacePublished.mockReset().mockResolvedValue({ url: "https://x/share/t", published: true });
  mocks.api.mockReset().mockImplementation(async (method: string, path: string) => {
    if (path === "/legal/config") return { enabled: mocks.enabled };
    if (path === "/legal/status") return { required: mocks.enabled ? ["terms", "privacy"] : [] };
    return { ok: method === "POST" };
  });
});

describe("publication confirmation", () => {
  it("blocks Publish until the unchecked box is ticked, then sends the version", async () => {
    render(<PublicLink raceUuid="r1" raceName="Race" />);
    const box = await screen.findByTestId("publish-confirmation");
    expect(box).not.toBeChecked();
    expect(screen.getByText(PUBLICATION_CONFIRMATION_TEXT.en)).toBeInTheDocument();
    expect(screen.getByTestId("race-share-publish")).toBeDisabled();
    await userEvent.click(box);
    await userEvent.click(screen.getByTestId("race-share-publish"));
    expect(mocks.setRacePublished).toHaveBeenCalledWith("r1", true, { confirmation: PUBLICATION_CONFIRMATION_VERSION, language: "en" });
  });

  it("changes nothing while the server has it off", async () => {
    mocks.enabled = false;
    render(<PublicLink raceUuid="r1" raceName="Race" />);
    await waitFor(() => expect(screen.getByTestId("race-share-publish")).toBeEnabled());
    expect(screen.queryByTestId("publish-confirmation")).not.toBeInTheDocument();
    await userEvent.click(screen.getByTestId("race-share-publish"));
    expect(mocks.setRacePublished).toHaveBeenCalledWith("r1", true);
  });
});

describe("LegalGate", () => {
  const gate = () => render(<MemoryRouter><LegalGate /></MemoryRouter>);

  it("needs an explicit tick and records both documents", async () => {
    gate();
    await screen.findByTestId("legal-gate");
    expect(screen.getByTestId("legal-accept")).not.toBeChecked();
    expect(screen.getByTestId("legal-gate-accept")).toBeDisabled();
    await userEvent.click(screen.getByTestId("legal-accept"));
    await userEvent.click(screen.getByTestId("legal-gate-accept"));
    await waitFor(() => expect(screen.queryByTestId("legal-gate")).not.toBeInTheDocument());
    const posts = mocks.api.mock.calls.filter(([m]) => m === "POST").map(([, , body]) => body);
    expect(posts.map((p) => p.document)).toEqual(["terms", "privacy"]);
    expect(posts[0]).toMatchObject({ version: TERMS_VERSION, context: "renewal", language: "en" });
  });

  it("is not shown while off", async () => {
    mocks.enabled = false;
    gate();
    await waitFor(() => expect(mocks.api).toHaveBeenCalled());
    expect(screen.queryByTestId("legal-gate")).not.toBeInTheDocument();
  });
});
