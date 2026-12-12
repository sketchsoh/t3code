import { describe, expect, it, vi } from "vite-plus/test";
import { userEvent } from "vite-plus/test/browser";

import { fakeTimers, render } from "../../../test/render";
import { installMiddleScroll } from "../../fork/middleScroll";
import { attachTimelineViewport } from "./timelineViewport";

describe("attachTimelineViewport", () => {
  it("scrolls while the middle button is held and leaves links alone", async () => {
    await using screen = await render(
      <div data-testid="timeline" style={{ height: 300, overflowY: "auto" }}>
        <a href="#example" data-testid="link">
          Example
        </a>
        <div data-testid="pane" style={{ height: 100, overflow: "auto", width: 200 }}>
          <button type="button" data-testid="row" style={{ width: 500, height: 500 }}>
            Row
          </button>
        </div>
        <div style={{ height: 2000 }} />
      </div>,
      { router: false },
    );
    const timeline = screen.getByTestId("timeline").element() as HTMLElement;
    const viewport = attachTimelineViewport(timeline);
    const uninstall = installMiddleScroll(window);
    const directions: string[] = [];
    viewport.subscribe((navigation) => {
      if (navigation.source === "wheel") directions.push(navigation.direction);
    });
    const mouse = (type: string, clientY: number, target: Element = timeline, clientX = 0) =>
      target.dispatchEvent(
        new MouseEvent(type, {
          bubbles: true,
          cancelable: true,
          button: 1,
          buttons: type === "mouseup" ? 0 : 4,
          clientY,
          clientX,
        }),
      );
    using _timers = fakeTimers();
    expect(mouse("mousedown", 150, screen.getByTestId("link").element())).toBe(true);
    expect(mouse("mousedown", 150)).toBe(false);
    mouse("mousemove", 250);
    vi.advanceTimersToNextFrame();
    vi.advanceTimersToNextFrame();
    const down = timeline.scrollTop;
    expect(down).toBeGreaterThan(0);
    mouse("mousemove", 50);
    vi.advanceTimersToNextFrame();
    vi.advanceTimersToNextFrame();
    expect(timeline.scrollTop).toBeLessThan(down);
    mouse("mousemove", 250);
    mouse("mouseup", 250);
    const released = timeline.scrollTop;
    vi.advanceTimersToNextFrame();
    vi.advanceTimersToNextFrame();
    expect(timeline.scrollTop).toBe(released);
    expect(directions).toContain("up");
    const pane = screen.getByTestId("pane").element();
    const row = screen.getByTestId("row").element();
    mouse("mousedown", 100, row);
    mouse("mousemove", 180, timeline);
    vi.advanceTimersToNextFrame();
    expect(pane.scrollTop).toBeGreaterThan(0);
    mouse("mousemove", 100, timeline, 100);
    vi.advanceTimersToNextFrame();
    expect(pane.scrollLeft).toBeGreaterThan(0);
    expect(timeline.scrollTop).toBe(released);
    uninstall();
    viewport.dispose();
  });

  it("reports a scrollbar press but not a click on the scroller's empty padding", async () => {
    await using screen = await render(
      <div
        data-testid="timeline"
        style={{ height: 300, width: 400, overflowY: "auto", padding: "0 42px" }}
      >
        <div style={{ height: 1200 }} />
      </div>,
      { router: false },
    );
    const timeline = screen.getByTestId("timeline").element() as HTMLElement;
    const viewport = attachTimelineViewport(timeline);
    const navigations: unknown[] = [];
    viewport.subscribe((navigation) => navigations.push(navigation));

    await userEvent.click(screen.getByTestId("timeline"), { position: { x: 10, y: 150 } });
    await userEvent.click(screen.getByTestId("timeline"), {
      position: { x: timeline.offsetWidth - 2, y: 150 },
    });

    expect(navigations).toEqual([
      { source: "pointer", onScrollbar: false },
      { source: "pointer", onScrollbar: true },
    ]);
    viewport.dispose();
  });

  it("reports Shift+Space, Ctrl+Home, and Ctrl+End as key navigation without firing on space-activated controls", async () => {
    await using screen = await render(
      <div data-testid="timeline" style={{ height: 300, width: 400, overflowY: "auto" }}>
        <div style={{ height: 900 }} />
        <a href="https://example.com" data-testid="link">
          Example
        </a>
        <button type="button" data-testid="button">
          Action
        </button>
      </div>,
      { router: false },
    );
    const timeline = screen.getByTestId("timeline").element() as HTMLElement;
    const link = screen.getByTestId("link").element() as HTMLAnchorElement;
    const button = screen.getByTestId("button").element() as HTMLButtonElement;
    const viewport = attachTimelineViewport(timeline);
    const navigations: unknown[] = [];
    viewport.subscribe((navigation) => navigations.push(navigation));

    timeline.scrollTop = timeline.scrollHeight;
    link.focus();
    await userEvent.keyboard("{Shift>} {/Shift}");
    await userEvent.keyboard(" ");
    await userEvent.keyboard("{Shift>}{ArrowUp}{/Shift}");
    await userEvent.keyboard("{Control>}{Shift>} {/Shift}{/Control}");
    await userEvent.keyboard("{Control>}{ArrowUp}{/Control}");
    await userEvent.keyboard("{Control>}{Home}{/Control}");
    await userEvent.keyboard("{Control>}{End}{/Control}");

    button.focus();
    await userEvent.keyboard(" ");
    await userEvent.keyboard("{Shift>} {/Shift}");

    expect(navigations).toEqual([
      { source: "key", key: " ", direction: "up" },
      { source: "key", key: " ", direction: "down" },
      { source: "key", key: "Home", direction: "up" },
      { source: "key", key: "End", direction: "down" },
    ]);
    viewport.dispose();
  });
});
