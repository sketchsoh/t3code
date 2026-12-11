import { type RefObject, useLayoutEffect } from "react";
import { observeResize } from "~/lib/observeResize";

const MORPH_EASING = "cubic-bezier(0.22, 1, 0.36, 1)";
const MORPH_DURATION_MS = 220;

function prefersReducedMotion(): boolean {
  return window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
}

/**
 * Glides the composer's height when its content grows or shrinks, multiline and back. The inner
 * surface keeps its natural height, so it is the target; the outer surface animates toward it with
 * the content pinned to the bottom, so the buttons stay put while rows unroll above them. A new
 * change mid-glide retargets from the current height instead of snapping.
 */
export function useComposerMultilineMorph(surfaceRef: RefObject<HTMLDivElement | null>): void {
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- observes the inner surface to glide the outer one before paint
  useLayoutEffect(() => {
    const outer = surfaceRef.current;
    const inner = outer?.querySelector<HTMLElement>('[data-chat-composer-surface="true"]');
    if (!outer || !inner) return;
    const body = inner.querySelector<HTMLElement>('[data-chat-composer-body="true"]');
    const overlay = outer.closest<HTMLElement>('[data-chat-composer-overlay="true"]');
    let innerRect = inner.getBoundingClientRect();
    let bodyWidth = body?.getBoundingClientRect().width ?? 0;
    let chrome = outer.getBoundingClientRect().height - innerRect.height;
    let glide: Animation | null = null;
    let fallback = 0;

    const release = () => {
      window.clearTimeout(fallback);
      glide?.cancel();
      glide = null;
      for (const property of ["display", "flex-direction", "justify-content", "clip-path"]) {
        outer.style.removeProperty(property);
      }
      for (const property of ["height", "display", "flex-direction", "justify-content"]) {
        overlay?.style.removeProperty(property);
      }
    };

    const stopObserving = observeResize(inner, () => {
      const next = inner.getBoundingClientRect();
      const previous = innerRect;
      innerRect = next;
      const nextBodyWidth = body?.getBoundingClientRect().width ?? 0;
      const reflowed = Math.abs(nextBodyWidth - bodyWidth) >= 1;
      bodyWidth = nextBodyWidth;
      if (Math.abs(next.width - previous.width) >= 1) {
        release();
        chrome = outer.getBoundingClientRect().height - next.height;
        return;
      }
      if (Math.abs(next.height - previous.height) < 1) return;
      if (prefersReducedMotion() || typeof outer.animate !== "function") return;
      // The resting-controls transition animates this surface itself; let it own the change.
      if (
        outer
          .getAnimations()
          .some((animation) => animation !== glide && animation.constructor === Animation)
      ) {
        return;
      }

      const from = glide ? outer.getBoundingClientRect().height : previous.height + chrome;
      const to = next.height + chrome;
      release();
      if (Math.abs(to - from) < 1) return;

      // The chat view sizes the timeline from this overlay; holding it at its final height turns
      // the glide into one update there instead of one per frame.
      if (overlay) {
        overlay.style.height = `${String(overlay.getBoundingClientRect().height)}px`;
        overlay.style.display = "flex";
        overlay.style.flexDirection = "column";
        overlay.style.justifyContent = "flex-end";
      }
      outer.style.display = "flex";
      outer.style.flexDirection = "column";
      outer.style.justifyContent = "flex-end";
      // Hide only rows above the moving top edge; the model dock and shadows below stay visible.
      outer.style.clipPath = "inset(-2px -100vw -100vh -100vw)";

      const timing = { duration: MORPH_DURATION_MS, easing: MORPH_EASING };
      const animation = outer.animate(
        [{ height: `${String(from)}px` }, { height: `${String(to)}px` }],
        timing,
      );
      glide = animation;
      // Multiline moves the editor to its own row; fade it in rather than slide it across.
      if (reflowed && body) body.animate([{ opacity: 0.15 }, { opacity: 1 }], timing);
      const finish = () => {
        if (glide === animation) release();
      };
      // A suspended timeline can leave `finished` pending with the overlay still pinned.
      fallback = window.setTimeout(finish, MORPH_DURATION_MS + 50);
      void animation.finished.catch(() => undefined).then(finish);
    });

    return () => {
      stopObserving();
      release();
    };
  }, [surfaceRef]);
}
