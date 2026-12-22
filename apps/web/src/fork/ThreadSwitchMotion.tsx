import { useLayoutEffect, useRef } from "react";

import { useMediaQuery } from "../hooks/useMediaQuery";
import { useClientSettings } from "../hooks/useSettings";

/** A whole page needs longer than a panel edge to read as motion; 75 ms becomes 180 ms. */
const PAGE_DURATION_SCALE = 2.4;

/**
 * Settles the messages and title into place when the chat shows another thread. Sits beside the
 * timeline, and leaves the composer still. Follows T3 Code's panel animation speed setting, read
 * directly because `usePanelAnimationSettings` reports off for the first frames of a navigation.
 */
export function ThreadSwitchMotion({
  threadKey,
  ready,
}: {
  readonly threadKey: string;
  /** False while the messages load, so the motion waits for something to show. */
  readonly ready: boolean;
}) {
  const markerRef = useRef<HTMLSpanElement>(null);
  const shownKeyRef = useRef<string | null>(null);
  const durationMs = useClientSettings((settings) => settings.panelAnimationDurationMs);
  const reducedMotion = useMediaQuery("(prefers-reduced-motion: reduce)");
  const duration = reducedMotion ? 0 : durationMs * PAGE_DURATION_SCALE;

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Starts a browser animation on the committed thread before it paints.
  useLayoutEffect(() => {
    const marker = markerRef.current;
    if (!ready || marker === null || shownKeyRef.current === threadKey) return;
    shownKeyRef.current = threadKey;
    if (duration <= 0) return;
    const timeline = [...(marker.parentElement?.children ?? [])].filter(
      (element) => element !== marker && !element.classList.contains("sr-only"),
    );
    const title = marker.closest("[data-chat-column]")?.querySelector("header h2");
    const timing = { duration, easing: "cubic-bezier(0.25, 1, 0.5, 1)" };
    for (const element of timeline) {
      element.animate(
        [
          { opacity: 0, transform: "translateY(8px)" },
          { opacity: 1, transform: "translateY(0)" },
        ],
        timing,
      );
    }
    title?.animate([{ opacity: 0 }, { opacity: 1 }], timing);
  }, [threadKey, ready, duration]);

  return <span ref={markerRef} hidden data-thread-switch-motion="" />;
}
