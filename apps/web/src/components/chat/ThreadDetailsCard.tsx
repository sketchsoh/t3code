import { useMediaQuery } from "../../hooks/useMediaQuery";
import { useGT } from "gt-react";
import { workspaceAreaProps } from "../../lib/workspaceFocus";
import {
  useLayoutEffect,
  useRef,
  useState,
  type MouseEventHandler,
  type ReactNode,
  type RefObject,
} from "react";
import type { ScopedThreadRef } from "@t3tools/contracts";
import {
  DEFAULT_DETAILS_RAIL_WIDTH,
  MAX_DETAILS_RAIL_WIDTH,
  MIN_DETAILS_RAIL_WIDTH,
  setForkRailDockable,
  updateForkSettings,
  useForkSettings,
} from "../../fork/forkSettings";
import { ScrollArea } from "../ui/scroll-area";
import { cn } from "../../lib/utils";
import { Popover, PopoverPopup, PopoverCreateHandle } from "../ui/popover";
import {
  selectThreadPanelOpen,
  selectThreadRightPanelState,
  useRightPanelStore,
} from "../../rightPanelStore";
import { useChatCanvas } from "./ChatCanvasContext";
import {
  THREAD_DETAILS_CARD_GAP,
  resolveThreadDetailsCardDensity,
} from "./threadDetailsCardLayout";
import { observeResize } from "../../lib/observeResize";
import { requestWorkspaceFocus } from "../../lib/workspaceFocus";
import { useOwnerWindow } from "../../lib/ownerWindow";

// Environment and workspace stay visible at compact density so they remain reachable by scrolling
// without pushing previously compact cards into essential density.
function compactRetainedWorkspaceHeight(element: HTMLElement) {
  const ignoredUnits = new Set<HTMLElement>();
  let total = 0;
  for (const block of element.querySelectorAll<HTMLElement>(
    "[data-thread-details-block-id='environment'], [data-thread-details-block-id='workspace']",
  )) {
    const unit = block.closest<HTMLElement>("[data-thread-details-unit]");
    if (unit && ignoredUnits.has(unit)) continue;
    const hasOtherVisibleBlock =
      unit !== null &&
      Array.from(unit.querySelectorAll<HTMLElement>("[data-thread-details-block-id]")).some(
        (candidate) =>
          candidate.dataset.threadDetailsBlockId !== "environment" &&
          candidate.dataset.threadDetailsBlockId !== "workspace" &&
          candidate.offsetHeight > 0,
      );
    if (unit && !hasOtherVisibleBlock) {
      ignoredUnits.add(unit);
      total += unit.offsetHeight;
    } else {
      total += block.offsetHeight;
    }
  }
  return total;
}

export function ThreadDetailsCard({
  threadRef,
  anchor,
  handle,
  contentKey,
  onContextMenu,
  children,
}: {
  threadRef: ScopedThreadRef;
  anchor: RefObject<Element | null>;
  handle: ReturnType<typeof PopoverCreateHandle>;
  /** Changes when the set of rendered items changes, so cached heights are measured again. */
  contentKey: string;
  onContextMenu?: MouseEventHandler<HTMLDivElement>;
  children: (density: "full" | "compact" | "essential") => ReactNode;
}) {
  const gt = useGT();
  const ownerWindow = useOwnerWindow();
  const ownerDocument = ownerWindow.document;
  const detailsArea = workspaceAreaProps("details", 3, gt`Thread details`);
  const canvas = useChatCanvas();
  const preferredPlacement = canvas?.preferredDetailsCard ?? null;
  const placement = canvas?.detailsCardPlacement ?? null;
  const mode = placement ? "inline" : "popover";
  const topInset = canvas?.detailsCardTopInset ?? 0;
  const inlineOpen = useRightPanelStore((state) =>
    selectThreadPanelOpen(state.threadPanelVisibilityByThreadKey, threadRef, "inline"),
  );
  const rightPanelOpen = useRightPanelStore(
    (state) => selectThreadRightPanelState(state.byThreadKey, threadRef).isOpen,
  );
  const popoverOpen = useRightPanelStore((state) =>
    selectThreadPanelOpen(state.threadPanelVisibilityByThreadKey, threadRef, "popover"),
  );
  const measurementKey = `${threadRef.environmentId}:${threadRef.threadId}:${preferredPlacement?.width ?? "popup"}:${contentKey}`;
  const [measurements, setMeasurements] = useState({
    key: measurementKey,
    heights: { full: 0, compact: 0 },
  });
  const contentHeights =
    measurements.key === measurementKey ? measurements.heights : { full: 0, compact: 0 };
  const height = placement?.height ?? Math.max(0, (canvas?.container.height ?? 0) - 52);
  const density = resolveThreadDetailsCardDensity(height, contentHeights);
  const measureDetailsCard = canvas?.measureDetailsCard;
  const cardWidth = preferredPlacement?.width;
  // The mode derives from canvas measurements, the preview frame and the
  // inline flag, which live in three stores, so no single write site sees the
  // card leave popover mode. A flag left set would reopen the popover unasked
  // when the card returns to popover mode, so an open popover moves to inline; a card
  // opened as a popover before it measured can turn out to fit beside a preview.
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- moves the open flag in the right panel store from popover to inline when the derived mode turns inline
  useLayoutEffect(() => {
    if (mode !== "inline" || !popoverOpen) return;
    const panels = useRightPanelStore.getState();
    panels.setThreadPanelOpen(threadRef, "popover", false);
    panels.setThreadPanelOpen(threadRef, "inline", true);
  }, [mode, popoverOpen, threadRef]);
  const [contentElement, setContentElement] = useState<HTMLDivElement | null>(null);
  const { environmentId, threadId } = threadRef;
  // Re-measures when the density or measurement key changes, so each density's
  // height is measured once it renders.
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- measures the card's DOM height via ResizeObserver and reports it to the canvas
  useLayoutEffect(() => {
    const element = contentElement;
    if (!element || density === "essential") return;
    const measure = () => {
      const frame = element.closest<HTMLElement>("[data-thread-details-card]");
      const next = element.offsetHeight + (frame ? frame.offsetHeight - frame.clientHeight : 0);
      // PR and issue lists, servers, repositories, tasks, lineage, side chats and automations scroll as they grow.
      // Counting them toward density would hide the section and workspace controls when the user asks to see more.
      const lists = element.querySelectorAll<HTMLElement>(
        "[data-thread-relationships-panel], [data-thread-side-chats-panel], [data-thread-details-pr-list], [data-thread-details-issue-list], [data-thread-automations-panel], [data-thread-details-server-overflow], [data-thread-details-repository-overflow], [data-thread-details-task-list]",
      );
      const fittingHeight = Math.max(
        0,
        next -
          Array.from(lists).reduce((sum, list) => sum + list.offsetHeight, 0) -
          (density === "compact" ? compactRetainedWorkspaceHeight(element) : 0),
      );
      setMeasurements((current) => {
        const heights = current.key === measurementKey ? current.heights : { full: 0, compact: 0 };
        return current.key === measurementKey && heights[density] === fittingHeight
          ? current
          : { key: measurementKey, heights: { ...heights, [density]: fittingHeight } };
      });
      // Only the laid-out DOM knows the full card height, and the canvas keeps preview
      // frames clear of it, so it is reported from this measure effect.
      if (density === "full" && cardWidth !== undefined) {
        measureDetailsCard?.({
          threadRef: { environmentId, threadId },
          width: cardWidth,
          fullContentHeight: next,
        });
      }
    };
    measure();
    return observeResize(element, measure);
  }, [
    contentElement,
    density,
    measurementKey,
    cardWidth,
    measureDetailsCard,
    environmentId,
    threadId,
  ]);
  const { dockedDetailsRail, detailsRailWidth, detailsRailOpen } = useForkSettings();
  const isWideViewport = useMediaQuery("(min-width: 1680px)");
  const railDockable = Boolean(
    dockedDetailsRail && (placement || isWideViewport) && (!rightPanelOpen || isWideViewport),
  );
  const showDockedRail = railDockable && detailsRailOpen;

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- publishes rail availability so the header toggle drives the docked rail
  useLayoutEffect(() => {
    setForkRailDockable(ownerDocument, railDockable);
    return () => setForkRailDockable(ownerDocument, false);
  }, [ownerDocument, railDockable]);

  // The rail slides in and out with T3's panel animation setting when it opens or closes while it can
  // dock (toggle or right panel), never on mount, so switching threads does not replay it.
  // Closing keeps it mounted until the slide ends.
  const [closingRail, setClosingRail] = useState(false);
  const previousShowDockedRailRef = useRef(showDockedRail);
  const [railTransition, setRailTransition] = useState<{ id: number; opening: boolean } | null>(
    null,
  );
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- reads DOM panel animation flag and reduced-motion preference when docked rail visibility changes
  useLayoutEffect(() => {
    if (previousShowDockedRailRef.current === showDockedRail) return;
    previousShowDockedRailRef.current = showDockedRail;
    const animated =
      typeof window !== "undefined" &&
      ownerDocument
        .querySelector("[data-panel-animations]")
        ?.getAttribute("data-panel-animations") === "true" &&
      !ownerWindow.matchMedia("(prefers-reduced-motion: reduce)").matches;
    setRailTransition((current) =>
      animated ? { id: (current?.id ?? 0) + 1, opening: showDockedRail } : null,
    );
    setClosingRail(animated && !showDockedRail);
  }, [ownerDocument, ownerWindow, showDockedRail]);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- flags the root so CSS runs the enter or exit slide on T3's panel animation clock, then ends the exit
  useLayoutEffect(() => {
    if (!railTransition) return;
    const root = ownerDocument.documentElement;
    const host = ownerDocument.querySelector<HTMLElement>("[data-panel-animations]");
    const durationMs =
      Number.parseFloat(
        host
          ? ownerWindow.getComputedStyle(host).getPropertyValue("--panel-animation-duration")
          : "",
      ) || 200;
    const flag = railTransition.opening ? "data-fork-rail-opening" : "data-fork-rail-closing";
    root.setAttribute(flag, "true");
    const timer = ownerWindow.setTimeout(() => {
      root.removeAttribute(flag);
      setClosingRail(false);
    }, durationMs);
    return () => {
      ownerWindow.clearTimeout(timer);
      root.removeAttribute(flag);
    };
  }, [ownerWindow, ownerDocument, railTransition]);
  const renderDockedRail = showDockedRail || closingRail;

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- syncs root CSS dataset and rail width so workspace reserves space beside the docked rail
  useLayoutEffect(() => {
    const root = ownerDocument.documentElement;
    if (renderDockedRail) {
      root.setAttribute("data-fork-rail-active", "true");
      root.style.setProperty("--fork-rail-width", `${detailsRailWidth}px`);
    } else {
      root.removeAttribute("data-fork-rail-active");
      root.style.removeProperty("--fork-rail-width");
    }
    return () => {
      root.removeAttribute("data-fork-rail-active");
      root.style.removeProperty("--fork-rail-width");
    };
  }, [ownerDocument, renderDockedRail, detailsRailWidth]);

  const resizeAbortControllerRef = useRef<AbortController | null>(null);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- cleans up active rail resize listeners and root attribute on unmount
  useLayoutEffect(() => {
    return () => {
      resizeAbortControllerRef.current?.abort();
      resizeAbortControllerRef.current = null;
      ownerDocument.documentElement.removeAttribute("data-fork-rail-resizing");
    };
  }, [ownerDocument]);

  const startRailResize = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    event.preventDefault();
    resizeAbortControllerRef.current?.abort();
    const controller = new AbortController();
    resizeAbortControllerRef.current = controller;
    const target = event.currentTarget;
    target.setPointerCapture(event.pointerId);
    const startX = event.clientX;
    const startWidth = detailsRailWidth;
    let latestWidth = startWidth;
    ownerDocument.documentElement.setAttribute("data-fork-rail-resizing", "true");

    const onMove = (moveEvent: PointerEvent) => {
      const next = Math.max(
        MIN_DETAILS_RAIL_WIDTH,
        Math.min(MAX_DETAILS_RAIL_WIDTH, Math.round(startWidth + (startX - moveEvent.clientX))),
      );
      if (next !== latestWidth) {
        latestWidth = next;
        ownerDocument.documentElement.style.setProperty("--fork-rail-width", `${next}px`);
      }
    };
    const onUp = () => {
      controller.abort();
      if (resizeAbortControllerRef.current === controller) {
        resizeAbortControllerRef.current = null;
      }
      ownerDocument.documentElement.removeAttribute("data-fork-rail-resizing");
      if (latestWidth !== detailsRailWidth) {
        updateForkSettings({ detailsRailWidth: latestWidth });
      }
    };
    target.addEventListener("pointermove", onMove, { signal: controller.signal });
    target.addEventListener("pointerup", onUp, { signal: controller.signal });
    target.addEventListener("pointercancel", onUp, { signal: controller.signal });
  };

  const card = (
    <div
      className={cn(
        "dropdown-glass isolate contain-paint grid max-h-full grid-rows-[minmax(0,1fr)] overflow-hidden rounded-2xl",
        mode === "popover" &&
          "max-h-[min(calc(100dvh-6.5rem),calc(var(--available-height,100dvh)-1rem))]",
      )}
      style={!renderDockedRail && placement ? { maxHeight: height } : undefined}
      onContextMenu={onContextMenu}
      data-thread-details-card
    >
      <ScrollArea scrollFade className="min-h-0">
        <div ref={setContentElement}>{children(renderDockedRail ? "full" : density)}</div>
      </ScrollArea>
    </div>
  );
  return (
    <Popover
      handle={handle}
      open={mode === "popover" && !railDockable && popoverOpen}
      onOpenChange={(open, details) => {
        // Escape during a block drag cancels the drag, which listens on the document.
        if (
          !open &&
          details.reason === "escape-key" &&
          details.event.target instanceof Element &&
          details.event.target.closest("[aria-roledescription='sortable'][aria-pressed='true']")
        ) {
          details.cancel();
          details.allowPropagation();
          return;
        }
        const target =
          details.reason === "focus-out"
            ? (details.event as FocusEvent).relatedTarget
            : details.reason === "outside-press"
              ? details.event.target
              : null;
        if (!open && target instanceof Element && target.closest("[data-thread-find-bar]")) {
          details.cancel();
          return;
        }
        useRightPanelStore.getState().setThreadPanelOpen(threadRef, "popover", open);
      }}
    >
      {renderDockedRail || (placement && !dockedDetailsRail && inlineOpen) ? (
        <aside
          {...detailsArea}
          data-workspace-focus-key={`details:${threadRef.environmentId}:${threadRef.threadId}`}
          // Skip the return transition to avoid overlapping the rising preview.
          className={cn(
            renderDockedRail ? "fixed inset-y-0 right-0 z-25" : "absolute z-20",
            !renderDockedRail &&
              topInset > 0 &&
              "transition-[top] duration-150 ease-out motion-reduce:transition-none",
          )}
          style={
            renderDockedRail
              ? undefined
              : placement
                ? {
                    right: placement.right,
                    top: placement.y,
                    width: placement.width,
                    maxHeight: height,
                  }
                : undefined
          }
          data-density={density}
          data-thread-details-panel="inline"
        >
          {renderDockedRail ? (
            <div
              role="separator"
              aria-orientation="vertical"
              aria-label={gt`Resize thread details rail`}
              data-fork-rail-resizer="true"
              onPointerDown={startRailResize}
              onDoubleClick={() =>
                updateForkSettings({ detailsRailWidth: DEFAULT_DETAILS_RAIL_WIDTH })
              }
            />
          ) : null}
          {card}
        </aside>
      ) : null}
      {/* Rendered in both modes: base-ui keeps a popup that unmounts mid-open
          mounted, because its exit animation never finishes. Staying in the tree
          lets it close cleanly when the card switches inline. */}
      <PopoverPopup
        {...(mode === "popover" ? detailsArea : {})}
        role="dialog"
        data-workspace-focus-key={`details:${threadRef.environmentId}:${threadRef.threadId}`}
        initialFocus={() => {
          requestWorkspaceFocus({ area: "details" }, ownerDocument);
          return false;
        }}
        anchor={anchor}
        align="end"
        // Account for the find panel's 8px card padding.
        alignOffset={THREAD_DETAILS_CARD_GAP - 8}
        collisionAvoidance={{ side: "shift", align: "shift", fallbackAxisSide: "none" }}
        side="bottom"
        sideOffset={topInset}
        variant="panel"
        padding="none"
      >
        {mode === "popover" ? (
          <div data-density={density} data-thread-details-panel="popover">
            {card}
          </div>
        ) : null}
      </PopoverPopup>
    </Popover>
  );
}
