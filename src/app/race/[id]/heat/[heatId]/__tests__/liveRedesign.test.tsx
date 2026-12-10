/** TASK-008: the rider window adapts to the race state; Input Plugins drives the existing voice settings. */
import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup, within } from "@testing-library/react";
import RiderLiveModal from "../RiderLiveModal";
import InputPlugins from "../InputPlugins";
import { useVoiceSettingsStore } from "@/stores/voiceSettingsStore";
import { makeRider } from "@/test/factories";

const rider = (over: Record<string, unknown> = {}) =>
  makeRider({ category: "Elite", bibNumber: 7, raceStatus: "running", status: "standing", lapsCounter: 2, totalLaps: 5, lapsDetails: [], ...over });
const open = (over: Record<string, unknown> = {}, props: Record<string, unknown> = {}) =>
  render(
    <RiderLiveModal rider={rider(over)} catColor="#f00" onClose={vi.fn()} onRevertLap={vi.fn()} onStatusChange={vi.fn()} onSaveComment={vi.fn()} waveStarted {...props} />,
  );
const statuses = () => within(screen.getByTestId("live-status-row")).getAllByRole("button").map((b) => b.textContent);

describe("rider window", () => {
  afterEach(cleanup);

  it("during the race: DSQ and DNF first, no DNS, details under MORE", () => {
    open();
    expect(statuses()).toEqual(["DSQ", "DNF"]);
    expect(screen.queryByText("Note / Comment")).toBeNull();
    fireEvent.click(screen.getByTestId("rider-modal-more"));
    expect(screen.getByText("Note / Comment")).toBeTruthy();
    expect(screen.getByText("Position")).toBeTruthy();
  });

  it("once the race is over: history and timing at once, corrections kept", () => {
    open({ raceStatus: "finished" }, { raceOver: true });
    expect(screen.queryByTestId("rider-modal-more")).toBeNull();
    expect(screen.getByText("Note / Comment")).toBeTruthy();
    expect(statuses()).toEqual(["DSQ", "DNF"]);
    expect(screen.getByRole("button", { name: /Revert Last Lap/ })).toBeTruthy();
  });

  it("offers DNS only while the wave has not started", () => {
    open({}, { waveStarted: false });
    expect(statuses()).toEqual(["DSQ", "DNS", "DNF"]);
  });
});

describe("Input Plugins", () => {
  beforeEach(() => {
    useVoiceSettingsStore.getState().setEnabled(false);
    (window as any).SpeechRecognition = class {};
  });
  afterEach(() => {
    cleanup();
    delete (window as any).SpeechRecognition;
  });
  const audio = { active: false, isListening: false, heardCount: 0 };

  it("switches voice input on and starts listening through the page's handler", () => {
    const onToggle = vi.fn();
    render(<InputPlugins audio={{ ...audio, onToggle }} />);
    fireEvent.click(screen.getByTestId("input-plugins-btn"));
    expect(screen.queryByTestId("plugin-audio-toggle")).toBeNull();
    fireEvent.click(screen.getByTestId("plugin-audio-enabled"));
    expect(useVoiceSettingsStore.getState().settings.enabled).toBe(true);
    fireEvent.click(screen.getByTestId("plugin-audio-toggle"));
    expect(onToggle).toHaveBeenCalledOnce();
    expect(screen.queryByTestId("input-plugins-menu")).toBeNull();
  });

  it("shows the connection state on the plug", () => {
    const { rerender } = render(<InputPlugins audio={{ ...audio, active: true, isListening: true }} />);
    expect(screen.getByTestId("input-plugins-btn").getAttribute("data-status")).toBe("active");
    rerender(<InputPlugins audio={{ ...audio, active: true }} />);
    expect(screen.getByTestId("input-plugins-btn").getAttribute("data-status")).toBe("problem");
  });

  it("has settings only where listening is not available (Keypad)", () => {
    useVoiceSettingsStore.getState().setEnabled(true);
    render(<InputPlugins audio={{ ...audio, onUseCards: vi.fn() }} />);
    fireEvent.click(screen.getByTestId("input-plugins-btn"));
    expect(screen.queryByTestId("plugin-audio-toggle")).toBeNull();
    expect(screen.getByText("Listening works in Cards mode.")).toBeTruthy();
  });

  it("lists nothing on a device without speech recognition", () => {
    delete (window as any).SpeechRecognition;
    render(<InputPlugins audio={audio} />);
    fireEvent.click(screen.getByTestId("input-plugins-btn"));
    expect(screen.getByTestId("plugins-none")).toBeTruthy();
    expect(screen.queryByTestId("plugin-audio")).toBeNull();
  });
});
