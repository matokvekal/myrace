/** Broadcast Studio screens: access, what is sent on Save, consent gating, placements, preview moments. */
import React from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_GUARDS, NO_BROADCAST } from "../../../shared/broadcast/studio";
import { buildSnapshot } from "../../share/broadcast/core/snapshot";
import { protection } from "../../share/studio/protection";
import { studio, type RaceState } from "../api";
import StudioPage from "../StudioPage";
import { MOMENTS, previewInput, type Moment } from "../synthetic";

vi.mock("../api", () => ({
  studio: Object.fromEntries(
    ["me", "races", "race", "saveRace", "removeRace", "preview", "ads", "createAd", "saveAd", "adFile", "adRaces", "publishAd", "deleteAd",
      "riders", "createRider", "saveRider", "riderPhoto", "consent", "withdraw", "publishRider", "deleteRider", "log"].map((k) => [k, vi.fn()]),
  ),
}));
const api = vi.mocked(studio);

const ORG = { accountId: "org-1", name: "Sample Club", canAdvertise: true, canRiderContent: true };
const STATE: RaceState = {
  race: { name: "Forest XC", date: "2027-03-12" },
  categories: [
    { uuid: "c1", name: "Elite", heat: 1, laps: 5, startTime: "08:00" },
    { uuid: "c2", name: "Youth", heat: 2, laps: 3, startTime: "09:30" },
  ] as RaceState["categories"],
  riders: [1, 2, 3, 4].map((n) => ({ uuid: `r${n}`, firstName: "Rider", lastName: String(n), bibNumber: 100 + n, category: n < 3 ? "Elite" : "Youth" })),
};
const SETTINGS = {
  enabled: true, stopped: false, leaders: true, selected: false, breakEveryMin: 5, spotlightEveryMin: 3, spotlightSec: 10,
  guards: DEFAULT_GUARDS, adIds: [], riders: [],
};
const RIDER = {
  id: "p1", firstName: "Noa", lastName: "Levi", birthYear: 1998, gender: "female" as const, team: "Carmel", biography: null, achievements: [],
  photoUrl: null, consent: null, consentValid: false, status: "draft" as const, races: [],
};

const open = (path = "/studio") =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/studio/*" element={<StudioPage />} />
      </Routes>
    </MemoryRouter>,
  );

beforeEach(() => {
  vi.clearAllMocks();
  api.me.mockResolvedValue({ orgs: [ORG] });
  api.races.mockResolvedValue({ races: [{ uuid: "race-1", name: "Forest XC", date: "2027-03-12", location: "Forest", published: true, enabled: true, stopped: false, ads: 0, riders: 0 }], available: [] });
  api.race.mockResolvedValue({ uuid: "race-1", name: "Forest XC", date: "2027-03-12", location: "Forest", published: true, broadcast: SETTINGS, state: STATE, share: null });
  api.ads.mockResolvedValue({ ads: [], usedBytes: 0, quotaBytes: 200 * 1024 * 1024 });
  api.riders.mockResolvedValue({ riders: [RIDER] });
  api.preview.mockResolvedValue(NO_BROADCAST);
  api.saveRace.mockResolvedValue(null);
});
afterEach(cleanup);

describe("access", () => {
  it("an account without Studio permission sees only the explanation", async () => {
    api.me.mockResolvedValue({ orgs: [] });
    open();
    expect(await screen.findByText("No Studio access")).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Race Planner" })).toBeNull();
    expect(api.races).not.toHaveBeenCalled();
  });

  it("without rider content permission there is no Rider Profiles screen", async () => {
    api.me.mockResolvedValue({ orgs: [{ ...ORG, canRiderContent: false }] });
    open("/studio/riders");
    expect(await screen.findByText("Races by date")).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Rider Profiles" })).toBeNull();
    expect(api.riders).not.toHaveBeenCalled();
  });
});

describe("Race Planner", () => {
  it("Save sends the settings with numbers inside their limits, never the emergency stop", async () => {
    open();
    const before = await screen.findByLabelText("Before a start (min, at least 3)");
    const save = screen.getByTestId("studio-save") as HTMLButtonElement;
    expect(save.disabled).toBe(true);
    fireEvent.change(before, { target: { value: "1" } }); // shorter than the default is not accepted
    fireEvent.change(screen.getByLabelText("Full-screen break every (min)"), { target: { value: "500" } });
    fireEvent.click(save);
    await waitFor(() => expect(api.saveRace).toHaveBeenCalled());
    const [org, race, body] = api.saveRace.mock.calls[0];
    expect([org, race]).toEqual(["org-1", "race-1"]);
    expect(body.guards?.beforeMin).toBe(DEFAULT_GUARDS.beforeMin);
    expect(body.breakEveryMin).toBe(60);
    expect(body).not.toHaveProperty("stopped");
  });

  it("Stop all content is sent at once and on its own", async () => {
    open();
    fireEvent.click(await screen.findByTestId("studio-stop"));
    await waitFor(() => expect(api.saveRace).toHaveBeenCalledWith("org-1", "race-1", { stopped: true }));
    expect(await screen.findByText(/Emergency stop is ON/)).toBeTruthy();
  });
});

describe("Rider Profiles", () => {
  it("publishing needs a recorded, valid consent", async () => {
    open("/studio/riders");
    expect(((await screen.findByTestId("studio-publish")) as HTMLButtonElement).disabled).toBe(true);
  });

  it("with consent the profile can be published; a minor's consent needs a guardian", async () => {
    api.riders.mockResolvedValue({ riders: [{ ...RIDER, consent: { by: "Noa Levi", guardian: false, at: "2026-12-01T10:00:00Z" }, consentValid: true }] });
    open("/studio/riders");
    const publish = (await screen.findByTestId("studio-publish")) as HTMLButtonElement;
    expect(publish.disabled).toBe(false);
    fireEvent.change(screen.getByTestId("rider-year"), { target: { value: String(new Date().getFullYear() - 12) } });
    expect(publish.disabled).toBe(true);
    expect(screen.getByText("Guardian needed")).toBeTruthy();
  });
});

describe("Advertisements", () => {
  it("offers only the places that accept the chosen type", async () => {
    open("/studio/ads");
    const ticker = (await screen.findByText("Ticker")).closest("label")!.querySelector("input")!;
    const header = screen.getByText("Header logo").closest("label")!.querySelector("input")!;
    expect(ticker.disabled).toBe(true);
    expect(header.disabled).toBe(false);
    fireEvent.change(screen.getByTestId("ad-kind"), { target: { value: "text" } });
    expect(ticker.disabled).toBe(false);
    expect(header.disabled).toBe(true);
  });
});

describe("preview moments", () => {
  const now = Date.parse("2026-12-04T10:00:00Z");
  const at = (moment: Moment) => {
    const input = previewInput(STATE, moment, now);
    const snapshot = buildSnapshot(input, now);
    return { phase: snapshot.phase, blocked: protection(snapshot, DEFAULT_GUARDS, now) };
  };

  it("each moment shows what its name says", () => {
    expect(at("before").blocked).toBeNull();
    expect(at("soon").blocked).toBe("start_soon");
    expect(at("live")).toEqual({ phase: "running", blocked: null });
    expect(at("final").blocked).toBe("final_laps");
    expect(at("between").phase).not.toBe("running");
    expect(at("results").phase).toBe("finished");
  });

  it("works from the start list alone and changes nothing in it", () => {
    const copy = JSON.stringify(STATE);
    for (const m of MOMENTS) expect(previewInput(STATE, m, now).categories).toHaveLength(2);
    expect(JSON.stringify(STATE)).toBe(copy);
  });
});
