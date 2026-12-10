import { type RefObject, useLayoutEffect, useRef } from "react";

const MORPH_EASING = "cubic-bezier(0.22, 1, 0.36, 1)";
const MORPH_DURATION_MS = 180;

function prefersReducedMotion(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

/**
 * Applies a subtle GPU-composited settle animation when the composer switches
 * between single-line and multiline modes without altering layout geometry.
 */
export function useComposerMultilineMorph(
  surfaceRef: RefObject<HTMLDivElement | null>,
  isMultiline: boolean,
): void {
  const prevMultilineRef = useRef(isMultiline);
  const activeAnimationRef = useRef<Animation | null>(null);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- drives imperative Web Animations API settle transition on multiline toggle
  useLayoutEffect(() => {
    const el = surfaceRef.current;
    const prevMultiline = prevMultilineRef.current;
    prevMultilineRef.current = isMultiline;

    if (!el || prevMultiline === isMultiline || prefersReducedMotion()) return;
    if (typeof el.animate !== "function") return;

    activeAnimationRef.current?.cancel();
    const startY = isMultiline ? 3 : -2;
    const animation = el.animate(
      [
        { transform: `translate3d(0, ${startY}px, 0)`, opacity: 0.96 },
        { transform: "translate3d(0, 0, 0)", opacity: 1 },
      ],
      {
        duration: MORPH_DURATION_MS,
        easing: MORPH_EASING,
        fill: "none",
      },
    );

    activeAnimationRef.current = animation;
    const clearAnimation = () => {
      if (activeAnimationRef.current === animation) {
        activeAnimationRef.current = null;
      }
    };
    animation.addEventListener("finish", clearAnimation, { once: true });
    animation.addEventListener("cancel", clearAnimation, { once: true });
  }, [isMultiline, surfaceRef]);
}
