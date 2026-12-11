import { type RefObject, useLayoutEffect } from "react";
import { observeResize } from "~/lib/observeResize";

const MORPH_EASING = "cubic-bezier(0.22, 1, 0.36, 1)";
const MORPH_DURATION_MS = 260;
// The pieces that change place when the composer grows or shrinks: the editor, attach, and the
// right cluster's children (not the cluster, whose transform would re-anchor the model dock).
const MOVING_PARTS =
  '[data-chat-composer-body], [data-chat-composer-footer] > :not([data-chat-composer-actions]), [data-chat-composer-actions="right"] > *';

type Geometry = { height: number; width: number; parts: Map<Element, DOMRect> };

function measure(surface: HTMLElement): Geometry {
  const rect = surface.getBoundingClientRect();
  const parts = new Map<Element, DOMRect>();
  for (const part of surface.querySelectorAll(MOVING_PARTS)) {
    parts.set(part, part.getBoundingClientRect());
  }
  return { height: rect.height, width: rect.width, parts };
}

function prefersReducedMotion(): boolean {
  return window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
}

/**
 * Glides the composer between heights, multiline and back: the surface grows or shrinks from its
 * old height while the editor and buttons slide from where they were. It runs from the resize
 * observer, before paint, so it follows whatever changed the layout (a newline, an attachment, a
 * theme's multiline rules).
 */
export function useComposerMultilineMorph(surfaceRef: RefObject<HTMLDivElement | null>): void {
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- observes the surface's size to run a FLIP morph before paint
  useLayoutEffect(() => {
    const surface = surfaceRef.current;
    if (!surface) return;
    let previous = measure(surface);
    let running: Animation[] = [];
    let unpinOverlay: (() => void) | null = null;

    const settle = () => {
      for (const animation of running) animation.cancel();
      running = [];
      unpinOverlay?.();
      unpinOverlay = null;
    };

    const stopObserving = observeResize(surface, () => {
      if (running.length > 0) return;
      const next = measure(surface);
      const from = previous;
      previous = next;
      if (Math.abs(next.width - from.width) >= 1 || Math.abs(next.height - from.height) < 1) return;
      if (prefersReducedMotion() || typeof surface.animate !== "function") return;
      // The resting-controls transition animates this surface itself; let it own the change.
      const othersAnimating = surface
        .getAnimations()
        .some((animation) => animation.constructor === Animation);
      if (othersAnimating) return;

      // The chat view sizes the timeline from this overlay; holding it at its final height turns
      // the morph into one update there instead of one per frame.
      const overlay = surface.closest<HTMLElement>('[data-chat-composer-overlay="true"]');
      if (overlay) {
        const overlayHeight = overlay.getBoundingClientRect().height;
        overlay.style.height = `${String(overlayHeight)}px`;
        overlay.style.display = "flex";
        overlay.style.flexDirection = "column";
        overlay.style.justifyContent = "flex-end";
        unpinOverlay = () => {
          for (const property of ["height", "display", "flex-direction", "justify-content"]) {
            overlay.style.removeProperty(property);
          }
        };
      }

      const timing = { duration: MORPH_DURATION_MS, easing: MORPH_EASING };
      const animations = [
        surface.animate(
          [{ height: `${String(from.height)}px` }, { height: `${String(next.height)}px` }],
          timing,
        ),
      ];
      for (const [part, rect] of next.parts) {
        const before = from.parts.get(part);
        if (!before) continue;
        const dx = before.left - rect.left;
        const dy = before.top - rect.top;
        if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) continue;
        animations.push(
          part.animate(
            [{ translate: `${String(dx)}px ${String(dy)}px` }, { translate: "0 0" }],
            timing,
          ),
        );
      }
      running = animations;
      const finish = () => {
        if (running !== animations) return;
        window.clearTimeout(fallback);
        settle();
        previous = measure(surface);
      };
      // A suspended timeline can leave `finished` pending with the overlay still pinned.
      const fallback = window.setTimeout(finish, MORPH_DURATION_MS + 50);
      void animations[0]?.finished.catch(() => undefined).then(finish);
    });

    return () => {
      stopObserving();
      settle();
    };
  }, [surfaceRef]);
}
