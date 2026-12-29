import { describe, it, expect, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { useState } from "react";
import useTabSwipe from "../useTabSwipe";

const TABS = ["schedule", "riders", "info"] as const;

function Screen({ editing = false }: { editing?: boolean }) {
  const [tab, setTab] = useState<(typeof TABS)[number]>("riders");
  const swipe = useTabSwipe(TABS, tab, setTab);
  return (
    <div data-testid="box" {...swipe.handlers}>
      <p data-testid="text">{tab}</p>
      <input data-testid="field" />
      <div data-noswipe><span data-testid="row">row</span></div>
      {editing && <div data-editing />}
    </div>
  );
}

const swipe = (el: Element, dx: number, dy = 0) => {
  fireEvent.touchStart(el, { touches: [{ clientX: 200, clientY: 200 }] });
  fireEvent.touchEnd(el, { changedTouches: [{ clientX: 200 + dx, clientY: 200 + dy }] });
};
const tab = () => screen.getByTestId("text").textContent;

afterEach(() => { cleanup(); document.documentElement.dir = ""; });

describe("swipe between race tabs", () => {
  it("left goes forward, right goes back, and it stops at the ends", () => {
    render(<Screen />);
    swipe(screen.getByTestId("text"), -120);
    expect(tab()).toBe("info");
    swipe(screen.getByTestId("text"), -120);
    expect(tab()).toBe("info");
    swipe(screen.getByTestId("text"), 120);
    swipe(screen.getByTestId("text"), 120);
    expect(tab()).toBe("schedule");
  });

  it("is mirrored in right-to-left", () => {
    document.documentElement.dir = "rtl";
    render(<Screen />);
    swipe(screen.getByTestId("text"), 120);
    expect(tab()).toBe("info");
  });

  it("ignores short or mostly vertical movement, fields, sideways rows", () => {
    render(<Screen />);
    swipe(screen.getByTestId("text"), -40);
    swipe(screen.getByTestId("text"), -90, 80);
    swipe(screen.getByTestId("field"), -150);
    swipe(screen.getByTestId("row"), -150);
    expect(tab()).toBe("riders");
  });

  it("does nothing while something is being edited, so nothing typed is lost", () => {
    render(<Screen editing />);
    swipe(screen.getByTestId("text"), -150);
    expect(tab()).toBe("riders");
  });
});
