import { type RefObject, useLayoutEffect, useRef } from "react";

const MORPH_EASING = "cubic-bezier(0.22, 1, 0.36, 1)";
const MORPH_DURATION_MS = 230;

function prefersReducedMotion(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

/**
 * Animates the composer main surface with a GPU-composited FLIP micro-morph
 * whenever the composer transitions between single-line and multiline modes.
 */
export function useComposerMultilineMorph(
  surfaceRef: RefObject<HTMLDivElement | null>,
  isMultiline: boolean,
): void {
  const prevMultilineRef = useRef(isMultiline);
  const prevHeightRef = useRef<number | null>(null);
  const activeAnimationRef = useRef<Animation | null>(null);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- drives imperative Web Animations API FLIP morph on the DOM surface when multiline state changes
  useLayoutEffect(() => {
    const el = surfaceRef.current;
    if (!el) return;

    const nextHeight = el.getBoundingClientRect().height;
    const prevMultiline = prevMultilineRef.current;
    const prevHeight = prevHeightRef.current;

    prevMultilineRef.current = isMultiline;
    prevHeightRef.current = nextHeight;

    if (prevMultiline === isMultiline || prevHeight === null || prefersReducedMotion()) {
      return;
    }

    if (typeof el.animate !== "function") return;

    activeAnimationRef.current?.cancel();

    const deltaY = Math.max(-28, Math.min(28, (nextHeight - prevHeight) * 0.35));
    const startScaleX = isMultiline ? 0.992 : 1.006;
    const startScaleY = isMultiline ? 0.96 : 1.03;

    const animation = el.animate(
      [
        {
          transform: `translate3d(0, ${deltaY.toFixed(2)}px, 0) scale(${startScaleX}, ${startScaleY})`,
          opacity: 0.95,
        },
        {
          transform: "translate3d(0, 0, 0) scale(1, 1)",
          opacity: 1,
        },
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
