import "./composerRunTrace.css";
import { type CSSProperties, useLayoutEffect, useRef } from "react";
import { observeResize } from "~/lib/observeResize";

const TRAIL_PX = 260;
const LAYERS = 12;
const HEAD_PX = 18;

// Overlapping strokes share a head; shorter ones stack more alpha there, so the trail fades out behind it.
const TRAIL_LENGTHS = Array.from({ length: LAYERS }, (_, index) => TRAIL_PX * (1 - index / LAYERS));

/** A light that loops the composer border at constant speed while a turn runs. */
export function ComposerRunTrace() {
  const svgRef = useRef<SVGSVGElement>(null);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- sizes the trace path to the composer's border box as it resizes
  useLayoutEffect(() => {
    const svg = svgRef.current;
    const surface = svg?.parentElement;
    if (!svg || !surface) return;
    return observeResize(surface, () => {
      const width = surface.offsetWidth;
      const height = surface.offsetHeight;
      const style = getComputedStyle(surface);
      // Absolute children start inside the border; pull the trace out to the border box's edge.
      svg.style.left = `${String(-(Number.parseFloat(style.borderLeftWidth) || 0))}px`;
      svg.style.top = `${String(-(Number.parseFloat(style.borderTopWidth) || 0))}px`;
      svg.style.width = `${String(width)}px`;
      svg.style.height = `${String(height)}px`;
      const radius = Math.min(
        Number.parseFloat(style.borderTopLeftRadius) || 0,
        width / 2,
        height / 2,
      );
      const rx = Math.max(radius - 0.5, 0);
      const perimeter = 2 * (width - 1 + height - 1) - (8 - 2 * Math.PI) * rx;
      svg.style.setProperty("--fork-trace-perimeter", `${String(perimeter)}px`);
      for (const rect of svg.querySelectorAll("rect")) {
        rect.setAttribute("width", String(Math.max(width - 1, 0)));
        rect.setAttribute("height", String(Math.max(height - 1, 0)));
        rect.setAttribute("rx", String(rx));
      }
    });
  }, []);

  return (
    <svg ref={svgRef} data-fork-run-trace="true" aria-hidden="true">
      {TRAIL_LENGTHS.map((length, index) => (
        <rect
          key={length}
          x="0.5"
          y="0.5"
          style={
            {
              "--fork-trace-length": `${String(length)}px`,
              "--fork-trace-mix": `${String((index / (LAYERS - 1)) * 100)}%`,
            } as CSSProperties
          }
        />
      ))}
      <rect
        x="0.5"
        y="0.5"
        data-fork-run-trace-head="true"
        style={{ "--fork-trace-length": `${String(HEAD_PX)}px` } as CSSProperties}
      />
    </svg>
  );
}
