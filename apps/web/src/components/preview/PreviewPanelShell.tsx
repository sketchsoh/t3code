import { useGT } from "gt-react";
import {
  type CSSProperties,
  type FocusEvent,
  type MouseEventHandler,
  type ReactNode,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import {
  type PreviewPanelInlineSize,
  usePreviewPanelInlineSize,
} from "~/hooks/usePreviewPanelInlineSize";
import { RESIZABLE_WIDTH_PROPERTY } from "~/hooks/useResizableWidth";
import { isHTMLElementOfAnyWindow } from "../../lib/ownerWindow";
import { canReturnFocusTo, workspaceAreaProps } from "../../lib/workspaceFocus";
import { usePanelAnimationSettings } from "../../panelAnimations";
import { cn } from "~/lib/utils";

import { RightPanelResizeHandle } from "./RightPanelResizeHandle";

export type PreviewPanelMode = "inline" | "sheet" | "sidebar" | "embedded";

interface PreviewPanelShellProps {
  workspaceArea?: boolean;
  workspaceFocusKey?: string;
  workspaceLabel?: string;
  mode: PreviewPanelMode;
  maximized?: boolean;
  inlineSize?: PreviewPanelInlineSize;
  open?: boolean;
  /** Resolve the return target after unmount, when controls hidden by the panel are visible again. */
  restoreFocusOnUnmount?: (origin: HTMLElement | null) => HTMLElement | null;
  /** Use a distinct key per surface to keep remembered widths independent. */
  widthStorageKey?: string;
  defaultWidth?: number;
  onMouseDown?: MouseEventHandler<HTMLDivElement>;
  onMouseUp?: MouseEventHandler<HTMLDivElement>;
  children: ReactNode;
}

export function PreviewPanelShell(props: PreviewPanelShellProps) {
  if (props.inlineSize) {
    return <PreviewPanelShellFrame {...props} inlineSize={props.inlineSize} />;
  }

  return <ResizablePreviewPanelShell {...props} />;
}

function ResizablePreviewPanelShell(props: PreviewPanelShellProps) {
  const inlineSize = usePreviewPanelInlineSize({
    enabled: props.mode === "inline" && !props.maximized,
    widthStorageKey: props.widthStorageKey,
    defaultWidth: props.defaultWidth,
  });
  return <PreviewPanelShellFrame {...props} inlineSize={inlineSize} />;
}

// Prefers the element focus entered the panel from, falling back to the panel toggle.
function returnFocus(host: HTMLElement, origin: HTMLElement | null) {
  const { ownerDocument } = host;
  // focus() is a no-op on a disabled origin, so activeElement says whether it took.
  if (origin?.isConnected && !host.contains(origin) && canReturnFocusTo(origin)) {
    origin.focus({ preventScroll: true });
    if (ownerDocument.activeElement === origin) return true;
  }
  const toggle = ownerDocument.querySelector<HTMLButtonElement>("[data-right-panel-toggle]");
  toggle?.focus();
  return toggle !== null && ownerDocument.activeElement === toggle;
}

// A pointer press on the toggle takes focus from the panel before its click closes it, and
// unmounting the panel moves the toggle, which drops that focus to the body.
function holdsPanelFocus(host: HTMLElement, pressedToggle: HTMLElement | null) {
  const { activeElement, body } = host.ownerDocument;
  return (
    host.contains(activeElement) ||
    (pressedToggle !== null && (activeElement === pressedToggle || activeElement === body))
  );
}

function PreviewPanelShellFrame(
  props: PreviewPanelShellProps & { inlineSize: PreviewPanelInlineSize },
) {
  const gt = useGT();
  const panelArea = workspaceAreaProps("panel", 4, props.workspaceLabel ?? gt`Workspace panel`);
  const isInline = props.mode === "inline";
  const collapsible = isInline && props.open !== undefined;
  const restoreFocusOnUnmount = props.restoreFocusOnUnmount ?? collapsible;
  const open = props.open ?? true;
  const maximized = props.maximized ?? false;
  const { active: panelAnimationsActive, durationMs: panelAnimationDurationMs } =
    usePanelAnimationSettings();
  const hostRef = useRef<HTMLDivElement | null>(null);
  const spacerRef = useRef<HTMLDivElement | null>(null);
  const returnedFocus = useRef(false);
  const focusOrigin = useRef<HTMLElement | null>(null);
  const lastBlurred = useRef<EventTarget | null>(null);
  const pressedToggle = useRef<HTMLElement | null>(null);
  const { width, handlers, observeRow } = props.inlineSize;
  // Width animates only for an open or close. Any other width change disables
  // the transition in the same commit that changes the width, so the browser
  // never starts one; the next open or close re-enables it in its own commit,
  // so nothing waits for a paint.
  const [widthTransition, setWidthTransition] = useState(() => ({
    open,
    width,
    maximized,
    enabled: true,
  }));
  if (
    widthTransition.open !== open ||
    widthTransition.width !== width ||
    widthTransition.maximized !== maximized
  ) {
    setWidthTransition({
      open,
      width,
      maximized,
      enabled: widthTransition.open !== open,
    });
  }
  const suppressWidthTransition = collapsible && !widthTransition.enabled;
  const attachHost = (host: HTMLDivElement) => {
    hostRef.current = host;
    const stopObservingRow = observeRow(host);
    return () => {
      hostRef.current = null;
      stopObservingRow();
    };
  };
  // React focus events, unlike a listener added in attachHost, also see content that focuses
  // itself while mounting (a terminal does, from a ref that attaches before the host's).
  // Focus moving within the panel, portalled menus included, first blurs an element of it.
  const rememberFocusOrigin = (event: FocusEvent<HTMLDivElement>) => {
    const from = event.relatedTarget;
    if (from === null || from === lastBlurred.current) return;
    focusOrigin.current = isHTMLElementOfAnyWindow(from) ? from : null;
  };
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- on unmount, returns DOM focus to where it came from if removal dropped it on the body
  useLayoutEffect(() => {
    const host = hostRef.current;
    if (!host || !restoreFocusOnUnmount) return;
    return () => {
      const heldFocus = holdsPanelFocus(host, pressedToggle.current);
      if (!heldFocus && !returnedFocus.current) return;
      const toggle = heldFocus ? pressedToggle.current : null;
      const origin = focusOrigin.current;
      // Unmount moves the toggle; restore focus at its committed location if removal sent focus to body.
      queueMicrotask(() => {
        const active = host.ownerDocument.activeElement;
        if (active === host.ownerDocument.body || (toggle !== null && active === toggle)) {
          returnFocus(
            host,
            typeof restoreFocusOnUnmount === "function" ? restoreFocusOnUnmount(origin) : origin,
          );
        }
      });
    };
  }, [restoreFocusOnUnmount, hostRef]);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- moves focus out of the host and sets inert on it before a collapse paints
  useLayoutEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const collapsed = collapsible && !open;
    if (!collapsed) returnedFocus.current = false;
    // Move focus before making its current owner inert, while the toggle is reachable.
    if (collapsed && holdsPanelFocus(host, pressedToggle.current)) {
      returnedFocus.current = returnFocus(host, focusOrigin.current);
    }
    // An origin and a press belong to one open; the next one records its own.
    if (collapsed) {
      focusOrigin.current = null;
      pressedToggle.current = null;
    }
    host.toggleAttribute("inert", collapsed);
  }, [collapsible, open, hostRef]);
  const [hiddenAfterClose, setHiddenAfterClose] = useState(!open);
  const [prevOpen, setPrevOpen] = useState(open);
  const [isTransitioning, setIsTransitioning] = useState(
    () => collapsible && open && panelAnimationsActive && panelAnimationDurationMs > 0,
  );
  if (prevOpen !== open) {
    setPrevOpen(open);
    if (open && hiddenAfterClose) setHiddenAfterClose(false);
    setIsTransitioning(collapsible && panelAnimationsActive && panelAnimationDurationMs > 0);
  }
  if (open && hiddenAfterClose) setHiddenAfterClose(false);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- clears will-change after open/close transitions and hides the offscreen panel layer after its exit slide finishes
  useLayoutEffect(() => {
    if (!collapsible) return;
    if (open) {
      if (!isTransitioning) return;
      if (!panelAnimationsActive || panelAnimationDurationMs <= 0 || suppressWidthTransition) {
        const frame = window.requestAnimationFrame(() => setIsTransitioning(false));
        return () => window.cancelAnimationFrame(frame);
      }
      const timer = window.setTimeout(() => setIsTransitioning(false), panelAnimationDurationMs);
      return () => window.clearTimeout(timer);
    }
    if (hiddenAfterClose && !isTransitioning) return;
    if (!panelAnimationsActive || panelAnimationDurationMs <= 0 || suppressWidthTransition) {
      const frame = window.requestAnimationFrame(() => {
        setHiddenAfterClose(true);
        setIsTransitioning(false);
      });
      return () => window.cancelAnimationFrame(frame);
    }
    const timer = window.setTimeout(() => {
      setHiddenAfterClose(true);
      setIsTransitioning(false);
    }, panelAnimationDurationMs);
    return () => window.clearTimeout(timer);
  }, [
    collapsible,
    open,
    hiddenAfterClose,
    isTransitioning,
    panelAnimationsActive,
    panelAnimationDurationMs,
    suppressWidthTransition,
  ]);

  const syncSpacerWidth = () => {
    const host = hostRef.current;
    const spacerEl = spacerRef.current;
    if (!host || !spacerEl || !open) return;
    const liveWidth = host.style.getPropertyValue(RESIZABLE_WIDTH_PROPERTY);
    if (liveWidth) spacerEl.style.width = liveWidth;
  };
  const syncedHandlers = {
    ...handlers,
    onPointerMove: (event: Parameters<typeof handlers.onPointerMove>[0]) => {
      handlers.onPointerMove(event);
      syncSpacerWidth();
    },
    onPointerUp: (event: Parameters<typeof handlers.onPointerUp>[0]) => {
      handlers.onPointerUp(event);
      syncSpacerWidth();
    },
    onPointerCancel: (event: Parameters<typeof handlers.onPointerCancel>[0]) => {
      handlers.onPointerCancel(event);
      syncSpacerWidth();
    },
  };

  const decoupledSlide = collapsible && !maximized;
  const spacer = decoupledSlide ? (
    <div
      ref={spacerRef}
      aria-hidden
      data-preview-panel-spacer=""
      className={cn(
        "pointer-events-none shrink-0",
        "[[data-panel-animations=true]_&]:transition-[width] [[data-panel-animations=true]_&]:duration-(--panel-animation-duration) [[data-panel-animations=true]_&]:ease-out",
        open && "[[data-panel-animations=true]_&]:starting:w-0!",
      )}
      style={{
        width: open ? `${width}px` : "0px",
        transitionDuration: suppressWidthTransition ? "0ms" : undefined,
      }}
    />
  ) : null;

  return (
    <>
      {spacer}
      <div
        ref={attachHost}
        onFocus={rememberFocusOrigin}
        onBlur={(event) => {
          lastBlurred.current = event.target;
          const to = event.relatedTarget;
          // :active is set by the press itself, so keyboard focus on the toggle keeps it.
          pressedToggle.current =
            isHTMLElementOfAnyWindow(to) && to.matches("[data-right-panel-toggle]:active")
              ? to
              : null;
        }}
        {...(props.workspaceArea ? panelArea : {})}
        data-workspace-focus-key={props.workspaceFocusKey}
        data-workspace-unavailable={collapsible && !open ? "true" : undefined}
        onMouseDown={props.onMouseDown}
        onMouseUp={props.onMouseUp}
        className={cn(
          "flex h-full min-h-0 min-w-0 flex-col self-stretch bg-background",
          !decoupledSlide && "max-w-full",
          isInline
            ? maximized
              ? // Maximizing meets the sidebar border or window edge; omit the duplicate border.
                "relative flex-1"
              : decoupledSlide
                ? "absolute inset-y-0 right-0 z-20 border-l border-border"
                : "relative shrink-0 border-l border-border"
            : "relative w-full",
          decoupledSlide &&
            "[[data-panel-animations=true]_&]:transition-transform [[data-panel-animations=true]_&]:duration-(--panel-animation-duration) [[data-panel-animations=true]_&]:ease-out",
          decoupledSlide &&
            isTransitioning &&
            "[[data-panel-animations=true]_&]:will-change-transform",
          decoupledSlide &&
            open &&
            "translate-x-0 [[data-panel-animations=true]_&]:starting:translate-x-full",
          decoupledSlide && !open && "pointer-events-none translate-x-full",
          decoupledSlide && !open && hiddenAfterClose && "invisible",
        )}
        style={
          isInline
            ? ({
                [RESIZABLE_WIDTH_PROPERTY]: `${width}px`,
                width: maximized ? "100%" : `var(${RESIZABLE_WIDTH_PROPERTY})`,
                transitionDuration: suppressWidthTransition ? "0ms" : undefined,
              } as CSSProperties)
            : undefined
        }
        data-preview-panel-mode={props.mode}
        data-preview-panel-maximized={maximized ? "true" : "false"}
      >
        {isInline && !maximized ? <RightPanelResizeHandle handlers={syncedHandlers} /> : null}
        <div
          className={cn(
            "h-full min-h-0 w-full [contain:layout_style_paint]",
            collapsible && "overflow-clip",
            collapsible && !maximized && "flex justify-end [--resizable-width:inherit]",
          )}
        >
          <div
            className={cn(
              "flex h-full min-h-0 min-w-0 flex-col",
              collapsible && !maximized && "shrink-0 [--resizable-width:inherit]",
            )}
            style={
              collapsible && !maximized
                ? { width: `calc(var(${RESIZABLE_WIDTH_PROPERTY}) - 1px)` }
                : undefined
            }
          >
            {props.children}
          </div>
        </div>
      </div>
    </>
  );
}
