import "~/index.css";

import { expect, it, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser";

import { render, stubGlobal } from "../../test/render";
import { PreviewPanelShell } from "../components/preview/PreviewPanelShell";
import { RightPanelSheet } from "../components/RightPanelSheet";
import { BrowserSurfaceSlot } from "./BrowserSurfaceSlot";
import { browserSurfaceElementId, useBrowserSurfaceStore } from "./browserSurfaceStore";

it("presents a webview in the right panel sheet above the sheet, and its overlays above the webview", async () => {
  const onFind = vi.fn();
  const onClose = vi.fn();
  await using _screen = await render(
    <RightPanelSheet open animationDurationMs={0} onClose={onClose}>
      <BrowserSurfaceSlot tabId="sheet-tab" visible className="h-40 w-40">
        <button type="button" className="pointer-events-auto" onClick={onFind}>
          Find in page
        </button>
      </BrowserSurfaceSlot>
    </RightPanelSheet>,
  );
  const sheet = document.querySelector('[data-slot="sheet-viewport"]');
  const sheetZIndex = Number(getComputedStyle(sheet!).zIndex);
  const webviewZIndex = useBrowserSurfaceStore.getState().byTabId["sheet-tab"]?.zIndex ?? 0;

  expect(sheetZIndex).toBe(46);
  expect(webviewZIndex).toBeGreaterThan(sheetZIndex);
  // The sheet aria-hides the webview's fixed layer, so the slot must own it for screen readers.
  expect(sheet!.querySelector("[data-browser-surface-slot]")?.getAttribute("aria-owns")).toBe(
    browserSurfaceElementId("sheet-tab"),
  );

  const find = page.getByRole("button", { name: "Find in page" });
  await expect.element(find).toBeVisible();
  const layer = find.element().closest<HTMLElement>("[data-browser-surface-overlay]");
  expect(Number(layer && getComputedStyle(layer).zIndex)).toBeGreaterThan(webviewZIndex);

  await find.click();
  expect(onFind).toHaveBeenCalledOnce();
  expect(onClose).not.toHaveBeenCalled();
});

it("re-presents the browser rect after an inline panel finishes its transform slide-in", async () => {
  using _width = stubGlobal("innerWidth", 1680);
  await using screen = await render(
    <div
      data-panel-animations="true"
      style={
        {
          position: "fixed",
          left: 0,
          top: 0,
          display: "flex",
          width: 1000,
          height: 500,
          overflow: "hidden",
          "--panel-animation-duration": "60ms",
        } as React.CSSProperties
      }
    >
      <div style={{ flex: 1 }} />
      <PreviewPanelShell mode="inline" open defaultWidth={400}>
        <BrowserSurfaceSlot tabId="slide-tab" visible className="h-full w-full" />
      </PreviewPanelShell>
    </div>,
  );

  const slot = screen.container.querySelector<HTMLElement>(
    '[data-browser-surface-slot="slide-tab"]',
  )!;
  // Wait for the transform slide-in transition to settle at translateX(0).
  await vi.waitFor(
    () => {
      const slotRect = slot.getBoundingClientRect();
      expect(Math.round(slotRect.x)).toBe(601);
      const presented = useBrowserSurfaceStore.getState().byTabId["slide-tab"]?.rect;
      expect(presented?.x).toBe(Math.round(slotRect.x));
    },
    { timeout: 1000 },
  );
});

it("tracks intermediate frames of a Tailwind translate slide-in and stops after settle", async () => {
  using _width = stubGlobal("innerWidth", 1680);
  const panelTree = (open: boolean) => (
    <div
      data-panel-animations="true"
      style={
        {
          position: "fixed",
          left: 0,
          top: 0,
          display: "flex",
          width: 1000,
          height: 500,
          overflow: "hidden",
          "--panel-animation-duration": "2000ms",
        } as React.CSSProperties
      }
    >
      <div style={{ flex: 1 }} />
      <PreviewPanelShell mode="inline" open={open} defaultWidth={400}>
        <BrowserSurfaceSlot tabId="mid-slide-tab" visible className="h-full w-full" />
      </PreviewPanelShell>
    </div>
  );
  await using screen = await render(panelTree(false));
  await screen.rerender(panelTree(true));

  const slot = screen.container.querySelector<HTMLElement>(
    '[data-browser-surface-slot="mid-slide-tab"]',
  )!;
  const panel = slot.closest<HTMLElement>('[data-preview-panel-mode="inline"]')!;

  // Sample an intermediate frame while the CSS translate transition is still running.
  let transition: CSSTransition | undefined;
  await vi.waitFor(() => {
    transition = panel
      .getAnimations()
      .find(
        (animation): animation is CSSTransition =>
          animation instanceof CSSTransition &&
          animation.playState === "running" &&
          animation.transitionProperty === "translate",
      );
    expect(transition).toBeDefined();
  });

  // Step to an early frame and let one rAF tick run so a tracker that only checks
  // `transform` drops its loop; then step to a later frame and confirm tracking continues.
  transition!.currentTime = 100;
  await vi.waitFor(
    () => {
      const slotX = Math.round(slot.getBoundingClientRect().x);
      expect(slotX).toBeGreaterThan(601);
      expect(useBrowserSurfaceStore.getState().byTabId["mid-slide-tab"]?.rect?.x).toBe(slotX);
    },
    { interval: 16 },
  );

  transition!.currentTime = 1000;
  const laterX = Math.round(slot.getBoundingClientRect().x);
  expect(laterX).toBeGreaterThan(601);
  expect(laterX).toBeLessThan(900);
  await vi.waitFor(
    () => {
      const slotX = Math.round(slot.getBoundingClientRect().x);
      expect(slotX).toBeGreaterThan(601);
      expect(useBrowserSurfaceStore.getState().byTabId["mid-slide-tab"]?.rect?.x).toBe(slotX);
    },
    { timeout: 300, interval: 16 },
  );

  transition!.finish();
  await vi.waitFor(
    () => {
      const slotRect = slot.getBoundingClientRect();
      expect(Math.round(slotRect.x)).toBe(601);
      expect(useBrowserSurfaceStore.getState().byTabId["mid-slide-tab"]?.rect?.x).toBe(601);
    },
    { timeout: 1000 },
  );
});

it("ignores descendant transitions and leaves no frame loop running after a cancelled slide", async () => {
  using _width = stubGlobal("innerWidth", 1680);
  const rafSpy = vi.spyOn(window, "requestAnimationFrame");
  const panelTree = (open: boolean) => (
    <div
      data-panel-animations="true"
      style={
        {
          position: "fixed",
          left: 0,
          top: 0,
          display: "flex",
          width: 1000,
          height: 500,
          overflow: "hidden",
          "--panel-animation-duration": "120ms",
        } as React.CSSProperties
      }
    >
      <div style={{ flex: 1 }} />
      <PreviewPanelShell mode="inline" open={open} defaultWidth={400}>
        <BrowserSurfaceSlot tabId="cancel-slide-tab" visible className="h-full w-full">
          <div data-testid="unrelated-child" />
        </BrowserSurfaceSlot>
      </PreviewPanelShell>
    </div>
  );

  try {
    await using screen = await render(panelTree(true));
    const slot = screen.container.querySelector<HTMLElement>(
      '[data-browser-surface-slot="cancel-slide-tab"]',
    )!;
    const panel = slot.closest<HTMLElement>('[data-preview-panel-mode="inline"]')!;
    const child = screen.container.querySelector<HTMLElement>('[data-testid="unrelated-child"]')!;

    // Reverse the slide mid-flight and wait for it to settle.
    await screen.rerender(panelTree(false));
    await vi.waitFor(
      () => {
        const running = panel
          .getAnimations()
          .filter((animation) => animation.playState === "running");
        expect(running.length).toBe(0);
      },
      { timeout: 1000 },
    );

    // Confirm no tracking frame callback stays queued after the slide settles.
    let previousCalls = rafSpy.mock.calls.length;
    await vi.waitFor(() => {
      const currentCalls = rafSpy.mock.calls.length;
      const settled = currentCalls === previousCalls;
      previousCalls = currentCalls;
      expect(settled).toBe(true);
    });
    const callsAfterSettle = rafSpy.mock.calls.length;

    // A transition bubbling from an unrelated descendant must not start a tracking loop.
    child.dispatchEvent(
      new TransitionEvent("transitionrun", { propertyName: "opacity", bubbles: true }),
    );
    child.dispatchEvent(
      new TransitionEvent("transitionrun", { propertyName: "translate", bubbles: true }),
    );
    expect(rafSpy.mock.calls.length).toBe(callsAfterSettle);
  } finally {
    rafSpy.mockRestore();
  }
});

it("re-presents the browser rect when sidebar-inset padding-right shifts for the docked rail", async () => {
  // At 2400px, fractionCap (1680) < containerCap with rail open (1772), so maxWidth never changes.
  using _width = stubGlobal("innerWidth", 2400);
  await using screen = await render(
    <div
      data-slot="sidebar-inset"
      style={{
        position: "fixed",
        left: 0,
        top: 0,
        width: 2400,
        height: 500,
        paddingRight: 0,
        boxSizing: "border-box",
      }}
    >
      <div style={{ position: "relative", display: "flex", width: "100%", height: "100%" }}>
        <div style={{ flex: 1 }} />
        <PreviewPanelShell mode="inline" open defaultWidth={400}>
          <BrowserSurfaceSlot tabId="rail-tab" visible className="h-full w-full" />
        </PreviewPanelShell>
      </div>
    </div>,
  );

  const inset = screen.container.querySelector<HTMLElement>('[data-slot="sidebar-inset"]')!;
  const slot = screen.container.querySelector<HTMLElement>(
    '[data-browser-surface-slot="rail-tab"]',
  )!;

  await vi.waitFor(() => {
    const slotRect = slot.getBoundingClientRect();
    expect(useBrowserSurfaceStore.getState().byTabId["rail-tab"]?.rect?.x).toBe(
      Math.round(slotRect.x),
    );
  });

  const beforeX = Math.round(slot.getBoundingClientRect().x);
  // Wait for any mount-time transition layer to settle before shifting the rail.
  const panel = slot.closest<HTMLElement>('[data-preview-panel-mode="inline"]')!;
  await vi.waitFor(() => {
    expect(getComputedStyle(panel).willChange).not.toBe("transform");
  });
  inset.style.paddingRight = "268px";

  await vi.waitFor(
    () => {
      const slotRect = slot.getBoundingClientRect();
      expect(Math.round(slotRect.x)).toBe(beforeX - 268);
      expect(useBrowserSurfaceStore.getState().byTabId["rail-tab"]?.rect?.x).toBe(
        Math.round(slotRect.x),
      );
    },
    { timeout: 500 },
  );
});
