import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, act, cleanup } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { UpdatePrompt } from "../UpdatePrompt";
import { UPDATE_TIMEOUT_MS } from "../useServiceWorkerUpdate";

class Worker extends EventTarget {
  state = "installed";
  postMessage = vi.fn();
}

let container: EventTarget & { controller: object | null; register: () => Promise<unknown> };
let waiting: Worker | null;
const reload = vi.fn();

const flush = () => act(async () => { await Promise.resolve(); });
const show = (path = "/main") => render(<MemoryRouter initialEntries={[path]}><UpdatePrompt /></MemoryRouter>);
const button = (name: RegExp) => screen.getByRole("button", { name });
const takeOver = () => act(() => void container.dispatchEvent(new Event("controllerchange")));

beforeEach(() => {
  vi.stubEnv("DEV", false);
  waiting = new Worker();
  const reg = Object.assign(new EventTarget(), { installing: null, update: vi.fn(async () => {}) });
  Object.defineProperty(reg, "waiting", { get: () => waiting });
  container = Object.assign(new EventTarget(), { controller: {}, register: async () => reg });
  Object.defineProperty(navigator, "serviceWorker", { configurable: true, value: container });
  Object.defineProperty(window, "location", { configurable: true, value: { ...window.location, reload } });
  reload.mockClear();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

describe("Update now", () => {
  it("tells the waiting worker, shows progress and reloads once it takes over", async () => {
    show();
    await flush();
    fireEvent.click(button(/update now/i));
    await flush();
    expect(waiting!.postMessage).toHaveBeenCalledWith({ type: "SKIP_WAITING" });
    expect((button(/updating/i) as HTMLButtonElement).disabled).toBe(true);
    takeOver();
    takeOver();
    expect(reload).toHaveBeenCalledOnce();
  });

  it("when the new version already took over, the tap reloads (it did nothing before)", async () => {
    show();
    await flush();
    waiting = null;
    fireEvent.click(button(/update now/i));
    await flush();
    expect(reload).toHaveBeenCalledOnce();
  });

  it("shows an error with Retry when nothing happens", async () => {
    vi.useFakeTimers();
    show();
    await flush();
    fireEvent.click(button(/update now/i));
    await flush();
    act(() => void vi.advanceTimersByTime(UPDATE_TIMEOUT_MS));
    expect(screen.getByText("Update failed")).toBeTruthy();
    fireEvent.click(button(/retry/i));
    await flush();
    expect(waiting!.postMessage).toHaveBeenCalledTimes(2);
  });

  it("another tab's update never reloads this one by itself", async () => {
    show();
    await flush();
    takeOver();
    expect(reload).not.toHaveBeenCalled();
    fireEvent.click(button(/reload/i));
    expect(reload).toHaveBeenCalledOnce();
  });

  it.each(["/race/a/heat/1", "/race/a/vision", "/race/a/vision-collect"])("waits on %s", async (path) => {
    show(path);
    await flush();
    expect((button(/update now/i) as HTMLButtonElement).disabled).toBe(true);
  });
});
