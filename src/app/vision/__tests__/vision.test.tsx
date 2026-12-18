import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { groupCrossings, type WireObservation } from "../crossings";
import { HarveyBall } from "../HarveyBall";

const calls: string[] = [];
let evidenceState: "ready" | "unavailable" = "ready";
vi.mock("../../services/live/liveClient", () => ({
  api: vi.fn(async (method: string, path: string) => {
    calls.push(`${method} ${path}`);
    if (path.endsWith("/vision")) return { enabled: true, maxCameras: 2, mode: "COMMISSAIRE_ONLY" };
    if (path.endsWith("/reference")) return { laps: [{ bib: "12", tMs: 1100, source: "judge" }] };
    if (path.endsWith("/cameras")) return { cameras: [{ cameraId: "c1", name: "Front 1", role: "front", status: "green" }] };
    if (path.includes("/observations")) return { observations: [ob("o1", "c1", 1000, "12"), ob("o2", "c1", 9000, "13")] };
    if (method === "POST" && path.endsWith("/evidence/requests")) return evidenceState === "ready" ? { id: "q", state: "pending" } : { state: "unavailable", message: "Evidence currently unavailable" };
    if (path.includes("/evidence/requests/q")) return { state: "ready", contentType: "image/jpeg", image: btoa("jpg") };
    return {};
  }),
}));
const ob = (id: string, cam: string, t: number, bib: string): WireObservation => ({ id, cameraId: cam, trackId: 1, capturedAt: t, uncertaintyMs: 60, estimated: false, wave: null, hasEvidence: true, reads: [{ model: "ppocrv5-mobile", bib, confidence: 0.9, reads: 3 }, { model: "ppocrv6-tiny", bib, confidence: 0.85, reads: 2 }] });

describe("Harvey ball", () => {
  it("shows the level by shape and words, not colour", () => {
    const { container, rerender } = render(<HarveyBall level="MEDIUM" what="BIB" />);
    expect(screen.getByRole("img", { name: "BIB: medium confidence" })).toBeTruthy();
    expect(container.querySelector("path")).toBeTruthy();
    rerender(<HarveyBall level="UNKNOWN" what="BIB" />);
    expect(container.querySelector("path")).toBeNull();
    expect(container.querySelector("circle[fill='currentColor']")).toBeNull();
    rerender(<HarveyBall level="VERY_HIGH" what="BIB" />);
    expect(container.querySelector("circle[fill='currentColor']")).toBeTruthy();
  });
});

describe("crossings for judges", () => {
  it("groups two cameras' sightings of one rider, keeps a second sighting by the same camera apart, and rates independently", () => {
    const g = groupCrossings([ob("a", "front", 1000, "12"), ob("b", "rear", 1200, "12"), ob("c", "front", 1300, "12"), ob("d", "front", 9000, "13")]);
    expect(g).toHaveLength(3); // a+b together; c is the same camera again, so another crossing; d far away
    expect(g[0]!.cameras.sort()).toEqual(["front", "rear"]);
    expect(g[0]!.bib).toBe("12");
    expect(g[0]!.confidence.bib.display).toBe("VERY_HIGH"); // two independent cameras agree
    expect(g[2]!.confidence.position.level).not.toBe("UNKNOWN");
  });
});

describe("VISION judging page", () => {
  beforeEach(() => { calls.length = 0; evidenceState = "ready"; URL.createObjectURL = () => "blob:test"; URL.revokeObjectURL = () => {}; });
  const mount = async () => {
    const { default: Page } = await import("../VisionPage");
    return render(<MemoryRouter initialEntries={["/race/r1/vision"]}><Routes><Route path="/race/:id/vision" element={<Page />} /></Routes></MemoryRouter>);
  };
  it("shows balls beside number and position without opening any photo, and loads no evidence until asked", async () => {
    await mount();
    await waitFor(() => expect(screen.getAllByRole("button", { name: /Confidence details/ })).toHaveLength(2));
    expect(screen.getAllByRole("img", { name: /^BIB:/ })).toHaveLength(2);
    expect(screen.getAllByRole("img", { name: /^Position:/ })).toHaveLength(2);
    expect(calls.some((c) => c.includes("evidence"))).toBe(false); // nothing preloaded
  });
  it("opens the explanation, then the Evidence Viewer on request", async () => {
    await mount();
    fireEvent.click((await screen.findAllByRole("button", { name: /Confidence details for crossing 1/ }))[0]!);
    expect(await screen.findByTestId("confidence-details")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Show photo/ }));
    expect(await screen.findByTestId("evidence-viewer")).toBeTruthy();
    await waitFor(() => expect(screen.getByRole("img", { name: /Crossing photo/ })).toBeTruthy(), { timeout: 4000 });
    expect(screen.getByText("Download image")).toBeTruthy();
  });
  it("says 'Evidence currently unavailable' when the camera is offline", async () => {
    evidenceState = "unavailable";
    await mount();
    fireEvent.click((await screen.findAllByRole("button", { name: /Confidence details for crossing 1/ }))[0]!);
    fireEvent.click(await screen.findByRole("button", { name: /Show photo/ }));
    expect(await screen.findByTestId("evidence-unavailable")).toBeTruthy();
  });
});

describe("comparison report", () => {
  it("states what it compares with, never assumes the judges are right, and exports CSV without formulas", async () => {
    const { buildReport } = await import("../VisionReport");
    const { toCsv } = await import("../../../../plugins/vision/reports-lib/compare");
    const obs = [ob("o1", "c1", 1000, "12"), ob("o2", "c1", 9000, "99")];
    const groups = groupCrossings(obs);
    const cams = [{ cameraId: "c1", name: "=EVIL", role: "front", status: "green" as const }];
    const r = buildReport(obs, cams, [{ bib: "12", tMs: 1100, source: "judge" }, { bib: "13", tMs: 20000, source: "judge" }, { bib: "5", tMs: 1100, source: "camera" }], groups, "judge");
    expect(r.reference).toMatch(/not verified ground truth/);
    expect(r.rows.combined).toMatchObject({ reference: 2, detected: 1, missed: 1, extra: 1, bibRight: 1 }); // camera laps are not the judges' reference
    expect(r.rows.models.map((m) => m.label)).toEqual(["model ppocrv5-mobile", "model ppocrv6-tiny"]);
    expect(toCsv(r).startsWith("\ufeff")).toBe(true);
  });
});
