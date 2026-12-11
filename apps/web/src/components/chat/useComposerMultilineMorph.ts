import { type RefObject, useLayoutEffect } from "react";
import { observeResize } from "~/lib/observeResize";

const MORPH_EASING = "cubic-bezier(0.22, 1, 0.36, 1)";
const MORPH_DURATION_MS = 240;
// Past this the change is a send or a thread switch, not a reflow; a slide that long reads as parts flying in.
const MAX_SLIDE_PX = 72;
// What changes place when the composer goes multiline and back: the editor, attach, and the right
// cluster's children (not the cluster, whose transform would re-anchor the model dock).
const MOVING_PARTS =
  '[data-chat-composer-body="true"], [data-chat-composer-footer="true"] > :not([data-chat-composer-actions]), [data-chat-composer-actions="right"] > *';

function prefersReducedMotion(): boolean {
  return window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
}

function currentTranslate(element: Element): { x: number; y: number } {
  const [x = "0", y = "0"] = getComputedStyle(element).translate.split(" ");
  return { x: Number.parseFloat(x) || 0, y: Number.parseFloat(y) || 0 };
}

/**
 * When the composer changes height (multiline and back, a wrapped line, an attachment), its height
 * snaps but the editor and buttons slide from where they were to where they land. A change
 * mid-slide continues from the parts' current positions.
 */
export function useComposerMultilineMorph(surfaceRef: RefObject<HTMLDivElement | null>): void {
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- observes the composer's size to slide its parts before paint
  useLayoutEffect(() => {
    const outer = surfaceRef.current;
    const inner = outer?.querySelector<HTMLElement>('[data-chat-composer-surface="true"]');
    if (!outer || !inner) return;
    const running = new Map<Element, Animation>();
    let rects = new Map<Element, { left: number; top: number; width: number }>();
    let innerWidth = inner.getBoundingClientRect().width;

    // Relative to the surface's bottom-left, so the composer moving on the page (a thread switch,
    // a banner) is not mistaken for its parts moving inside it.
    const measure = () => {
      const origin = inner.getBoundingClientRect();
      const next = new Map<Element, { left: number; top: number; width: number }>();
      for (const part of outer.querySelectorAll(MOVING_PARTS)) {
        const rect = part.getBoundingClientRect();
        next.set(part, {
          left: rect.left - origin.left,
          top: rect.top - origin.bottom,
          width: rect.width,
        });
      }
      return next;
    };
    const cancelAll = () => {
      for (const animation of running.values()) animation.cancel();
      running.clear();
    };
    rects = measure();

    const stopObserving = observeResize(inner, () => {
      const width = inner.getBoundingClientRect().width;
      const resized = Math.abs(width - innerWidth) >= 1;
      innerWidth = width;
      const offsets = new Map<Element, { x: number; y: number }>();
      for (const part of running.keys()) offsets.set(part, currentTranslate(part));
      cancelAll();
      const previous = rects;
      rects = measure();
      if (resized || prefersReducedMotion()) return;
      // The resting-controls transition animates this surface itself; let it own the change.
      if (outer.getAnimations().some((animation) => animation.constructor === Animation)) return;

      const timing = { duration: MORPH_DURATION_MS, easing: MORPH_EASING };
      const slides = [...rects].flatMap(([part, rect]) => {
        const before = previous.get(part);
        if (!before) return [];
        const offset = offsets.get(part) ?? { x: 0, y: 0 };
        const dx = before.left + offset.x - rect.left;
        const dy = before.top + offset.y - rect.top;
        return [{ part, rect, before, dx, dy }];
      });
      if (slides.some(({ dx, dy }) => Math.hypot(dx, dy) > MAX_SLIDE_PX)) return;
      for (const { part, rect, before, dx, dy } of slides) {
        if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) continue;
        const reflowed = Math.abs(before.width - rect.width) >= 1;
        const animation = part.animate(
          [
            { translate: `${String(dx)}px ${String(dy)}px`, ...(reflowed && { opacity: 0.2 }) },
            { translate: "0 0", ...(reflowed && { opacity: 1 }) },
          ],
          timing,
        );
        running.set(part, animation);
        animation.addEventListener("finish", () => {
          if (running.get(part) === animation) running.delete(part);
        });
      }
    });

    return () => {
      stopObserving();
      cancelAll();
    };
  }, [surfaceRef]);
}
