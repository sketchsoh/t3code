import { type RefObject, useLayoutEffect } from "react";
import { observeResize } from "~/lib/observeResize";

const GLIDE_EASING = "cubic-bezier(0.22, 1, 0.36, 1)";
const GLIDE_DURATION_MS = 180;
const MAX_GLIDE_PX = 220;

function prefersReducedMotion(view: Window): boolean {
  return view.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
}

/**
 * Compositor-only composer morph: on single<->multiline switches glides text horizontally and
 * footer controls into place; on subsequent line additions glides the top border via clip-path.
 */
export function useComposerMultilineMorph(surfaceRef: RefObject<HTMLDivElement | null>): void {
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- observes composer size to run compositor-only morphs
  useLayoutEffect(() => {
    const outer = surfaceRef.current;
    const inner = outer?.querySelector<HTMLElement>('[data-chat-composer-surface="true"]');
    if (!outer || !inner) return;
    const view = outer.ownerDocument.defaultView ?? window;
    const active: Animation[] = [];

    const cancelAll = () => {
      for (const anim of active) anim.cancel();
      active.length = 0;
    };

    const readState = () => {
      const innerRect = inner.getBoundingClientRect();
      const outerRect = outer.getBoundingClientRect();
      const body = outer.querySelector<HTMLElement>('[data-chat-composer-body="true"]');
      const bodyLeft = body ? body.getBoundingClientRect().left - innerRect.left : null;
      const multiline = inner.dataset.composerMultiline === "true";
      const radius = view.getComputedStyle(outer).borderRadius || "16.5px";
      const footerParts = new Map<Element, { left: number; top: number }>();
      const footerSel =
        '[data-chat-composer-footer="true"] > :not([data-chat-composer-actions]):not([data-question-navigation]), [data-chat-composer-actions="right"] > :not([data-question-navigation]):not([data-slot="popover-trigger"])';
      for (const el of outer.querySelectorAll(footerSel)) {
        const r = el.getBoundingClientRect();
        footerParts.set(el, { left: r.left - innerRect.left, top: r.top - innerRect.top });
      }
      return {
        width: innerRect.width,
        height: outerRect.height,
        bodyLeft,
        multiline,
        radius,
        footerParts,
      };
    };

    let prev = readState();

    const stopObserving = observeResize(inner, () => {
      cancelAll();
      const next = readState();
      const widthChanged = Math.abs(next.width - prev.width) >= 1;
      const modeChanged = next.multiline !== prev.multiline;
      const deltaH = next.height - prev.height;
      const bodyDx =
        prev.bodyLeft !== null && next.bodyLeft !== null ? prev.bodyLeft - next.bodyLeft : 0;
      const prevFooter = prev.footerParts;
      const fromRadius = prev.radius;
      prev = next;

      if (widthChanged || prefersReducedMotion(view)) return;
      const timing = { duration: GLIDE_DURATION_MS, easing: GLIDE_EASING };

      if (modeChanged) {
        if (Math.abs(bodyDx) >= 2 && Math.abs(bodyDx) <= 80) {
          const body = outer.querySelector<HTMLElement>('[data-chat-composer-body="true"]');
          if (body) {
            active.push(
              body.animate(
                [{ transform: `translateX(${String(bodyDx)}px)` }, { transform: "translateX(0)" }],
                timing,
              ),
            );
          }
        }
        for (const [el, rect] of next.footerParts) {
          const before = prevFooter.get(el);
          if (!before) continue;
          const dx = before.left - rect.left;
          const dy = before.top - rect.top;
          if ((Math.abs(dx) < 1 && Math.abs(dy) < 1) || Math.hypot(dx, dy) > 80) continue;
          active.push(
            el.animate(
              [
                { transform: `translate(${String(dx)}px, ${String(dy)}px)` },
                { transform: "translate(0, 0)" },
              ],
              timing,
            ),
          );
        }
        return;
      }

      // Subsequent line additions while multiline: smoothly unclip the newly added height without moving buttons.
      if (deltaH >= 2 && deltaH <= MAX_GLIDE_PX) {
        active.push(
          outer.animate(
            [
              { clipPath: `inset(${String(deltaH)}px 0 0 0 round ${fromRadius})` },
              { clipPath: `inset(0px 0 0 0 round ${next.radius})` },
            ],
            timing,
          ),
        );
      }
    });

    return () => {
      stopObserving();
      cancelAll();
    };
  }, [surfaceRef]);
}
